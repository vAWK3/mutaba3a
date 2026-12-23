import { AGENT_REVIEWS_LISTED_MAX, lacksProfile, touchedProfiles } from '../../bank-statements/agent-review.js';
import type { BankStatementReadRecord, StatementChoiceRecord } from '../../repositories/ports.js';
import { isAfter, newestFirst } from '../cursor.js';
import { NO_COUNTS, passesFilter, type ReviewCounts, type ReviewItem, type ReviewScope, type ReviewSource } from '../types.js';

export const CLAUDE_BATCH_PREFIX = 'claude';

const rowsOf = (r: BankStatementReadRecord) => r.result?.transactions.length ?? 0;

/**
 * MUT-1391 (ADR-746): what the person's agent sent at once is one row of To review, opening its lines (the statement
 * review, by the same id). It shows to the sender only, in every profile it touches (where it is stored and each line's
 * profile), and leaves on Confirm, on delete, or after 7 days. Confirmed as a group there, never from the list.
 */
export function claudeBatchItem(r: BankStatementReadRecord, profileId: string, choices: readonly StatementChoiceRecord[]): ReviewItem {
  return {
    id: `${CLAUDE_BATCH_PREFIX}:${r.id}`,
    source: 'CLAUDE',
    kind: 'BATCH',
    direction: 'UNKNOWN',
    profileId,
    read: { party: null, amountMinor: null, currency: null, date: null },
    readState: 'READ',
    missing: lacksProfile(r, choices) ? ['PROFILE'] : [],
    alsoIn: null,
    rows: rowsOf(r),
    expiresOn: r.expiresAt ? r.expiresAt.toISOString().slice(0, 10) : null,
    arrivedAt: r.createdAt.toISOString(),
    opens: { kind: 'STATEMENT', id: r.id },
    documentKind: null,
    version: r.version,
  };
}

/** The sender's waiting reviews that touch this profile, newest first. A person has a handful: they live 7 days. */
async function waiting(scope: ReviewScope): Promise<Array<{ review: BankStatementReadRecord; choices: StatementChoiceRecord[] }>> {
  const reviews = await scope.store.bankStatementReads.listAgentReviews(scope.userId, scope.now, AGENT_REVIEWS_LISTED_MAX);
  const read = await Promise.all(reviews.map(async (review) => ({ review, choices: review.status === 'REVIEW' ? await scope.store.bankStatementReads.choices(review.id) : [] })));
  return read.filter(({ review, choices }) => touchedProfiles(review, choices).has(scope.organization.id));
}

export const claudeBatchSource: ReviewSource = {
  prefix: CLAUDE_BATCH_PREFIX,
  available: (scope) => scope.agentReviewsOpen === true && scope.scopes.includes('expenses:read') && scope.firmRole !== 'SUBMITTER',
  async list(scope, cursor, limit, filter) {
    // Like a statement, it answers no direction filter: its lines hold purchases and credits.
    if (filter.direction || (filter.kind && filter.kind !== 'BATCH')) return [];
    return (await waiting(scope))
      .map(({ review, choices }) => claudeBatchItem(review, scope.organization.id, choices))
      .filter((item) => isAfter(cursor, new Date(item.arrivedAt), item.id) && passesFilter(item, filter))
      .sort(newestFirst)
      .slice(0, limit);
  },
  async count(scope): Promise<ReviewCounts> {
    const reviews = (await waiting(scope)).map((w) => w.review);
    const newest = reviews[0];
    if (!newest) return NO_COUNTS;
    const rows = reviews.reduce((sum, r) => sum + rowsOf(r), 0);
    return { ...NO_COUNTS, total: reviews.length, fromClaude: { reviewId: newest.id, reviews: reviews.length, rows, sentAt: newest.createdAt.toISOString() } };
  },
};
