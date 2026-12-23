import { describe, expect, it } from 'vitest';
import { amountIn, amountsProblem, appliedFrom, changedMonths, isEveryMonth, normalized } from '../amounts.js';
import { fiscalMonths, fiscalYearOf, remapMonths } from '../months.js';

describe('a budget’s months (MUT-1515)', () => {
  it('runs twelve months from the start month, across the calendar year', () => {
    expect(fiscalMonths(2027, 1)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09', '2027-10', '2027-11', '2027-12']);
    const april = fiscalMonths(2027, 4);
    expect([april[0], april[11]]).toEqual(['2027-04', '2028-03']);
  });

  it('names the year a month falls in', () => {
    expect(fiscalYearOf('2027-03', 4)).toBe(2026);
    expect(fiscalYearOf('2027-04', 4)).toBe(2027);
    expect(fiscalYearOf('2027-01', 1)).toBe(2027);
  });

  it('keeps each amount on its calendar month when the start month moves, and back again', () => {
    const amounts = { '2027-01': 3n, '2027-06': 6n };
    const moved = remapMonths(amounts, 2027, 4);
    expect(moved).toEqual({ '2028-01': 3n, '2027-06': 6n });
    expect(remapMonths(moved, 2027, 1)).toEqual(amounts);
  });
});

describe('a line’s amounts (MUT-1515)', () => {
  const months = fiscalMonths(2027, 1);

  it('refuses a month outside the year, a negative and an oversized amount', () => {
    expect(amountsProblem({ '2027-02': 0n }, months)).toBeNull();
    expect(amountsProblem({ '2026-12': 1n }, months)).toBe('MONTH_OUTSIDE_YEAR');
    expect(amountsProblem({ '2027-02': -1n }, months)).toBe('AMOUNT_INVALID');
    expect(amountsProblem({ '2027-02': 10n ** 15n }, months)).toBe('AMOUNT_INVALID');
  });

  it('applies a change from a month on and leaves what was before it', () => {
    const current = { '2027-01': 100n, '2027-02': 100n, '2027-03': 100n };
    const next = { '2027-01': 130n, '2027-02': 130n, '2027-03': 130n };
    expect(appliedFrom(current, next, '2027-03')).toEqual({ '2027-01': 100n, '2027-02': 100n, '2027-03': 130n });
    expect(appliedFrom(current, next, null)).toEqual(next);
  });

  it('names only the months that changed, a missing one as zero', () => {
    expect(changedMonths({ '2027-01': 5n, '2027-02': 5n }, { '2027-01': 5n, '2027-03': 7n })).toEqual({ before: { '2027-02': 5n, '2027-03': 0n }, after: { '2027-02': 0n, '2027-03': 7n } });
    expect(changedMonths({ '2027-01': 5n }, { '2027-01': 5n, '2027-02': 0n })).toBeNull();
  });

  it('drops zeros, sorts, and tells every month from some months', () => {
    expect(Object.keys(normalized({ '2027-03': 1n, '2027-01': 2n, '2027-02': 0n }))).toEqual(['2027-01', '2027-03']);
    expect(isEveryMonth(Object.fromEntries(months.map((m) => [m, 1n])), months)).toBe(true);
    expect(isEveryMonth({ '2027-01': 1n }, months)).toBe(false);
  });

  it('plans nothing from the month a line was ended, and still shows what it planned before', () => {
    const at = new Date('2027-03-10T10:00:00Z');
    const line = { amounts: { '2027-02': 9n, '2027-03': 9n }, deletedAt: at, endedFrom: '2027-03' };
    expect([amountIn(line, '2027-02'), amountIn(line, '2027-03')]).toEqual([9n, 0n]);
    expect(amountIn({ ...line, endedFrom: null }, '2027-02')).toBe(0n);
  });
});
