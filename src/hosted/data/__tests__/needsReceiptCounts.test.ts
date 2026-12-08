import { describe, expect, it } from 'vitest';
import { needsCountOf, needsCountsByCurrency, needsCountText } from '../needsReceiptCounts';

const counts = (byCurrency: Array<[string, number]>, invoices = 0) => ({
  receipts: byCurrency.reduce((n, [, c]) => n + c, 0) - invoices,
  invoices,
  byCurrency: byCurrency.map(([currency, count]) => ({ currency, count })),
});

/** MUT-1487 + MUT-1402: Needs receipt counts per currency (ADR-004) are the server's real totals, never one page's. */
describe('needsCountsByCurrency', () => {
  it('is empty before the page loads', () => {
    expect(needsCountsByCurrency(undefined)).toEqual([]);
  });
  it('reads the totals the server counted, not the rows this page holds', () => {
    const firstPageOf100 = { groups: [{ items: Array.from({ length: 100 }, () => ({ currency: 'ILS' })) }], needsInvoice: null, counts: counts([['ILS', 101]]) };
    expect(needsCountsByCurrency(firstPageOf100)).toEqual([{ currency: 'ILS', count: 101 }]);
    expect(needsCountOf(firstPageOf100)).toBe(101);
  });
  it('keeps each currency, in the server order, and the total adds receipts and invoices', () => {
    const mixed = { groups: [], needsInvoice: null, counts: counts([['ILS', 3], ['USD', 2]], 1) };
    expect(needsCountsByCurrency(mixed)).toEqual([
      { currency: 'ILS', count: 3 },
      { currency: 'USD', count: 2 },
    ]);
    expect(needsCountOf(mixed)).toBe(5);
  });
});

describe('needsCountText', () => {
  it('is the plain number for one currency', () => {
    expect(needsCountText([{ currency: 'ILS', count: 3 }], 'en')).toBe('3');
  });
  it('is each count with its currency sign for several', () => {
    expect(needsCountText([{ currency: 'ILS', count: 3 }, { currency: 'USD', count: 1 }], 'en')).toBe('3 ₪ · 1 $');
  });
  it('is empty for none', () => {
    expect(needsCountText([], 'en')).toBe('');
  });
});
