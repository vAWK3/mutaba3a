import { describe, expect, it } from 'vitest';
import type { WithoutBucketCurrency } from '../../api/client';
import { bucketCategoryRows, bucketCount, bucketCurrency, bucketShown, isDocumentFirst } from '../documentFirst';
import { parseExpensesViewPage, parseIncomePage } from '../filters';

/** MUT-1652 (MUT-1650 D1-D10): the pure rules behind the document-first pages. */

const ils: WithoutBucketCurrency = {
  currency: 'ILS',
  totalMinor: '124000',
  total: '1240.00',
  count: 19,
  categories: [
    { categoryId: 'c-fuel', totalMinor: '47120', count: 7, share: 38 },
    { categoryId: 'c-meals', totalMinor: '33480', count: 6, share: 27 },
    { categoryId: null, totalMinor: '9920', count: 2, share: 8 },
  ],
};
const usd: WithoutBucketCurrency = { currency: 'USD', totalMinor: '8000', total: '80.00', count: 4, categories: [] };

describe('isDocumentFirst (D5)', () => {
  it('is a business profile, never a personal one', () => {
    expect(isDocumentFirst({ type: 'BUSINESS', isPersonalDefault: false })).toBe(true);
    expect(isDocumentFirst({ type: null, isPersonalDefault: false })).toBe(true);
    expect(isDocumentFirst({ type: 'PERSONAL', isPersonalDefault: false })).toBe(false);
    expect(isDocumentFirst({ type: null, isPersonalDefault: true })).toBe(false);
  });

  it('is never a firm submitter\'s: they list all their own expenses (MUT-1862)', () => {
    expect(isDocumentFirst({ type: 'BUSINESS', isPersonalDefault: false, role: 'SUBMITTER' })).toBe(false);
    expect(isDocumentFirst({ type: 'BUSINESS', isPersonalDefault: false, role: 'OWNER' })).toBe(true);
  });
});

describe('the bucket row (D7)', () => {
  it('counts rows across currencies and never sums money', () => {
    expect(bucketCount([ils, usd])).toBe(23);
  });

  it('is hidden when empty or not loaded', () => {
    expect(bucketShown(undefined)).toBe(false);
    expect(bucketShown([])).toBe(false);
    expect(bucketShown([{ ...usd, count: 0 }])).toBe(false);
    expect(bucketShown([ils])).toBe(true);
  });
});

describe('the drawer (D8)', () => {
  it('opens on the currency asked for, else the first (most rows)', () => {
    expect(bucketCurrency([ils, usd], 'USD')).toBe(usd);
    expect(bucketCurrency([ils, usd], 'EUR')).toBe(ils);
    expect(bucketCurrency([ils, usd], undefined)).toBe(ils);
    expect(bucketCurrency([], undefined)).toBeUndefined();
  });

  it('names the server-ranked categories, uncategorised last, with the server’s share', () => {
    const names = new Map([['c-fuel', 'Fuel']]);
    expect(bucketCategoryRows(ils, (id) => names.get(id), 'No category')).toEqual([
      { key: 'c-fuel', name: 'Fuel', total: '471.20', count: 7, share: 38 },
      { key: 'c-meals', name: 'No category', total: '334.80', count: 6, share: 27 },
      { key: 'none', name: 'No category', total: '99.20', count: 2, share: 8 },
    ]);
  });
});

describe('the drawers open from the URL (drawer-first)', () => {
  it('Expenses: ?withoutReceipt=1 on the list', () => {
    expect(parseExpensesViewPage({ withoutReceipt: '1' })).toMatchObject({ withoutReceipt: true });
    expect(parseExpensesViewPage({ withoutReceipt: 'yes' })).not.toHaveProperty('withoutReceipt');
  });

  it('Income: ?withoutDocument=1 on Documents only', () => {
    expect(parseIncomePage({ view: 'documents', withoutDocument: '1' })).toEqual({ view: 'documents', withoutDocument: true });
    expect(parseIncomePage({ view: 'received', withoutDocument: '1' })).not.toHaveProperty('withoutDocument');
  });
});
