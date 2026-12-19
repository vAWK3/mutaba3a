import { AGENT_EXPENSE_APPROVAL } from '../../expenses/approval.js';
import type { ExpenseCursor, ExpenseFilter, ExpenseRecord } from '../../repositories/ports.js';
import { isAfter, newestFirst } from '../cursor.js';
import { NO_COUNTS, passesFilter, type ReviewCounts, type ReviewItem, type ReviewScope, type ReviewSource } from '../types.js';

export const AGENT_EXPENSE_PREFIX = 'expense';

/** Store pages read per request. The 50-writes-a-day cap per grant (ADR-701) keeps a backlog small; this is a bound, not a design. */
const PAGE = 100;
const MAX_PAGES = 10;

/**
 * MUT-2236 (epic MUT-2232, ADR-708, decision D5 option A): an expense an agent added (MCP) to a profile waits here as
 * TO_REVIEW until its person confirms it (POST /v1/review/confirm) or deletes it (DELETE /v1/expenses/{id}). It counts
 * nowhere before that. Only the person who connected the agent sees their own (`createdByUserId`), like unsorted entries:
 * a co-owner or a firm's staff never confirm someone else's agent's writes. No end date (D5 "if ignored": it waits).
 */
export function agentExpenseItem(e: ExpenseRecord): ReviewItem {
  return {
    id: `${AGENT_EXPENSE_PREFIX}:${e.id}`,
    source: 'CLAUDE',
    kind: 'ENTRY',
    direction: 'OUT',
    profileId: e.organizationId,
    read: { party: e.vendor ?? e.title ?? null, amountMinor: e.amountMinor.toString(), currency: e.currency, date: e.occurredOn },
    readState: 'READ',
    missing: [],
    alsoIn: null,
    rows: null,
    expiresOn: null,
    arrivedAt: e.createdAt.toISOString(),
    opens: { kind: 'EXPENSE', id: e.id },
    documentKind: null,
    categoryId: e.categoryId,
    version: e.version,
  };
}

const waitingFilter = (scope: ReviewScope): ExpenseFilter => ({ approval: AGENT_EXPENSE_APPROVAL, createdByUserId: scope.userId });

/** Every waiting row of the caller on this profile, up to the bound, newest first in the merged order. */
async function waiting(scope: ReviewScope): Promise<ReviewItem[]> {
  const rows: ExpenseRecord[] = [];
  let cursor: ExpenseCursor | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const read = await scope.store.expenses.list(scope.organization.id, waitingFilter(scope), { limit: PAGE, cursor });
    rows.push(...read.items);
    if (!read.nextCursor) break;
    cursor = read.nextCursor;
  }
  return rows.map(agentExpenseItem).sort(newestFirst);
}

export const agentExpenseSource: ReviewSource = {
  prefix: AGENT_EXPENSE_PREFIX,
  available: (scope) => scope.scopes.includes('expenses:write'),
  async list(scope, cursor, limit, filter) {
    if (filter.kind && filter.kind !== 'ENTRY') return [];
    if (filter.direction && filter.direction !== 'OUT') return [];
    return (await waiting(scope)).filter((i) => isAfter(cursor, new Date(i.arrivedAt), i.id) && passesFilter(i, filter)).slice(0, limit);
  },
  async count(scope): Promise<ReviewCounts> {
    const totals = await scope.store.expenses.totalsByCurrency(scope.organization.id, waitingFilter(scope));
    const n = totals.reduce((sum, t) => sum + t.count, 0);
    return n === 0 ? NO_COUNTS : { total: n, unknownDirection: 0, byDirection: { IN: 0, OUT: n }, fromAgent: n };
  },
};
