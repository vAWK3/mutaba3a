import { describe, expect, it } from 'vitest';
import { groupItems, itemName, lineFromItem, linesFromSavedBucket, recentLinesOf, takesOrderRef, type SavedItem } from '../priceList';

const item = (over: Partial<SavedItem> = {}): SavedItem => ({
  id: 'i1', names: { he: 'עיצוב', en: 'Design' }, kind: 'SERVICE', unitPrice: '300.00', currency: 'ILS', pricesIncludeVat: false, vatExempt: false, unit: null, archivedAt: null, useCount: 0, lastUsedAt: null, version: 1, ...over,
}) as SavedItem;

describe('the price list rules (MUT-2217)', () => {
  it('reads the name in the document language and flags a missing one', () => {
    expect(itemName(item(), 'he')).toEqual({ name: 'עיצוב', missing: null });
    expect(itemName(item(), 'ar')).toEqual({ name: 'עיצוב', missing: 'ar' });
  });

  it('groups live items by the document currency; archived ones never show', () => {
    const groups = groupItems([item(), item({ id: 'i2', currency: 'USD' }), item({ id: 'i3', archivedAt: '2026-12-01T00:00:00Z' })], 'ILS');
    expect(groups.sameCurrency.map((i) => i.id)).toEqual(['i1']);
    expect(groups.otherCurrencies.map((i) => i.id)).toEqual(['i2']);
  });

  it('a pick copies the price only in the document currency', () => {
    expect(lineFromItem(item(), 'he', false)).toMatchObject({ description: 'עיצוב', unitPrice: '300.00', kind: 'SERVICE' });
    // MUT-1955 (Q5): an item in another currency comes with its own number unchanged, never converted.
    expect(lineFromItem(item({ currency: 'USD' }), 'he', false).unitPrice).toBe('300.00');
  });

  it('a pick sets the line VAT only where it differs from the document', () => {
    expect(lineFromItem(item({ pricesIncludeVat: true, vatExempt: true }), 'he', false)).toMatchObject({ pricesIncludeVat: true, vatExempt: true });
    expect(lineFromItem(item(), 'he', false)).not.toHaveProperty('pricesIncludeVat');
  });

  it('offers a line typed three times, not yet saved, most typed first, ties in first-seen order', () => {
    const line = (description: string, unitPrice = '100.00') => ({ description, kind: 'SERVICE', quantity: '1', unitPrice, discount: '0.00', net: unitPrice, pricesIncludeVat: false, vatRateBasisPoints: 1800, vat: '18.00', index: 0 });
    const doc = (lines: ReturnType<typeof line>[]) => ({ docType: 'TAX_INVOICE', currency: 'ILS', pricesIncludeVat: false, lines }) as never;
    const docs = [doc([line('Logo'), line('Hosting', '40.00')]), doc([line(' logo ')]), doc([line('Logo'), line('Hosting', '40.00')]), doc([line('Hosting', '40.00')])];
    expect(recentLinesOf(docs, []).map((r) => [r.description, r.count])).toEqual([['Logo', 3], ['Hosting', 3]]);
    expect(recentLinesOf(docs, [item({ names: { en: 'logo' }, unitPrice: '100.00' })]).map((r) => r.description)).toEqual(['Hosting']);
  });

  it('the order number belongs to five types, and the saved-lines bucket matches the contract', () => {
    expect(takesOrderRef('QUOTE')).toBe(true);
    expect(takesOrderRef('RECEIPT')).toBe(false);
    expect(takesOrderRef('CREDIT_NOTE')).toBe(false);
    expect([0, 1, 2, 3, 4].map(linesFromSavedBucket)).toEqual(['none', 'one', 'two_to_three', 'two_to_three', 'four_plus']);
  });
});
