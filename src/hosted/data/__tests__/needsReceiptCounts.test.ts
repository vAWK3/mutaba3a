import { describe, expect, it } from 'vitest';
import { needsCountsByCurrency, needsCountText } from '../needsReceiptCounts';

const expense = (currency: string) => ({ currency });
const page = (items: string[], invoices: string[] | null = null) => ({
  groups: [{ items: items.map(expense) }],
  needsInvoice: invoices ? invoices.map(expense) : null,
});

/** MUT-1487: Needs receipt counts per currency (ADR-004), never one number across currencies. */
describe('needsCountsByCurrency', () => {
  it('is empty before the page loads', () => {
    expect(needsCountsByCurrency(undefined)).toEqual([]);
  });
  it('keeps one count for a profile in one currency', () => {
    expect(needsCountsByCurrency(page(['ILS', 'ILS', 'ILS']))).toEqual([{ currency: 'ILS', count: 3 }]);
  });
  it('counts each currency, the most first, across groups and the invoices', () => {
    const mixed = { groups: [{ items: [expense('ILS'), expense('USD')] }, { items: [expense('ILS'), expense('ILS')] }], needsInvoice: [expense('USD')] };
    expect(needsCountsByCurrency(mixed)).toEqual([
      { currency: 'ILS', count: 3 },
      { currency: 'USD', count: 2 },
    ]);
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
