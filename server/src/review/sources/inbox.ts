import type { InboxEntryRecord } from '../../repositories/ports.js';
import { sourceCursorOf } from '../cursor.js';
import { inboxEntryGaps } from '../gaps.js';
import { collect } from './collect.js';
import { NO_COUNTS, type ReviewCounts, type ReviewItem, type ReviewScope, type ReviewSource } from '../types.js';

export const INBOX_PREFIX = 'inbox';

/** The most entries a count reads when the caller can file only one kind of them (entries are few; this is a bound). */
const COUNT_MAX = 500;

/** Which kinds of unsorted entry the caller can file in this profile: money out needs expenses:write, money in payments:write. */
function fileableKinds(scope: ReviewScope): { OUT: boolean; IN: boolean } {
  return { OUT: scope.scopes.includes('expenses:write'), IN: scope.scopes.includes('payments:write') };
}

/** An unsorted entry (ADR-048) as a row: its kind says its direction; it lacks only its profile, so it shows "Which profile?". */
export function inboxItem(e: InboxEntryRecord): ReviewItem {
  return {
    id: `${INBOX_PREFIX}:${e.id}`,
    source: e.captureSource === 'mcp' ? 'CLAUDE' : 'CAPTURE',
    kind: 'ENTRY',
    direction: e.kind === 'INCOME' ? 'IN' : 'OUT',
    profileId: null,
    read: { party: null, amountMinor: e.amountMinor.toString(), currency: e.currency, date: e.occurredOn },
    readState: 'READ',
    missing: inboxEntryGaps(e),
    alsoIn: null,
    rows: null,
    expiresOn: null,
    arrivedAt: e.createdAt.toISOString(),
    opens: { kind: 'INBOX_ENTRY', id: e.id },
    documentKind: null,
    version: e.version,
  };
}

function canFile(scope: ReviewScope, e: InboxEntryRecord): boolean {
  const can = fileableKinds(scope);
  return e.kind === 'INCOME' ? can.IN : can.OUT;
}

/**
 * The caller's own unsorted entries (ADR-048): user-owned, so another person's are unreachable by construction (every
 * read is by user id). They show in each profile where the caller can file that kind; a co-owner never sees another
 * owner's. A firm submitter has neither scope here, so sees none.
 */
export const inboxSource: ReviewSource = {
  prefix: INBOX_PREFIX,
  available: (scope) => {
    const can = fileableKinds(scope);
    return can.OUT || can.IN;
  },
  async list(scope, cursor, limit, filter) {
    if (filter.kind && filter.kind !== 'ENTRY') return [];
    return collect(
      async (next: { createdAt: Date; id: string } | null) => {
        const page = await scope.store.inboxEntries.list(scope.userId, { limit: limit + 1, cursor: next });
        return { rows: page.items.filter((e) => canFile(scope, e)), next: page.nextCursor };
      },
      inboxItem,
      sourceCursorOf(cursor, INBOX_PREFIX),
      limit,
      filter,
    );
  },
  async count(scope): Promise<ReviewCounts> {
    // One indexed count settles the common case (nothing waits); the split by kind needs the rows, which are few.
    if ((await scope.store.inboxEntries.countByUser(scope.userId)) === 0) return NO_COUNTS;
    let cursor: { createdAt: Date; id: string } | null = null;
    const totals = { IN: 0, OUT: 0 };
    for (let read = 0; read < COUNT_MAX; ) {
      const page = await scope.store.inboxEntries.list(scope.userId, { limit: 100, cursor });
      for (const e of page.items) if (canFile(scope, e)) totals[e.kind === 'INCOME' ? 'IN' : 'OUT'] += 1;
      read += page.items.length;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    return { total: totals.IN + totals.OUT, unknownDirection: 0, byDirection: totals };
  },
};
