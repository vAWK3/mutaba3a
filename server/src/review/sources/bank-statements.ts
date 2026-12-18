import type { BankStatementReadRecord, PaymentAccountRecord } from '../../repositories/ports.js';
import { isAfter, newestFirst } from '../cursor.js';
import { NO_COUNTS, type ReviewCounts, type ReviewItem, type ReviewReadState, type ReviewScope, type ReviewSource } from '../types.js';

export const STATEMENT_PREFIX = 'statement';

/** The statements list's own bound (routes/bank-statements.ts LIST_MAX): a read is stored until confirmed, or 7 days. */
const STORED_MAX = 50;
/** A statement read waits To review from the moment it is read until a person confirms it (or it expires). */
const WAITING: ReadonlySet<BankStatementReadRecord['status']> = new Set(['PENDING', 'DONE', 'REVIEW']);

function readStateOf(r: BankStatementReadRecord): ReviewReadState {
  return r.status === 'PENDING' ? 'READING' : 'READ';
}

type AccountOf = ReadonlyMap<string, Pick<PaymentAccountRecord, 'kind' | 'label' | 'tail'>>;

/** MUT-2090: the profile's accounts by id (archived ones too: a statement that names one still reads it), read once per request. */
async function accountsOf(scope: ReviewScope): Promise<AccountOf> {
  const accounts = await scope.store.paymentAccounts.list(scope.organization.id, { includeArchived: true });
  return new Map(accounts.map((a) => [a.id, a]));
}

/** A statement read is one row (its rows are inside its own review); both directions, so its direction is none. Its linked account, when it has one, is named. */
export function statementItem(r: BankStatementReadRecord, accounts: AccountOf = new Map()): ReviewItem {
  const linked = r.paymentAccountId ? accounts.get(r.paymentAccountId) : undefined;
  return {
    id: `${STATEMENT_PREFIX}:${r.id}`,
    source: 'STATEMENT',
    kind: 'STATEMENT',
    direction: 'UNKNOWN',
    profileId: r.organizationId,
    read: { party: null, amountMinor: null, currency: r.result?.currency ?? null, date: r.result?.statementDate ?? null },
    readState: readStateOf(r),
    missing: [],
    alsoIn: null,
    rows: r.result ? r.result.transactions.length + (r.result.undecided?.length ?? 0) : null,
    expiresOn: r.expiresAt ? r.expiresAt.toISOString().slice(0, 10) : null,
    arrivedAt: r.createdAt.toISOString(),
    opens: { kind: 'STATEMENT', id: r.id },
    documentKind: null,
    account: linked ? { kind: linked.kind, label: linked.label, tail: linked.tail } : null,
    version: r.version,
  };
}

async function waiting(scope: ReviewScope): Promise<BankStatementReadRecord[]> {
  const reads = await scope.store.bankStatementReads.listFor(scope.organization.id, STORED_MAX);
  return reads.filter((r) => WAITING.has(r.status) && (r.expiresAt === null || r.expiresAt > scope.now));
}

/**
 * Statement reads waiting (BANK_STATEMENTS): not confirmed, not failed, not expired. Seven days keep them few, and the
 * store pages them newest first at most {@link STORED_MAX}, so the cursor is applied here. Never for a firm submitter
 * (the statements routes refuse them).
 */
export const statementSource: ReviewSource = {
  prefix: STATEMENT_PREFIX,
  available: (scope) => scope.statementsOpen && scope.scopes.includes('expenses:read') && scope.firmRole !== 'SUBMITTER',
  async list(scope, cursor, limit, filter) {
    // A statement has both directions: it answers no direction filter, only its own kind.
    if (filter.direction || (filter.kind && filter.kind !== 'STATEMENT')) return [];
    const reads = await waiting(scope);
    const accounts = reads.some((r) => r.paymentAccountId) ? await accountsOf(scope) : new Map();
    return reads
      .map((r) => statementItem(r, accounts))
      .filter((item) => isAfter(cursor, new Date(item.arrivedAt), item.id))
      .sort(newestFirst)
      .slice(0, limit);
  },
  async count(scope): Promise<ReviewCounts> {
    const n = (await waiting(scope)).length;
    return n === 0 ? NO_COUNTS : { total: n, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } };
  },
};
