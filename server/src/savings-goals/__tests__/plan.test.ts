import { describe, expect, it } from 'vitest';
import type { Currency } from '../../money.js';
import { monthOutlook, planGoal, shareLeft, type GoalInput, type OutlookInput, type PlanEntry } from '../plan.js';

/** MUT-2456 (ADR-750; brief.md "Rules the screens follow"): the goals' maths. Pure, so every rule is a table here. */
const major = (n: number) => BigInt(Math.round(n * 100));
const goal = (over: Partial<GoalInput> = {}): GoalInput => ({ currency: 'ILS', targetMinor: major(7000), openingMinor: major(3400), targetDate: '2027-08-15', monthlyMinor: null, planFrom: '2026-12', active: true, ...over });
const put = (month: string, amount: number, kind: PlanEntry['kind'] = 'MONTH'): PlanEntry => ({ month, kind, amountMinor: major(amount) });

describe('the monthly amount', () => {
  it.each([
    // label, goal, entries, month, months left, monthly
    ['the wireframe’s trip: 3,600 over the 8 months before August', goal(), [], '2026-12', 8, 450],
    ['rounded up to 10', goal({ targetMinor: major(7001) }), [], '2026-12', 8, 460],
    ['the next month, with this one done', goal(), [put('2026-12', 450)], '2027-01', 7, 450],
    ['the next month, with this one missed', goal(), [], '2027-01', 7, 520],
    ['one month later instead: the same 450', goal({ targetDate: '2027-09-15', planFrom: '2027-01' }), [], '2027-01', 8, 450],
    ['a smaller goal instead: the same 450', goal({ targetMinor: major(6550), planFrom: '2027-01' }), [], '2027-01', 7, 450],
    ['the last month takes the difference', goal(), [put('2027-06', 3390)], '2027-07', 1, 210],
    ['due this month: all of it now', goal({ targetDate: '2026-12-31' }), [], '2026-12', 1, 3600],
    ['past its date: all of it now', goal({ targetDate: '2026-11-30' }), [], '2026-12', 1, 3600],
    ['the amount doesn’t move once some of it is set aside', goal(), [put('2026-12', 450)], '2026-12', 8, 450],
  ] as const)('%s', (_label, g, entries, month, monthsLeft, monthly) => {
    const p = planGoal(g, entries, month);
    expect(p.monthsLeft).toBe(monthsLeft);
    expect(p.monthlyMinor).toBe(major(monthly));
    expect(p.finishMonth).toBe(g.targetDate!.slice(0, 7));
  });

  it('confirmed every month, it lands exactly on the target', () => {
    const g = goal({ targetMinor: major(1000), openingMinor: 0n, targetDate: '2027-07-01' });
    const entries: PlanEntry[] = [];
    for (const month of ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06']) entries.push({ month, kind: 'MONTH', amountMinor: planGoal(g, entries, month).monthlyMinor! });
    expect(entries.slice(0, -1).every((e) => e.amountMinor % 1000n === 0n)).toBe(true);
    expect(planGoal(g, entries, '2027-07')).toMatchObject({ savedMinor: major(1000), remainingMinor: 0n, reached: true });
  });

  it('10 units of the currency, whatever its decimals', () => {
    expect(planGoal(goal({ currency: 'JOD', targetMinor: 1_000_000n, openingMinor: 0n }), [], '2026-12').monthlyMinor).toBe(130_000n);
  });

  it('given a monthly amount, the finish is computed', () => {
    const p = (monthly: number) => planGoal(goal({ targetDate: null, monthlyMinor: major(monthly) }), [], '2026-12');
    expect(p(450)).toMatchObject({ monthlyMinor: major(450), monthsLeft: 8, finishMonth: '2027-08' });
    expect(p(500)).toMatchObject({ monthsLeft: 8, finishMonth: '2027-08' });
    expect(p(5000)).toMatchObject({ monthlyMinor: major(3600), monthsLeft: 1, finishMonth: '2027-01' });
  });

  it('with neither, there is no amount, no line and no finish', () => {
    expect(planGoal(goal({ targetDate: null }), [], '2027-03')).toMatchObject({ monthlyMinor: null, monthsLeft: null, finishMonth: null, expectedMinor: null, behindMinor: 0n, dueNowMinor: 0n });
  });

  it('paused, it asks for nothing and is never behind', () => {
    expect(planGoal(goal({ active: false }), [], '2027-03')).toMatchObject({ monthlyMinor: null, expectedMinor: null, behindMinor: 0n, dueNowMinor: 0n, savedMinor: major(3400) });
  });
});

describe('saved, and what is still due this month', () => {
  it('saved is the opening amount and every entry, money taken out included', () => {
    expect(planGoal(goal(), [put('2026-12', 450), put('2026-12', -200, 'TAKE_OUT')], '2026-12')).toMatchObject({ savedMinor: major(3650), remainingMinor: major(3350), setAsideMinor: major(250), percent: 52 });
  });
  it.each([
    ['nothing yet', [], 450],
    ['the month confirmed', [put('2026-12', 450)], 0],
    ['confirmed with less: the person’s choice stands', [put('2026-12', 200)], 0],
    ['money added on top doesn’t confirm the month', [put('2026-12', 100, 'ADD')], 350],
    ['more than the month’s amount added', [put('2026-12', 900, 'ADD')], 0],
  ] as const)('%s', (_label, entries, due) => expect(planGoal(goal(), entries, '2026-12').dueNowMinor).toBe(major(due)));
  it('never says 100% before it is there', () => {
    expect(planGoal(goal({ openingMinor: major(6999) }), [], '2026-12')).toMatchObject({ percent: 99, reached: false });
    expect(planGoal(goal({ openingMinor: major(3400) }), [], '2026-12').percent).toBe(49);
    expect(planGoal(goal({ openingMinor: major(9000) }), [], '2026-12')).toMatchObject({ percent: 100, reached: true, remainingMinor: 0n, dueNowMinor: 0n });
  });
});

describe('expected by now, and behind', () => {
  it.each([
    ['the first month: nothing has closed', [], '2026-12', 3400, 0],
    ['a missed month', [], '2027-01', 3850, 450],
    ['done', [put('2026-12', 450)], '2027-01', 3850, 0],
    ['below the line, but something was set aside in the month that closed', [put('2026-12', 200)], '2027-01', 3850, 0],
    ['caught up since', [put('2027-01', 520)], '2027-01', 3850, 0],
    ['two missed', [], '2027-02', 4300, 900],
    ['a month of only taking out is a missed one', [put('2026-12', 450), put('2027-01', -100, 'TAKE_OUT')], '2027-02', 4300, 550],
    ['the line stops at the target', [], '2027-12', 7000, 3600],
  ] as const)('%s', (_label, entries, month, expected, behind) => {
    const p = planGoal(goal(), entries, month);
    expect(p.expectedMinor).toBe(major(expected));
    expect(p.behindMinor).toBe(major(behind));
  });
  it('a month confirmed and then taken back out is not a missed one: the person answered it', () => {
    expect(planGoal(goal(), [put('2026-12', 450), put('2026-12', -450, 'TAKE_OUT')], '2027-01')).toMatchObject({ savedMinor: major(3400), expectedMinor: major(3850), behindMinor: 0n });
  });
  it('a new plan starts the line again from what is saved', () => {
    expect(planGoal(goal({ planFrom: '2027-02', targetDate: '2027-10-01' }), [put('2026-12', 450)], '2027-02')).toMatchObject({ expectedMinor: major(3850), behindMinor: 0n });
  });
});

describe('a skipped month (MUT-2458)', () => {
  const skip = (month: string) => put(month, 0, 'SKIP');
  it('asks for nothing this month, and changes nothing that is saved', () => {
    const [before, after] = [planGoal(goal(), [], '2026-12'), planGoal(goal(), [skip('2026-12')], '2026-12')];
    expect(after).toEqual({ ...before, monthSkipped: true, dueNowMinor: 0n });
    expect(planGoal(goal(), [skip('2026-12')], '2027-01').monthSkipped).toBe(false);
  });
  it.each([
    ['skipped: not behind, and the line waits', [skip('2026-12')], '2027-01', 3400, 0],
    ['money besides a skip leaves the month skipped', [skip('2026-12'), put('2026-12', 100, 'ADD')], '2027-01', 3400, 0],
    ['money taken out in a skipped month', [skip('2026-12'), put('2026-12', -100, 'TAKE_OUT')], '2027-01', 3400, 0],
    ['two missed, then "Leave it as it is" on the month that closed', [skip('2027-01')], '2027-02', 3850, 0],
    ['still quiet once the next month is done', [skip('2027-01'), put('2027-02', 100)], '2027-03', 4300, 0],
    ['behind again only when another month closes with nothing', [skip('2027-01')], '2027-03', 4300, 900],
    ['a skip from before the plan counts for nothing', [skip('2026-11')], '2027-01', 3850, 450],
  ] as const)('%s', (_label, entries, month, expected, behind) => {
    const p = planGoal(goal(), entries, month);
    expect(p.expectedMinor).toBe(major(expected));
    expect(p.behindMinor).toBe(major(behind));
  });
});

describe('several goals never pass what remains', () => {
  const due = (id: string, amount: number, currency: Currency = 'ILS') => ({ id, currency, dueNowMinor: major(amount) });
  const share = (goals: ReturnType<typeof due>[], left: number | null, perBase: Partial<Record<Currency, number>> = {}) => shareLeft(goals, left === null ? null : major(left), 'ILS', (c) => (c === 'ILS' ? 1 : (perBase[c] ?? null)));
  it.each([
    ['enough for all', [due('a', 450), due('b', 300)], 1000, { a: 450, b: 300 }],
    ['the main goal first, the next gets less, rounded down to 10', [due('a', 450), due('b', 300)], 637, { a: 450, b: 180 }],
    ['less than the main goal needs', [due('a', 450), due('b', 300)], 200, { a: 200, b: 0 }],
    ['nothing left', [due('a', 450)], 0, { a: 0 }],
    ['already overspent', [due('a', 450)], -50, { a: 0 }],
    ['unknown: each goal’s own amount', [due('a', 450), due('b', 300)], null, { a: 450, b: 300 }],
  ] as const)('%s', (_label, goals, left, want) => {
    expect(Object.fromEntries([...share([...goals], left)].map(([id, s]) => [id, Number(s.minor) / 100]))).toEqual(want);
  });
  it('says which ones got less', () => {
    const s = share([due('a', 450), due('b', 300)], 637);
    expect([s.get('a')!.limited, s.get('b')!.limited]).toEqual([false, true]);
  });
  it('converts a goal in another currency at the given rate, never past the total', () => {
    // 1 ILS = 0.25 USD: 100 USD costs 400 ILS.
    expect(share([due('a', 100, 'USD'), due('b', 300)], 500, { USD: 0.25 })).toEqual(new Map([['a', { minor: major(100), limited: false }], ['b', { minor: major(100), limited: true }]]));
    for (const left of [0, 13, 99.99, 401, 777.77]) {
      const s = share([due('a', 100, 'USD'), due('b', 300), due('c', 33, 'USD')], left, { USD: 0.27 });
      const total = Number(s.get('a')!.minor + s.get('c')!.minor) / 100 / 0.27 + Number(s.get('b')!.minor) / 100;
      expect(total).toBeLessThanOrEqual(left);
    }
  });
});

describe('what is left of a usual month', () => {
  const rows = (months: string[], amount: number, currency = 'ILS') => months.map((m) => ({ month: m, currency, amountMinor: major(amount) }));
  const Q = ['2026-09', '2026-10', '2026-11'];
  const base: OutlookInput = { month: '2026-12', base: 'ILS', income: rows(Q, 10_000), spending: rows(Q, 8000), setAside: [], budget: null, goalCurrencies: ['ILS'], perBase: () => null };
  const outlook = (over: Partial<OutlookInput>) => monthOutlook({ ...base, ...over });

  it('usual income less usual spending less what is set aside', () => {
    expect(outlook({ setAside: [{ currency: 'ILS', amountMinor: major(450) }] })).toEqual({ basis: 'history', reason: null, monthsUsed: 3, incomeMinor: major(10_000), spendingMinor: major(8000), setAsideMinor: major(450), leftMinor: major(1550) });
  });
  it('the median month, so one big purchase doesn’t move it; this month is never read', () => {
    expect(outlook({ spending: [...base.spending, ...rows(['2026-10'], 40_000), ...rows(['2026-12'], 9999)] }).spendingMinor).toBe(major(8000));
  });
  it.each([
    ['no records at all', { income: [], spending: [] }, 'NO_HISTORY'],
    ['only this month', { income: rows(['2026-12'], 1), spending: rows(['2026-12'], 1) }, 'NO_HISTORY'],
    ['two full months', { income: rows(Q.slice(1), 1), spending: rows(Q.slice(1), 1) }, 'THIN_HISTORY'],
    ['spending but no income', { income: [] }, 'NO_INCOME'],
    ['income in one month of three', { income: rows(['2026-10'], 10_000) }, 'NO_INCOME'],
    ['income but no spending', { spending: [] }, 'NO_SPENDING'],
    ['a goal in a currency with no rate', { goalCurrencies: ['ILS', 'USD'] }, 'NO_RATE'],
    ['a currency with no rate', { income: rows(Q, 3000, 'USD') }, 'NO_RATE'],
  ] as const)('%s: a reason, not a guess', (_label, over, reason) => {
    expect(outlook(over as Partial<OutlookInput>)).toMatchObject({ basis: null, reason, leftMinor: null, incomeMinor: null, spendingMinor: null });
  });
  it('reads several currencies in the base one', () => {
    expect(outlook({ income: rows(Q, 2500, 'USD'), perBase: (c) => (c === 'USD' ? 0.25 : null) }).leftMinor).toBe(major(2000));
  });
  it('an approved budget decides instead: its month, and usual income when it plans none', () => {
    const planned = { income: [{ currency: 'ILS', amountMinor: major(9000) }], spending: [{ currency: 'ILS', amountMinor: major(8500) }] };
    expect(outlook({ budget: planned })).toMatchObject({ basis: 'budget', leftMinor: major(500) });
    expect(outlook({ budget: { ...planned, income: [] } })).toMatchObject({ basis: 'budget', incomeMinor: major(10_000), leftMinor: major(1500) });
    expect(outlook({ budget: { ...planned, income: [] }, income: [] })).toMatchObject({ basis: null, reason: 'NO_INCOME' });
    // With a budget that names both, no history is needed.
    expect(outlook({ budget: planned, income: [], spending: [] })).toMatchObject({ basis: 'budget', leftMinor: major(500) });
  });
});
