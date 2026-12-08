import type { NeedsReceiptPage } from '../api/client';

/** MUT-1402: the most pages one read follows (100 rows each); the totals come from the server, so the count never depends on this. */
export const MAX_NEEDS_PAGES = 10;

/**
 * Reads Needs receipt past its first 100: follows the cursor, joins a month that continues on the next page, and keeps
 * the first page's `counts` and `needsInvoice` (the later pages carry the same totals and no invoices).
 */
export async function fetchAllNeedsReceipt(fetchPage: (cursor?: string) => Promise<NeedsReceiptPage>): Promise<NeedsReceiptPage> {
  const first = await fetchPage();
  const groups = first.groups.map((g) => ({ ...g, items: [...g.items] }));
  let nextCursor = first.nextCursor;
  for (let pages = 1; nextCursor && pages < MAX_NEEDS_PAGES; pages += 1) {
    const next = await fetchPage(nextCursor);
    for (const group of next.groups) {
      const last = groups.at(-1);
      if (last && last.statementMonth === group.statementMonth) last.items.push(...group.items);
      else groups.push({ ...group, items: [...group.items] });
    }
    nextCursor = next.nextCursor;
  }
  return { ...first, groups, nextCursor };
}
