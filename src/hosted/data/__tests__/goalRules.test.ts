import { describe, expect, it } from 'vitest';
import { planGoal, type PlanEntry } from '../../../../server/src/savings-goals/plan.js';
import { asksStillSetAside, asksThisMonth, minorOf, monthEnd, monthNumber, monthText, monthsTaken, percentOf, scheduleOf, typedMinor, waysOn, type Goal, type GoalAim } from '../goalRules';

const DEC = monthNumber('2026-12-25');
const goal = (o: Partial<Goal> = {}): Goal =>
  ({
    id: 'g', name: 'Istanbul', kind: 'TRIP', main: true, position: 0, state: 'ACTIVE', currency: 'ILS', amount: '7000.00', opening: '3400.00', saved: '3400.00', remaining: '3600.00', percent: 49, targetDate: '2027-08-15', monthly: null,
    plan: { monthly: '450.00', monthsLeft: 8, finishMonth: '2027-08', expected: '3400.00', behind: '0.00' }, thisMonth: { setAside: '0.00', done: false, skipped: false, suggested: '450.00', limited: false, basis: 'budget' },
    bought: null, stillSetAsideOn: null, createdAt: '2026-12-01T10:00:00.000Z', version: 1, ...o,
  }) as Goal;

describe('the plan the page works out is the server’s own', () => {
  const cases: Array<[string, GoalAim, string]> = [];
  for (const currency of ['ILS', 'JOD'] as const)
    for (const targetMinor of [700_000, 700_100, 123_457])
      for (const savedMinor of [0, 340_000])
        for (const month of ['2026-12', '2027-07', '2027-08', '2027-09'])
          for (const [targetDate, monthlyMinor] of [['2027-08-15', null], [null, 45_000], [null, 5_000_000], [null, null]] as const) cases.push([`${currency} ${targetMinor} ${savedMinor} ${month} ${targetDate ?? monthlyMinor}`, { currency, targetMinor, savedMinor, targetDate, monthlyMinor }, month]);
  it.each(cases)('%s', (_label, aim, month) => {
    const server = planGoal({ currency: aim.currency, targetMinor: BigInt(aim.targetMinor), openingMinor: BigInt(aim.savedMinor), targetDate: aim.targetDate, monthlyMinor: aim.monthlyMinor === null ? null : BigInt(aim.monthlyMinor), planFrom: month, active: true }, [] as PlanEntry[], month);
    const mine = scheduleOf(aim, monthNumber(month));
    expect(mine && { monthly: String(mine.monthlyMinor), months: mine.months, finish: monthText(mine.finishMonth) }).toEqual(server.monthlyMinor === null ? null : { monthly: String(server.monthlyMinor), months: server.monthsLeft, finish: server.finishMonth });
    expect(percentOf(aim.savedMinor, aim.targetMinor)).toBe(server.percent);
  });
});

describe('the ways on after a missed month', () => {
  const JAN = monthNumber('2027-01-10');
  it('with a day: a little more, one month later, a smaller goal', () => {
    const behind = goal({ plan: { monthly: '520.00', monthsLeft: 7, finishMonth: '2027-08', expected: '3850.00', behind: '450.00' } });
    expect(waysOn(behind, JAN).map((w) => [w.key, w.plan.monthlyMinor, monthText(w.plan.finishMonth), w.patch])).toEqual([
      ['more', 52_000, '2027-08', {}],
      ['later', 45_000, '2027-09', { targetDate: '2027-09-30' }],
      ['smaller', 45_000, '2027-08', { amount: '6550.00' }],
    ]);
  });
  it('with a monthly amount: the plan ended later by itself, so that one changes nothing', () => {
    const behind = goal({ targetDate: null, monthly: '450.00', plan: { monthly: '450.00', monthsLeft: 8, finishMonth: '2027-09', expected: '3850.00', behind: '450.00' } });
    expect(waysOn(behind, JAN).map((w) => [w.key, w.plan.monthlyMinor, monthText(w.plan.finishMonth), w.patch])).toEqual([
      ['more', 52_000, '2027-08', { monthly: '520.00' }],
      ['later', 45_000, '2027-09', {}],
      ['smaller', 45_000, '2027-08', { amount: '6550.00' }],
    ]);
  });
  it('offers no smaller goal than what is saved, and nothing without a plan', () => {
    expect(waysOn(goal({ saved: '6900.00', plan: { monthly: '100.00', monthsLeft: 7, finishMonth: '2027-08', expected: '7000.00', behind: '450.00' } }), JAN).map((w) => w.key)).not.toContain('smaller');
    expect(waysOn(goal({ plan: null }), JAN)).toEqual([]);
  });
});

describe('amounts, months and questions', () => {
  it('reads the wire’s amounts and what a person types', () => {
    expect([minorOf('-450.00', 'ILS'), minorOf('3.500', 'JOD')]).toEqual([-45_000, 3_500]);
    expect([typedMinor('1,200.5', 'ILS'), typedMinor('0', 'ILS'), typedMinor('0', 'ILS', true), typedMinor('-5', 'ILS'), typedMinor('x', 'ILS')]).toEqual([120_050, null, 0, null, null]);
  });
  it('counts months over a year', () => {
    expect([monthText(DEC + 1), monthEnd(monthNumber('2028-02-01')), monthEnd(DEC)]).toEqual(['2027-01', '2028-02-29', '2026-12-31']);
  });
  it('asks whether the money is still there three months after the goal was made, or last answered', () => {
    expect([asksStillSetAside(goal(), '2027-02-28'), asksStillSetAside(goal(), '2027-03-01'), asksStillSetAside(goal({ stillSetAsideOn: '2027-03-01' }), '2027-05-31')]).toEqual([false, true, false]);
    expect(asksStillSetAside(goal({ saved: '0.00' }), '2027-06-01') || asksStillSetAside(goal({ state: 'REACHED' }), '2027-06-01')).toBe(false);
  });
  it('asks for the month once, and not when more than its amount is in already', () => {
    const month = (o: Partial<Goal['thisMonth']>) => asksThisMonth(goal({ thisMonth: { ...goal().thisMonth, ...o } }));
    expect([month({}), month({ done: true }), month({ skipped: true }), month({ setAside: '450.00', suggested: '0.00' }), month({ suggested: '0.00', limited: true }), asksThisMonth(goal({ state: 'PAUSED', plan: null }))]).toEqual([true, false, false, false, true, false]);
  });
  it('counts the months a goal took', () => {
    const entry = (kind: string, amount: string, occurredOn: string) => ({ id: occurredOn, kind, amount, occurredOn, original: null, createdAt: '' }) as never;
    expect(monthsTaken(goal(), [entry('SKIP', '0.00', '2027-04-02'), entry('MONTH', '450.00', '2027-03-02')], DEC)).toBe(4);
    expect(monthsTaken(goal(), [], DEC)).toBe(1);
  });
});
