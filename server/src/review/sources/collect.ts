import { passesFilter, type ReviewFilter, type ReviewItem } from '../types.js';

/** The most store pages one source reads to fill a page whose filter its store cannot apply (the rows are few; this is a bound, not a design). */
const MAX_PAGES = 20;

/**
 * Pages a source's own store until `limit` rows pass `filter` or the store has no more. Used by adapters whose filter
 * (direction, kind) is a property of the row, not a column. `fetchPage` takes the store's own cursor and answers its rows
 * and the next cursor.
 */
export async function collect<R, C>(fetchPage: (cursor: C | null) => Promise<{ rows: readonly R[]; next: C | null }>, toItem: (row: R) => ReviewItem, first: C | null, limit: number, filter: ReviewFilter): Promise<ReviewItem[]> {
  const out: ReviewItem[] = [];
  let cursor = first;
  for (let page = 0; page < MAX_PAGES && out.length < limit; page += 1) {
    const { rows, next } = await fetchPage(cursor);
    for (const row of rows) {
      const item = toItem(row);
      if (passesFilter(item, filter)) out.push(item);
      if (out.length >= limit) break;
    }
    if (!next) break;
    cursor = next;
  }
  return out;
}
