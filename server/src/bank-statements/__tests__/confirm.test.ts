import { describe, expect, it } from 'vitest';
import type { StatementChoiceRecord } from '../../repositories/ports.js';
import { planConfirm, statementMonthOf, statementNote } from '../confirm.js';
import { rowKeyHash, type RowResult, type RowSuggestion } from '../suggest.js';
import type { StatementReading, StatementTransaction, UndecidedRow } from '../types.js';

/** MUT-1135: what Confirm writes for each row, from the reading, the suggestions and the person's choices. */

const tx = (rowKey: string, amountMinor: string, over: Partial<StatementTransaction> = {}): StatementTransaction => ({
  page: 1, date: '2026-11-03', description: `Row ${rowKey}`, category: null, amountMinor, currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey, ...over,
});
const undecided = (rowKey: string, amountMinor: string): UndecidedRow => ({ page: 1, date: '2026-11-04', description: `Row ${rowKey}`, amountMinor, currency: 'USD', rowKey });
const readingOf = (transactions: StatementTransaction[], und: UndecidedRow[] = [], statementDate: string | null = null): StatementReading => ({
  kind: 'card', accountTail: '1234', statementDate, currency: 'ILS', transactions, unreadable: [], undecided: und, checks: [],
});
const results = (entries: Record<string, RowSuggestion>) => new Map(Object.entries(entries).map(([rowKey, suggestion]) => [rowKey, { rowKey, suggestion, matches: [] } as RowResult]));
const choice = (rowKey: string, over: Partial<StatementChoiceRecord>): [string, StatementChoiceRecord] => [
  rowKey,
  { rowKey, choice: 'EXPENSE', categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: null, updatedAt: new Date(0), ...over },
];
const options = { malafat: false, requestId: 'req-1' };

describe('planConfirm (MUT-1135 AC1, AC2)', () => {
  it('follows the suggestion where there is no choice: money out an expense, money in an income, LINK a link, SKIP a key only', () => {
    const reading = readingOf([tx('a', '-450'), tx('b', '120000'), tx('c', '-900'), tx('d', '-5000')]);
    const planned = planConfirm(
      reading,
      results({ a: { choice: 'EXPENSE', reason: null, categoryId: 'cat-1' }, b: { choice: 'INCOME', reason: null, customerId: 'cus-1' }, c: { choice: 'LINK', reason: 'match', link: { kind: 'expense', id: 'exp-1' } }, d: { choice: 'SKIP', reason: 'dup', statementMonth: '2026-10' } }),
      new Map(),
      options,
    );
    expect(planned.kind).toBe('plan');
    if (planned.kind !== 'plan') return;
    const { entries, counts, categoryIds, customerIds } = planned.plan;
    expect(counts).toEqual({ addedExpense: 1, addedIncome: 1, linked: 1, skipped: 1, duplicates: 1 });
    expect(categoryIds).toEqual(['cat-1']);
    expect(customerIds).toEqual(['cus-1']);
    expect(entries[0]).toEqual({
      kind: 'expense', rowKeySha256: rowKeyHash('a'),
      expense: { occurredOn: '2026-11-03', amountMinor: 450n, currency: 'ILS', title: null, vendor: 'Row a', categoryId: 'cat-1', customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null },
    });
    expect(entries[1]).toEqual({ kind: 'income', rowKeySha256: rowKeyHash('b'), income: { customerId: 'cus-1', projectId: null, currency: 'ILS', amountMinor: 120000n, receivedOn: '2026-11-03', method: 'BANK', notes: 'Row b', requestId: 'req-1' } });
    expect(entries[2]).toEqual({ kind: 'link', rowKeySha256: rowKeyHash('c'), expenseId: 'exp-1' });
    expect(entries[3]).toEqual({ kind: 'skip', rowKeySha256: rowKeyHash('d') });
  });

  it('the choice wins: its description, date, category and client; a duplicate taken anyway is not counted a duplicate', () => {
    const reading = readingOf([tx('a', '-450'), tx('b', '120000'), tx('d', '-5000')]);
    const planned = planConfirm(
      reading,
      results({ a: { choice: 'EXPENSE', reason: null, categoryId: 'cat-1' }, b: { choice: 'INCOME', reason: null }, d: { choice: 'SKIP', reason: 'dup' } }),
      new Map([choice('a', { description: 'Morning coffee', occurredOn: '2026-11-02', categoryId: 'cat-2' }), choice('b', { choice: 'INCOME', customerId: 'cus-9' }), choice('d', { choice: 'EXPENSE' })]),
      options,
    );
    if (planned.kind !== 'plan') throw new Error('refused');
    expect(planned.plan.entries[0]).toMatchObject({ expense: { vendor: 'Morning coffee', occurredOn: '2026-11-02', categoryId: 'cat-2' } });
    expect(planned.plan.entries[1]).toMatchObject({ income: { customerId: 'cus-9' } });
    expect(planned.plan.entries[2]).toMatchObject({ kind: 'expense', expense: { amountMinor: 5000n } });
    expect(planned.plan.counts).toEqual({ addedExpense: 2, addedIncome: 1, linked: 0, skipped: 0, duplicates: 0 });
  });

  it('money in taken as an expense is a negative (refund) expense; an undecided row takes its sign from the choice', () => {
    const reading = readingOf([tx('r', '6000')], [undecided('u', '1000'), undecided('v', '700')]);
    const planned = planConfirm(
      reading,
      results({ r: { choice: 'EXPENSE', reason: 'refund' }, u: { choice: 'SKIP', reason: 'sign' }, v: { choice: 'SKIP', reason: 'sign' } }),
      new Map([choice('u', { choice: 'EXPENSE', sign: 'OUT' }), choice('v', { choice: 'INCOME', sign: 'IN' })]),
      options,
    );
    if (planned.kind !== 'plan') throw new Error('refused');
    expect(planned.plan.entries.map((e) => (e.kind === 'expense' ? e.expense.amountMinor : e.kind === 'income' ? e.income.amountMinor : null))).toEqual([-6000n, 1000n, 700n]);
    expect(planned.plan.entries[1]).toMatchObject({ kind: 'expense', expense: { currency: 'USD' } });
  });

  it('keeps the charged amount and its currency, never converted, and notes the original and the instalment', () => {
    const reading = readingOf([tx('f', '-3980', { original: { amountMinor: '1200', currency: 'USD' } }), tx('i', '-20000', { installment: { number: 4, of: 6 }, original: { amountMinor: '120000', currency: 'ILS' } })]);
    const planned = planConfirm(reading, results({ f: { choice: 'EXPENSE', reason: null }, i: { choice: 'EXPENSE', reason: null } }), new Map(), options);
    if (planned.kind !== 'plan') throw new Error('refused');
    expect(planned.plan.entries[0]).toMatchObject({ expense: { amountMinor: 3980n, currency: 'ILS', notes: '12.00 USD' } });
    expect(planned.plan.entries[1]).toMatchObject({ expense: { amountMinor: 20000n, currency: 'ILS', notes: '1200.00 ILS · 4/6' } });
  });

  it('refuses what a row can’t be: income on a Malafat profile, income on money out, a link without a target, an unsigned row taken in', () => {
    const reading = readingOf([tx('a', '-450'), tx('b', '1000')], [undecided('u', '1000')]);
    const refused = (r: ReturnType<typeof planConfirm>) => (r.kind === 'refused' ? r.refusal : null);
    expect(refused(planConfirm(reading, results({ a: { choice: 'SKIP', reason: null }, b: { choice: 'INCOME', reason: null }, u: { choice: 'SKIP', reason: 'sign' } }), new Map(), { ...options, malafat: true }))).toEqual({ rowKey: 'b', reason: 'INCOME_NOT_ALLOWED' });
    expect(refused(planConfirm(reading, results({ a: { choice: 'SKIP', reason: null }, b: { choice: 'SKIP', reason: null }, u: { choice: 'SKIP', reason: 'sign' } }), new Map([choice('a', { choice: 'INCOME' })]), options))).toEqual({ rowKey: 'a', reason: 'CHOICE_NOT_ALLOWED' });
    expect(refused(planConfirm(reading, results({ a: { choice: 'LINK', reason: 'match' }, b: { choice: 'SKIP', reason: null }, u: { choice: 'SKIP', reason: 'sign' } }), new Map(), options))).toEqual({ rowKey: 'a', reason: 'LINK_REQUIRED' });
    expect(refused(planConfirm(reading, results({ a: { choice: 'SKIP', reason: null }, b: { choice: 'SKIP', reason: null }, u: { choice: 'EXPENSE', reason: null } }), new Map(), options))).toEqual({ rowKey: 'u', reason: 'SIGN_REQUIRED' });
  });
});

describe('statementMonthOf and statementNote', () => {
  it('the statement’s own date, else its latest row', () => {
    expect(statementMonthOf(readingOf([tx('a', '-1')], [], '2026-11-02'))).toBe('2026-11');
    expect(statementMonthOf(readingOf([tx('a', '-1', { date: '2026-10-30' }), tx('b', '-1', { date: '2026-09-01' })]))).toBe('2026-10');
    expect(statementMonthOf(readingOf([]))).toBeNull();
  });

  it('figures only', () => {
    expect(statementNote({ original: null, installment: null })).toBeNull();
    expect(statementNote({ original: { amountMinor: '1500', currency: 'JOD' }, installment: null })).toBe('1.500 JOD');
  });
});
