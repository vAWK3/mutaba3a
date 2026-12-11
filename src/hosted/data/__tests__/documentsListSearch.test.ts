import { describe, expect, it } from 'vitest';
import { monthBounds, parseDocumentsList } from '../filters';
import { menuMonths } from '../issuedListQuery';

describe('the documents list URL state (MUT-1594, MUT-1596)', () => {
  it('keeps what is valid and drops the rest; defaults carry no key', () => {
    expect(parseDocumentsList({ state: 'unpaid', notSent: '1', q: '  Acme ', sort: 'amount_asc', month: '2026-11', doc: '3f2b8a52-6d0e-4c3a-9a55-0d6f3c1b2a11' })).toEqual({ state: 'unpaid', notSent: true, q: 'Acme', sort: 'amount_asc', month: '2026-11', doc: '3f2b8a52-6d0e-4c3a-9a55-0d6f3c1b2a11' });
    expect(parseDocumentsList({ state: 'nope', sort: 'date_desc', month: '2026-13', q: '   ', notSent: '0' })).toEqual({});
  });
  it('a month is its first and last day', () => {
    expect(monthBounds('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('the month menu lists the months that have documents, and keeps the chosen month listed (MUT-1700)', () => {
    const months = [{ month: '2026-11', count: 3 }, { month: '2025-02', count: 1 }];
    expect(menuMonths(months, undefined)).toEqual(['2026-11', '2025-02']);
    expect(menuMonths(months, '2026-11')).toEqual(['2026-11', '2025-02']);
    expect(menuMonths(months, '2026-01')).toEqual(['2026-11', '2026-01', '2025-02']);
    expect(menuMonths(undefined, undefined)).toEqual([]);
  });
});
