import { describe, expect, it, vi } from 'vitest';
import { fetchAllNeedsReceipt, MAX_NEEDS_PAGES } from '../needsReceiptPages';

const COUNTS = { receipts: 4, invoices: 0, byCurrency: [{ currency: 'ILS' as const, count: 4 }] };
const item = (id: string) => ({ id }) as never;
const page = (groups: Array<[string, string[]]>, nextCursor: string | null, over: Record<string, unknown> = {}) => ({
  groups: groups.map(([statementMonth, ids]) => ({ statementMonth, items: ids.map(item) })),
  needsInvoice: null,
  nextCursor,
  counts: COUNTS,
  ...over,
});

/** MUT-1402: the list follows the cursor past the first 100; the totals stay the server's. */
describe('fetchAllNeedsReceipt', () => {
  it('returns one page as it is', async () => {
    const only = page([['2026-12', ['a']]], null);
    expect(await fetchAllNeedsReceipt(async () => only)).toEqual(only);
  });

  it('follows nextCursor, joins a month that continues, and keeps the first page counts and invoices', async () => {
    const invoices = [{ id: 'inc' }];
    const pages = [
      page([['2026-12', ['a', 'b']]], 'c1', { needsInvoice: invoices }),
      page([['2026-12', ['c']], ['2026-11', ['d']]], null, { needsInvoice: null, counts: { ...COUNTS, receipts: 99 } }),
    ];
    const fetchPage = vi.fn(async (cursor?: string) => (cursor ? pages[1]! : pages[0]!));
    const all = await fetchAllNeedsReceipt(fetchPage);
    expect(fetchPage.mock.calls.map((c) => c[0])).toEqual([undefined, 'c1']);
    expect(all.groups.map((g) => [g.statementMonth, g.items.map((i) => i.id)])).toEqual([['2026-12', ['a', 'b', 'c']], ['2026-11', ['d']]]);
    expect(all.needsInvoice).toEqual(invoices);
    expect(all.counts).toEqual(COUNTS);
    expect(all.nextCursor).toBeNull();
  });

  it('stops at the page cap and leaves the cursor for the rest', async () => {
    const fetchPage = vi.fn(async (cursor?: string) => page([['2026-12', [cursor ?? 'first']]], `next-${fetchPage.mock.calls.length}`));
    const all = await fetchAllNeedsReceipt(fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(MAX_NEEDS_PAGES);
    expect(all.nextCursor).toBe(`next-${MAX_NEEDS_PAGES}`);
  });
});
