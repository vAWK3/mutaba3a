import { encodeReviewCursor, newestFirst } from './cursor.js';
import { REVIEW_SOURCES_REGISTRY } from './sources/index.js';
import { NO_COUNTS, type ReviewCounts, type ReviewCursor, type ReviewFilter, type ReviewItem, type ReviewScope, type ReviewSource } from './types.js';

export interface ReviewPage {
  items: ReviewItem[];
  nextCursor: string | null;
}

const openSources = (scope: ReviewScope, sources: readonly ReviewSource[]) => sources.filter((s) => s.available(scope));

/**
 * One page of To review, newest first by (arrivedAt, id) across every open source (MUT-1444 review note 2). Each source
 * is asked for `limit + 1` rows after the cursor; the merge keeps the first `limit`, and there is a next page when any
 * source had more. Because the cursor is applied inside each source in the merged order (see `sourceCursorOf`), rows that
 * arrive between pages never make a row appear twice or go missing.
 */
export async function listReview(scope: ReviewScope, query: { filter: ReviewFilter; limit: number; cursor: ReviewCursor | null }, sources: readonly ReviewSource[] = REVIEW_SOURCES_REGISTRY): Promise<ReviewPage> {
  const lists = await Promise.all(openSources(scope, sources).map((s) => s.list(scope, query.cursor, query.limit + 1, query.filter)));
  const merged = lists.flat().sort(newestFirst);
  const items = merged.slice(0, query.limit);
  const last = items.at(-1);
  return { items, nextCursor: merged.length > query.limit && last ? encodeReviewCursor({ arrivedAt: new Date(last.arrivedAt), id: last.id }) : null };
}

/** The one count: each open source's own count, added. */
export async function countReview(scope: ReviewScope, sources: readonly ReviewSource[] = REVIEW_SOURCES_REGISTRY): Promise<ReviewCounts> {
  const counts = await Promise.all(openSources(scope, sources).map((s) => s.count(scope)));
  return counts.reduce<ReviewCounts & { fromAgent: number }>(
    (sum, c) => ({
      total: sum.total + c.total,
      unknownDirection: sum.unknownDirection + c.unknownDirection,
      byDirection: { IN: sum.byDirection.IN + c.byDirection.IN, OUT: sum.byDirection.OUT + c.byDirection.OUT },
      fromAgent: sum.fromAgent + (c.fromAgent ?? 0),
      ...(c.fromClaude ?? sum.fromClaude ? { fromClaude: (c.fromClaude ?? sum.fromClaude)! } : {}),
    }),
    { ...NO_COUNTS, fromAgent: 0 },
  );
}

/** The item with this full id, from whichever source holds it (used by route and confirm). */
export function sourceOfId(id: string, sources: readonly ReviewSource[] = REVIEW_SOURCES_REGISTRY): { source: ReviewSource; uuid: string } | null {
  const at = id.indexOf(':');
  if (at < 1) return null;
  const source = sources.find((s) => s.prefix === id.slice(0, at));
  return source ? { source, uuid: id.slice(at + 1) } : null;
}
