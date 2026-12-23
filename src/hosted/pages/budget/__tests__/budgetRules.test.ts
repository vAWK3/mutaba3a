import { describe, expect, it } from 'vitest';
import type { BudgetList, BudgetSuggestion } from '../budgetRules';
import { amountOf, amountRuns, amountsFrom, builderRows, linesOf, monthShown, overBy, paceOf, parseBudgetSearch, questionsLeft, remainingShown, shareOf, timingOf, yearShown, yearsOf } from '../budgetRules';

const MONTHS = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`);
const every = (amount: string) => Object.fromEntries(MONTHS.map((m) => [m, amount]));
const list = (over: Partial<BudgetList> = {}): BudgetList => ({ budgets: [], startMonth: 1, currentYear: 2026, years: [{ fiscalYear: 2026, months: MONTHS.map((m) => m.replace('2027', '2026')), allowed: true }, { fiscalYear: 2027, months: MONTHS, allowed: true }], baseCurrency: 'ILS', lineCap: null, canEdit: true, canApprove: true, ...over });
const budget = (fiscalYear: number) => ({ id: `b${fiscalYear}`, fiscalYear, startMonth: 1, months: MONTHS.map((m) => m.replace('2027', String(fiscalYear))), status: 'DRAFT' as const, approved: null, prepared: null, version: 1 });

describe('which year and month open', () => {
  it('late in the year with nothing built, the next year; earlier, this one', () => {
    const years = yearsOf(list());
    expect(yearShown(years, undefined, 2026, '2026-12-19').fiscalYear).toBe(2027);
    expect(yearShown(years, undefined, 2026, '2026-06-19').fiscalYear).toBe(2026);
  });
  it('a year with a budget wins, and the asked year over all; a plan without next year stays on this one', () => {
    const built = yearsOf(list({ budgets: [budget(2026)] }));
    expect(yearShown(built, undefined, 2026, '2026-12-19').fiscalYear).toBe(2026);
    expect(yearShown(built, 2027, 2026, '2026-12-19').fiscalYear).toBe(2027);
    const starter = yearsOf(list({ years: list().years.map((y) => ({ ...y, allowed: y.fiscalYear === 2026 })) }));
    expect(yearShown(starter, undefined, 2026, '2026-12-19').fiscalYear).toBe(2026);
  });
  it('opens on today’s month inside the year, else on its first', () => {
    expect(monthShown(MONTHS, undefined, '2027-03-14')).toBe('2027-03');
    expect(monthShown(MONTHS, undefined, '2026-12-19')).toBe('2027-01');
    expect(monthShown(MONTHS, '2027-05', '2027-03-14')).toBe('2027-05');
    expect(monthShown(MONTHS, '2028-05', '2027-03-14')).toBe('2027-03');
  });
  it('keeps only the keys it knows', () => {
    expect(parseBudgetSearch({ year: '2027', month: '2027-13', budgetBuilder: 1, budgetLine: 'x', other: 1 })).toEqual({ year: 2027, budgetBuilder: '1' });
  });
});

describe('amounts as typed', () => {
  it('reads commas, Arabic digits and three decimals of a dinar, and refuses the rest', () => {
    expect([amountOf('1,100', 'ILS'), amountOf('١٢٫٥', 'ILS'), amountOf('1.125', 'JOD'), amountOf('007', 'USD')]).toEqual(['1100.00', '12.50', '1.125', '7.00']);
    expect([amountOf('1.125', 'ILS'), amountOf('-5', 'ILS'), amountOf('abc', 'ILS'), amountOf('', 'ILS')]).toEqual([null, null, null, null]);
  });
  it('shows an overspend as zero left and its size without the sign', () => {
    expect([remainingShown('-320.55'), remainingShown('460.00'), overBy('-320.55')]).toEqual(['0.00', '460.00', '320.55']);
  });
});

describe('when a line is paid', () => {
  it('reads a stored line back as every month, chosen, once or each', () => {
    expect(timingOf(every('1100.00'), MONTHS, null)).toMatchObject({ timing: 'every', amount: '1100' });
    expect(timingOf({ '2027-01': '5.00', '2027-03': '5.00' }, MONTHS, null)).toMatchObject({ timing: 'chosen', chosen: ['2027-01', '2027-03'] });
    expect(timingOf({ '2027-01': '3600.00' }, MONTHS, null)).toMatchObject({ timing: 'once', chosen: ['2027-01'] });
    expect(timingOf({ '2027-01': '1.00', '2027-02': '2.50' }, MONTHS, null)).toMatchObject({ timing: 'each', each: { '2027-02': '2.50' } });
  });
  it('on an approved budget reads only the months from now on', () => {
    expect(timingOf({ ...every('1300.00'), '2027-01': '1100.00', '2027-02': '1100.00' }, MONTHS, '2027-03')).toMatchObject({ timing: 'every', amount: '1300' });
  });
  it('writes the months back, and nothing while an amount or a month is missing', () => {
    const base = { amount: '10', chosen: ['2027-04', '2027-02'], each: { '2027-01': '1', '2027-02': '', '2027-03': '0' } };
    expect(amountsFrom({ ...base, timing: 'every' }, MONTHS, 'ILS')).toEqual(every('10.00'));
    expect(amountsFrom({ ...base, timing: 'chosen' }, MONTHS, 'ILS')).toEqual({ '2027-02': '10.00', '2027-04': '10.00' });
    expect(amountsFrom({ ...base, timing: 'each' }, MONTHS, 'ILS')).toEqual({ '2027-01': '1.00' });
    expect(amountsFrom({ ...base, timing: 'once', chosen: [] }, MONTHS, 'ILS')).toBeNull();
    expect(amountsFrom({ ...base, timing: 'every', amount: '0' }, MONTHS, 'ILS')).toBeNull();
  });
  it('names neighbouring months with one amount once', () => {
    expect(amountRuns({ '2027-01': '1.00', '2027-02': '1.00', '2027-04': '1.00', '2027-05': '2.00' }, MONTHS)).toEqual([{ from: '2027-01', to: '2027-02', amount: '1.00' }, { from: '2027-04', to: '2027-04', amount: '1.00' }, { from: '2027-05', to: '2027-05', amount: '2.00' }]);
  });
});

const suggestion = (over: Partial<BudgetSuggestion> = {}): BudgetSuggestion => ({ direction: 'OUT', currency: 'ILS', categoryId: 'fuel', customerId: null, customerName: null, cadence: 'monthly', intervalMonths: 1, amounts: every('1100.00'), source: 'SUGGESTED', repeating: false, ...over });

describe('the builder', () => {
  it('ticks as many suggestions as the plan has room for', () => {
    const three = ['a', 'b', 'c'].map((categoryId) => suggestion({ categoryId }));
    expect(builderRows(three, 2).map((r) => r.checked)).toEqual([true, true, false]);
    expect(builderRows(three, null).every((r) => r.checked)).toBe(true);
  });
  it('never asks what is already suggested', () => {
    const question = (categoryId: string | null, direction: 'IN' | 'OUT' = 'OUT') => ({ key: `${categoryId}`, direction, name: 'x', categoryId });
    const sets = [{ key: 'vehicles', name: 'v', icon: 'truck', open: false, questions: [question('fuel')] }, { key: 'income', name: 'i', icon: 'received', open: true, questions: [question(null, 'IN')] }];
    expect(questionsLeft(sets, [suggestion()]).map((s) => s.key)).toEqual(['income']);
    expect(questionsLeft(sets, [suggestion({ direction: 'IN', categoryId: null, customerId: 'diwan' })]).map((s) => s.key)).toEqual(['vehicles', 'income']);
  });
  it('makes lines of what is ticked and answered; an edited amount goes to the suggestion’s own months', () => {
    const [vat] = builderRows([suggestion({ cadence: 'everyMonths', intervalMonths: 2, amounts: { '2027-01': '7900.00', '2027-03': '7900.00' } })], null);
    const answers = [{ question: { direction: 'OUT' as const, categoryId: 'fees' }, answer: { typed: '900', currency: 'USD' as const } }];
    expect(linesOf([{ ...vat!, typed: '8,000' }], answers, MONTHS)).toMatchObject([{ amounts: { '2027-01': '8000.00', '2027-03': '8000.00' }, source: 'SUGGESTED' }, { currency: 'USD', categoryId: 'fees', source: 'QUESTION', amounts: every('900.00') }]);
    expect(linesOf([{ ...vat!, typed: '' }], [], MONTHS)).toBeNull();
    expect(linesOf([{ ...vat!, typed: '', checked: false }], [], MONTHS)).toEqual([]);
  });
});

describe('the month’s bars', () => {
  it('fills by share, never past the end, and marks an even pace only this month', () => {
    expect([shareOf('640.00', '1100.00', 'ILS'), shareOf('1820.00', '1500.00', 'ILS'), shareOf('5.00', '0.00', 'ILS')].map(Math.round)).toEqual([58, 100, 0]);
    expect(paceOf('2027-02', '2027-02-14')).toBe(50);
    expect(paceOf('2027-02', '2027-03-14')).toBeNull();
  });
});
