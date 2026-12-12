import { describe, expect, it } from 'vitest';
import { DEFAULT_RANK_OPTIONS, amountTerm, lift, medianMinor, rankVendors, rowHour, suggestedCategory, usualAmount, weekdayOf, type RankRow, type RankVendor } from '../ranking.js';

const TZ = 'Asia/Jerusalem';
const LIVE = new Set(['food', 'transport', 'bills', 'other']);
const OPTIONS = { liveCategoryIds: LIVE };

let seq = 0;
function row(vendorId: string, occurredOn: string, extra: Partial<RankRow> = {}): RankRow {
  seq++;
  return { vendorId, occurredOn, occurredTime: null, createdAt: new Date(Date.parse(`${occurredOn}T12:00:00Z`) + seq), amountMinor: 1500n, currency: 'ILS', categoryId: null, ...extra };
}

function vendor(id: string, lastUsed = '2026-11-01', extra: Partial<RankVendor> = {}): RankVendor {
  return { id, lastUsedAt: new Date(`${lastUsed}T10:00:00Z`), lastCurrency: 'ILS', lastCategoryId: null, ...extra };
}

/** Mondays going back from 2026-11-30 (a Monday). */
function mondays(n: number): string[] {
  return Array.from({ length: n }, (_, i) => new Date(Date.parse('2026-11-30T00:00:00Z') - i * 7 * 86_400_000).toISOString().slice(0, 10));
}

// 2026-12-07 is a Monday; 08:00 local (UTC+2) is 06:00Z.
const MONDAY_0800 = new Date('2026-12-07T06:00:00Z');
const SUNDAY_2000 = new Date('2026-12-06T18:00:00Z');

/** A Monday-08:00 café regular, plus an evening Sunday regular and a Friday regular. */
function history(): RankRow[] {
  const rows: RankRow[] = [];
  for (const d of mondays(8)) rows.push(row('cafe', d, { occurredTime: '08:10' }));
  for (let i = 0; i < 8; i++) {
    const d = new Date(Date.parse('2026-11-29T00:00:00Z') - i * 7 * 86_400_000).toISOString().slice(0, 10);
    rows.push(row('bar', d, { occurredTime: '20:30' }));
  }
  return rows;
}
const VENDORS = [vendor('cafe'), vendor('bar', '2026-11-29')];

describe('rankVendors context', () => {
  it('ranks the Monday-08:00 regular first on a Monday at 08:00, not on a Sunday at 20:00', () => {
    const monday = rankVendors(history(), { entryDate: '2026-12-07', timezone: TZ }, MONDAY_0800, VENDORS, OPTIONS);
    expect(monday.ranking).toBe('context');
    expect(monday.items[0]!.vendorId).toBe('cafe');
    const sunday = rankVendors(history(), { entryDate: '2026-12-06', timezone: TZ }, SUNDAY_2000, VENDORS, OPTIONS);
    expect(sunday.items[0]!.vendorId).toBe('bar');
  });

  it('ignores the hour when the entry date is not today', () => {
    const rows = history();
    // The same instant, entry dated a day earlier: the hour term is off, so changing the hour weight changes nothing.
    const ctx = { entryDate: '2026-12-06', timezone: TZ };
    const withHour = rankVendors(rows, ctx, MONDAY_0800, VENDORS, { ...OPTIONS, wHour: 1 });
    const noHour = rankVendors(rows, ctx, MONDAY_0800, VENDORS, { ...OPTIONS, wHour: 0 });
    expect(withHour.items.map((i) => i.score)).toEqual(noHour.items.map((i) => i.score));
  });

  it('lifts the vendor whose median amount is nearest', () => {
    const rows = [
      ...mondays(5).map((d) => row('small', d, { amountMinor: 1500n })),
      ...mondays(5).map((d) => row('large', d, { amountMinor: 25000n })),
    ];
    const vs = [vendor('small'), vendor('large')];
    const near = (amountMinor: bigint) => rankVendors(rows, { entryDate: '2026-12-02', amountMinor, currency: 'ILS', timezone: TZ }, MONDAY_0800, vs, { ...OPTIONS, wWeekday: 0, wHour: 0 }).items[0]!.vendorId;
    expect(near(1400n)).toBe('small');
    expect(near(26000n)).toBe('large');
  });

  it('gives a vendor with no rows in the requested currency 0.5', () => {
    expect(amountTerm([], 1000n)).toBe(0.5);
    const rows = mondays(8).map((d) => row('cafe', d));
    const r = rankVendors(rows, { entryDate: '2026-12-02', amountMinor: 1500n, currency: 'USD', timezone: TZ }, MONDAY_0800, [vendor('cafe')], { ...OPTIONS, wWeekday: 0, wHour: 0 });
    const plain = rankVendors(rows, { entryDate: '2026-12-02', timezone: TZ }, MONDAY_0800, [vendor('cafe')], { ...OPTIONS, wWeekday: 0, wHour: 0 });
    expect(r.items[0]!.score - plain.items[0]!.score).toBeCloseTo(Math.log(0.5), 10);
  });

  it('is the recent order below 8 rows, with ranking "recent"', () => {
    const rows = mondays(7).map((d) => row('cafe', d));
    const vs = [vendor('cafe', '2026-10-01'), vendor('bar', '2026-11-20'), vendor('x', '2026-11-20')];
    const r = rankVendors(rows, { entryDate: '2026-12-07', timezone: TZ }, MONDAY_0800, vs, OPTIONS);
    expect(r.ranking).toBe('recent');
    expect(r.items.map((i) => i.vendorId)).toEqual(['bar', 'x', 'cafe']);
  });

  it('is the recent order with no items for an empty history and no vendors', () => {
    expect(rankVendors([], { entryDate: '2026-12-07', timezone: TZ }, MONDAY_0800, [], OPTIONS)).toEqual({ ranking: 'recent', items: [] });
  });

  it('breaks ties by lastUsedAt then id', () => {
    const rows = [...mondays(4).map((d) => row('a', d)), ...mondays(4).map((d) => row('b', d)), ...mondays(4).map((d) => row('c', d))];
    const vs = [vendor('c', '2026-11-01'), vendor('b', '2026-11-20'), vendor('a', '2026-11-20')];
    const r = rankVendors(rows, { entryDate: '2026-12-02', timezone: TZ }, MONDAY_0800, vs, { ...OPTIONS, wHour: 0 });
    expect(r.items.map((i) => i.vendorId)).toEqual(['a', 'b', 'c']);
  });

  it('is deterministic', () => {
    const run = () => rankVendors(history(), { entryDate: '2026-12-07', amountMinor: 1500n, currency: 'ILS', timezone: TZ }, MONDAY_0800, VENDORS, OPTIONS);
    expect(run()).toEqual(run());
  });

  it('clamps ageDays at 0: a future-dated row never weighs more than a row of the entry date', () => {
    const base = mondays(7).map((d) => row('a', d));
    const withFuture = [...base, row('a', '2026-12-20')];
    const withToday = [...base, row('a', '2026-12-07')];
    const ctx = { entryDate: '2026-12-07', timezone: TZ };
    const f = rankVendors(withFuture, ctx, MONDAY_0800, [vendor('a')], { ...OPTIONS, wWeekday: 0, wHour: 0 });
    const t = rankVendors(withToday, ctx, MONDAY_0800, [vendor('a')], { ...OPTIONS, wWeekday: 0, wHour: 0 });
    expect(f.items[0]!.score).toBeCloseTo(t.items[0]!.score, 10);
  });

  it('does not make a vendor whose rows are all outside the window a candidate; the recent list still has it', () => {
    const rows = [...mondays(8).map((d) => row('cafe', d)), row('old', '2025-01-05')];
    const vs = [vendor('cafe'), vendor('old', '2026-12-01')];
    const ctx = { entryDate: '2026-12-07', timezone: TZ };
    expect(rankVendors(rows, ctx, MONDAY_0800, vs, OPTIONS).items.map((i) => i.vendorId)).toEqual(['cafe']);
    const cold = rankVendors(rows, ctx, MONDAY_0800, vs, { ...OPTIONS, coldStart: 99 });
    expect(cold.items.map((i) => i.vendorId)).toEqual(['old', 'cafe']);
  });

  it('keeps the cold-start threshold at 8 by default', () => {
    expect(DEFAULT_RANK_OPTIONS.coldStart).toBe(8);
    expect(DEFAULT_RANK_OPTIONS.tauDays).toBe(45);
  });
});

describe('helpers', () => {
  it('weekdayOf', () => {
    expect(weekdayOf('2026-12-07')).toBe(1);
    expect(weekdayOf('2026-12-06')).toBe(0);
  });

  it('lift is smoothed and clamped', () => {
    expect(lift(0, 100, 50, 100, 7)).toBe(0.25);
    expect(lift(100, 100, 1, 1000, 7)).toBe(4);
    expect(lift(5, 10, 50, 100, 7)).toBeGreaterThan(0.25);
  });

  it('medianMinor rounds an even count half up to a minor unit', () => {
    expect(medianMinor([1n, 2n])).toBe(2n);
    expect(medianMinor([100n, 101n, 103n, 110n])).toBe(102n);
    expect(medianMinor([5n, 1n, 3n])).toBe(3n);
  });

  it('rowHour prefers occurredTime, then local createdAt on the same date, else none; DST uses local time', () => {
    const base = { vendorId: 'a', amountMinor: 1n, currency: 'ILS', categoryId: null };
    expect(rowHour({ ...base, occurredOn: '2026-07-01', occurredTime: '07:15', createdAt: new Date('2026-07-01T17:00:00Z') }, TZ)).toBe(7);
    // Summer (UTC+3) and winter (UTC+2): 05:30Z is 08:30 and 07:30 local.
    expect(rowHour({ ...base, occurredOn: '2026-07-01', occurredTime: null, createdAt: new Date('2026-07-01T05:30:00Z') }, TZ)).toBe(8);
    expect(rowHour({ ...base, occurredOn: '2026-12-01', occurredTime: null, createdAt: new Date('2026-12-01T05:30:00Z') }, TZ)).toBe(7);
    expect(rowHour({ ...base, occurredOn: '2026-11-30', occurredTime: null, createdAt: new Date('2026-12-01T05:30:00Z') }, TZ)).toBeNull();
  });
});

describe('suggestedCategory', () => {
  const rows = (cats: Array<string | null>) => cats.map((c, i) => row('v', `2026-11-${20 - i}`, { categoryId: c }));

  it('takes the category used in 2 of the last 3 over the last one', () => {
    expect(suggestedCategory(rows(['transport', 'food', 'food']), 'transport', LIVE)).toBe('food');
  });

  it('falls back to the vendor last category when no 2 of 3 agree', () => {
    expect(suggestedCategory(rows(['transport', 'food', 'bills']), 'transport', LIVE)).toBe('transport');
  });

  it('gives null for an archived category, never the next best', () => {
    expect(suggestedCategory(rows(['gone', 'gone', 'food']), 'food', LIVE)).toBeNull();
    expect(suggestedCategory(rows([]), 'gone', LIVE)).toBeNull();
  });

  it('gives null with no vote and no last category', () => {
    expect(suggestedCategory(rows([null, null, null]), null, LIVE)).toBeNull();
  });
});

describe('usualAmount', () => {
  const rows = (amounts: number[], currency = 'ILS') => amounts.map((a, i) => row('v', `2026-11-${20 - i}`, { amountMinor: BigInt(a), currency }));

  it('3 of the last 5 within 5% gives their median', () => {
    expect(usualAmount(rows([1000, 1020, 990, 5000, 300]), 'ILS')).toEqual({ amountMinor: 1000n, currency: 'ILS' });
  });

  it('2 of 5 gives null', () => {
    expect(usualAmount(rows([1000, 1020, 4000, 5000, 300]), 'ILS')).toBeNull();
  });

  it('uses only the requested currency, else the last one', () => {
    const mixed = [...rows([2000, 2000, 2000], 'USD'), ...rows([1000, 1000, 1000, 1000], 'ILS').map((r) => ({ ...r, createdAt: new Date(r.createdAt.getTime() - 1e9) }))];
    expect(usualAmount(mixed, 'ILS')).toEqual({ amountMinor: 1000n, currency: 'ILS' });
    expect(usualAmount(mixed, null)).toEqual({ amountMinor: 2000n, currency: 'USD' });
    expect(usualAmount(mixed, 'EUR')).toBeNull();
  });

  it('ignores zero amounts', () => {
    expect(usualAmount(rows([0, 0, 1000, 1000, 1000]), 'ILS')).toEqual({ amountMinor: 1000n, currency: 'ILS' });
    expect(usualAmount(rows([0, 0, 0, 1000, 1000]), 'ILS')).toBeNull();
  });

  it('rounds an even-count median half up to a minor unit', () => {
    expect(usualAmount(rows([1000, 1001, 1000, 1001]), 'ILS')).toEqual({ amountMinor: 1001n, currency: 'ILS' });
  });
});

describe('suggestions ride the ranking', () => {
  it('carries suggestedCategoryId and usualAmount per item', () => {
    const rows = mondays(8).map((d) => row('cafe', d, { categoryId: 'food', amountMinor: 1400n }));
    const r = rankVendors(rows, { entryDate: '2026-12-02', timezone: TZ }, MONDAY_0800, [vendor('cafe', '2026-11-30', { lastCategoryId: 'food' })], OPTIONS);
    expect(r.items[0]).toMatchObject({ vendorId: 'cafe', suggestedCategoryId: 'food', usualAmount: { amountMinor: 1400n, currency: 'ILS' } });
  });
});
