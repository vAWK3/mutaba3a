import { describe, expect, it } from 'vitest';
import { compareIssued, cursorKeyOf, cursorRow, escapeLike, matchesSearch, parseAmountQuery, parseSearch, type SearchableDocument, type SortableDocument } from '../list-filter.js';

describe('parseAmountQuery', () => {
  it.each([
    ['1250', 125000n],
    ['1,250', 125000n],
    ['1250.5', 125050n],
    ['4,680.00', 468000n],
    ['4680.00', 468000n],
    ['١٢٥٠', 125000n],
    ['١٬٢٥٠٫٥٠', 125050n],
    ['750.000', 75000n],
    ['0.5', 50n],
    ['1,250,000', 125000000n],
    ['4.680', 468n],
    ['4,68', 468n],
  ])('%s', (input, minor) => expect(parseAmountQuery(input)).toBe(minor));
  it.each(['abc', '', '12a', '1,2,3.4.5', '1.', '4.6805'])('%s is not an amount', (input) => expect(parseAmountQuery(input)).toBeNull());
});

describe('matchesSearch', () => {
  const doc = (over: Partial<SearchableDocument> = {}): SearchableDocument => ({ customerName: 'شركة النور', docType: 'TAX_INVOICE', number: 1047, grossMinor: 468000n, outstandingMinor: 100000n, ...over });
  it('matches everything without a term', () => expect(matchesSearch(parseSearch('  '), doc())).toBe(true));
  it('matches the name in any script, case-insensitively', () => {
    expect(matchesSearch(parseSearch('النور'), doc())).toBe(true);
    expect(matchesSearch(parseSearch('acme'), doc({ customerName: 'ACME Ltd' }))).toBe(true);
    expect(matchesSearch(parseSearch('דוד'), doc({ customerName: 'דוד כהן' }))).toBe(true);
    expect(matchesSearch(parseSearch('zzz'), doc())).toBe(false);
  });
  it('matches the number as stored and as shown', () => {
    expect(matchesSearch(parseSearch('1047'), doc())).toBe(true);
    expect(matchesSearch(parseSearch('١٠٤٧'), doc())).toBe(true);
    expect(matchesSearch(parseSearch('pr-0007'), doc({ docType: 'PAYMENT_REQUEST', number: 7, grossMinor: 1n, outstandingMinor: 1n }))).toBe(true);
    expect(matchesSearch(parseSearch('PR-0008'), doc({ docType: 'PAYMENT_REQUEST', number: 7 }))).toBe(false);
  });
  it('matches the gross or the outstanding amount, typed any way', () => {
    expect(matchesSearch(parseSearch('4,680'), doc())).toBe(true);
    expect(matchesSearch(parseSearch('4680.00'), doc())).toBe(true);
    expect(matchesSearch(parseSearch('1000'), doc())).toBe(true);
    expect(matchesSearch(parseSearch('999'), doc())).toBe(false);
  });
});

describe('sort', () => {
  const d = (id: string, date: string, at: number, currency: string, gross: bigint): SortableDocument => ({ id, documentDate: date, issuedAt: new Date(at), currency, grossMinor: gross });
  const rows = [d('a', '2026-12-01', 1, 'USD', 5n), d('b', '2026-12-02', 2, 'ILS', 9n), d('c', '2026-12-02', 3, 'ILS', 7n), d('d', '2026-11-30', 4, 'ILS', 7n)];
  const ids = (sort: Parameters<typeof compareIssued>[0]) => [...rows].sort((x, y) => compareIssued(sort, x, y)).map((r) => r.id).join('');
  it('date: document date, then issue time, then id', () => {
    expect(ids('date_desc')).toBe('cbad');
    expect(ids('date_asc')).toBe('dabc');
  });
  it('amount: by currency, then gross, never across currencies', () => {
    expect(ids('amount_desc')).toBe('bdca');
    expect(ids('amount_asc')).toBe('cdba');
  });
  it('a cursor row round-trips through its key', () => {
    for (const sort of ['date_desc', 'amount_asc'] as const) {
      const row = rows[1]!;
      const back = cursorRow(sort, { createdAt: row.issuedAt, id: row.id, key: cursorKeyOf(sort, row) });
      expect(back && Math.abs(compareIssued(sort, back, row))).toBe(0);
    }
    expect(cursorRow('date_desc', { createdAt: new Date(), id: 'x' })).toBeNull();
  });
});

describe('escapeLike', () => it('escapes wildcards', () => expect(escapeLike('50%_a\\')).toBe('50\\%\\_a\\\\')));
