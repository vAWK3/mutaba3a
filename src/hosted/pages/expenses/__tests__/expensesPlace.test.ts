import { describe, expect, it } from 'vitest';
import { parseExpensesViewPage } from '../../../data/filters';
import { expensesFiltersOf, expensesReads, expensesSearchOf, expensesTotals } from '../expensesPlace';

/** MUT-2539: which list every old Expenses address opens, and what the totals say. */
const ID = 'c1111111-1111-4111-8111-111111111111';
const read = (raw: Record<string, unknown>) => Object.fromEntries(Object.entries(expensesFiltersOf(parseExpensesViewPage(raw))).filter(([, v]) => v !== undefined));

describe('expensesFiltersOf', () => {
  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ['a bare address', {}, { state: 'all' }],
    ['Bills', { view: 'bills' }, { state: 'to-pay' }],
    ['a budget line', { view: 'receipts', categoryId: ID, currency: 'ILS', from: '2026-12-01', to: '2026-12-31' }, { state: 'paid', categoryId: ID, currency: 'ILS', from: '2026-12-01', to: '2026-12-31' }],
    ['a project’s Record expense', { newExpense: true, forProject: ID }, { state: 'all' }],
  ])('%s', (_name, raw, want) => {
    expect(read(raw)).toEqual(want);
  });
  it('reads its own address back', () => {
    const filters = { state: 'paid' as const, q: 'fuel', vendorId: ID, projectId: ID };
    expect(read(expensesSearchOf(filters) as Record<string, unknown>)).toEqual(filters);
  });
});

it('reads bills and expenses by state; a project has no bills', () => {
  expect(expensesReads({ state: 'all' })).toEqual({ bills: true, expenses: true });
  expect(expensesReads({ state: 'to-pay' })).toEqual({ bills: true, expenses: false });
  expect(expensesReads({ state: 'paid' })).toEqual({ bills: false, expenses: true });
  expect(expensesReads({ state: 'all', projectId: ID })).toEqual({ bills: false, expenses: true });
});

describe('expensesTotals', () => {
  const words = { toPay: 'to pay', spent: 'spent' };
  it('keeps each currency on its own line, with a zero where one side has none', () => {
    const lines = expensesTotals([{ currency: 'ILS', outstanding: '500.00' }], [{ currency: 'ILS', total: '20.00' }, { currency: 'JOD', total: '3.500' }], undefined, words);
    expect(lines.map((l) => [l.currency, ...l.parts.map((p) => p.amount)])).toEqual([['ILS', '500.00', '20.00'], ['JOD', '0.000', '3.500']]);
  });
  it('says nothing about bills when they are not part of the list, and follows the currency', () => {
    expect(expensesTotals(null, [{ currency: 'ILS', total: '20.00' }, { currency: 'USD', total: '1.00' }], 'USD', words)).toEqual([{ currency: 'USD', parts: [{ key: 'spent', amount: '1.00', word: 'spent' }] }]);
  });
});
