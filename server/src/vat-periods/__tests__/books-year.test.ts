import { describe, expect, it } from 'vitest';
import { vatPackFor } from '../pack.js';
import { booksYearOf, booksYearPeriods, isBooksPeriod } from '../books-year.js';
import type { VatPeriodKind } from '../types.js';

/** MUT-2519 (ADR-773): the periods of a financial year. */
const periods = vatPackFor(null).vat.periods;
const keys = (year: number, startMonth: number, kind: VatPeriodKind, recorded: string[] = []) =>
  booksYearPeriods({ year, startMonth, kind, recorded: new Set(recorded), periods }).map((p) => p.key);
const months = (year: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${year}-M${from + i}`);

describe('booksYearPeriods', () => {
  it('is twelve months for a business that files monthly, yearly, not at all or is not sure', () => {
    for (const kind of ['MONTHLY', 'YEARLY', 'NONE'] as const) expect(keys(2026, 1, kind)).toEqual(months(2026, 1, 12));
  });

  it('follows the start month across the calendar year', () => {
    expect(keys(2026, 4, 'MONTHLY')).toEqual([...months(2026, 4, 12), ...months(2027, 1, 3)]);
  });

  it('is six pairs for a two-month filer', () => {
    expect(keys(2026, 1, 'BIMONTHLY')).toEqual(['2026-B1', '2026-B2', '2026-B3', '2026-B4', '2026-B5', '2026-B6']);
    expect(keys(2026, 3, 'BIMONTHLY')).toEqual(['2026-B2', '2026-B3', '2026-B4', '2026-B5', '2026-B6', '2027-B1']);
  });

  it('puts a pair that crosses the year’s edge in the year its last month is in, once', () => {
    expect(keys(2026, 4, 'BIMONTHLY')).toEqual(['2026-B2', '2026-B3', '2026-B4', '2026-B5', '2026-B6', '2027-B1']);
    expect(keys(2025, 4, 'BIMONTHLY').at(-1)).toBe('2026-B1');
    expect(keys(2027, 4, 'BIMONTHLY')[0]).toBe('2027-B2');
    expect(booksYearOf(periods.fromKey('2026-B2')!, 4)).toBe(2026);
  });

  it('keeps a period recorded before the rhythm changed', () => {
    expect(keys(2026, 1, 'MONTHLY', ['2026-B5'])).toEqual([...months(2026, 1, 8), '2026-B5', '2026-M11', '2026-M12']);
    expect(keys(2026, 1, 'BIMONTHLY', ['2026-M9'])).toEqual(['2026-B1', '2026-B2', '2026-B3', '2026-B4', '2026-M9', '2026-M10', '2026-B6']);
  });
});

describe('isBooksPeriod', () => {
  const lists = (key: string, kind: VatPeriodKind, recorded: string[] = [], startMonth = 1) =>
    isBooksPeriod(periods.fromKey(key)!, { startMonth, kind, recorded: new Set(recorded), periods });

  it('takes the business’s own periods only', () => {
    expect(lists('2026-M3', 'MONTHLY')).toBe(true);
    expect(lists('2026-M3', 'YEARLY')).toBe(true);
    expect(lists('2026-M3', 'BIMONTHLY')).toBe(false);
    expect(lists('2026-B2', 'BIMONTHLY')).toBe(true);
    expect(lists('2026-B2', 'BIMONTHLY', [], 4)).toBe(true);
    expect(lists('2026-B2', 'MONTHLY')).toBe(false);
    expect(lists('2026-Y', 'YEARLY')).toBe(false);
    expect(lists('2026-M9', 'MONTHLY', ['2026-B5'])).toBe(false);
  });
});
