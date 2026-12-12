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

describe('planConfirm with a profile per row (MUT-1358, ADR-504)', () => {
  const B = '11111111-1111-4111-8111-111111111111';
  const sug = { choice: 'EXPENSE' as const, reason: null };

  it('a row sent to B carries it on its entry, counts per profile, and checks its refs against B only', () => {
    const reading = readingOf([tx('a', '-450'), tx('b', '-900'), tx('c', '120000')]);
    const planned = planConfirm(
      reading,
      results({ a: sug, b: sug, c: { choice: 'INCOME', reason: null } }),
      new Map([choice('b', { targetProfileId: B, categoryId: 'cat-b' }), choice('c', { choice: 'INCOME', targetProfileId: B, customerId: 'cus-b' })]),
      { ...options, profileId: 'A' },
    );
    if (planned.kind !== 'plan') throw new Error('refused');
    const { entries, counts, refs } = planned.plan;
    expect(entries.map((e) => e.targetProfileId)).toEqual([undefined, B, B]);
    expect(counts).toMatchObject({ addedExpense: 2, addedIncome: 1 });
    expect(counts.profiles).toEqual([
      { profileId: 'A', addedExpense: 1, addedIncome: 0, linked: 0, skipped: 0 },
      { profileId: B, addedExpense: 1, addedIncome: 1, linked: 0, skipped: 0 },
    ]);
    expect(refs).toEqual([{ profileId: B, categoryIds: ['cat-b'], customerIds: ['cus-b'] }]);
  });

  it('a statement kept whole in its profile counts exactly as before (no `profiles`)', () => {
    const planned = planConfirm(readingOf([tx('a', '-450')]), results({ a: sug }), new Map(), { ...options, profileId: 'A' });
    if (planned.kind !== 'plan') throw new Error('refused');
    expect(planned.plan.counts.profiles).toBeUndefined();
  });

  it('a row with only its profile chosen follows the suggestion for that profile (a LINK stays a link, in B)', () => {
    const planned = planConfirm(
      readingOf([tx('a', '-450')]),
      results({ a: { choice: 'LINK', reason: 'match', link: { kind: 'expense', id: 'exp-b' } } }),
      new Map([choice('a', { choice: null, targetProfileId: B })]),
      { ...options, profileId: 'A' },
    );
    if (planned.kind !== 'plan') throw new Error('refused');
    expect(planned.plan.entries).toEqual([{ kind: 'link', rowKeySha256: rowKeyHash('a'), expenseId: 'exp-b', targetProfileId: B }]);
  });

  it('income to a Malafat-fed target is refused; B’s own account is what the expense carries', () => {
    const rows = readingOf([tx('c', '120000')]);
    const refused = planConfirm(rows, results({ c: { choice: 'INCOME', reason: null } }), new Map([choice('c', { choice: 'INCOME', targetProfileId: B })]), { ...options, profileId: 'A', malafatProfiles: new Set([B]) });
    expect(refused).toEqual({ kind: 'refused', refusal: { rowKey: 'c', reason: 'INCOME_NOT_ALLOWED' } });
    const planned = planConfirm(readingOf([tx('a', '-450')]), results({ a: sug }), new Map([choice('a', { targetProfileId: B })]), {
      ...options, profileId: 'A', account: { kind: 'CARD', id: 'acct-a' }, accounts: new Map([[B, { kind: 'CARD', id: 'acct-b' }]]),
    });
    if (planned.kind !== 'plan') throw new Error('refused');
    expect(planned.plan.entries[0]).toMatchObject({ kind: 'expense', targetProfileId: B, expense: { paymentAccountId: 'acct-b', paidWith: 'CARD' } });
  });
});

describe('planConfirm with a row linked to a To-review receipt (MUT-1831)', () => {
  const receipts = new Map([['rc-1', { occurredOn: '2026-11-01', vendor: 'Sun Bakery', categoryId: 'cat-food' }]]);

  it('the receipt is approved as the row’s expense: its date, vendor and category, the bank’s amount and the statement’s account; counted as linked', () => {
    const planned = planConfirm(readingOf([tx('a', '-450')]), results({ a: { choice: 'LINK', reason: 'match', link: { kind: 'receipt', id: 'rc-1' } } }), new Map(), {
      ...options, receipts, account: { kind: 'CARD', id: 'acct-1' },
    });
    if (planned.kind !== 'plan') throw new Error('refused');
    const expense = { occurredOn: '2026-11-01', amountMinor: 450n, currency: 'ILS', vendor: 'Sun Bakery', categoryId: 'cat-food' };
    expect(planned.plan.entries).toEqual([
      {
        kind: 'expense', rowKeySha256: rowKeyHash('a'),
        expense: expect.objectContaining({ ...expense, notes: null, paidWith: 'CARD', paymentAccountId: 'acct-1' }),
        receipt: { id: 'rc-1', approved: { ...expense, amountMinor: '450' } },
      },
    ]);
    expect(planned.plan.counts).toEqual({ addedExpense: 0, addedIncome: 0, linked: 1, linkedReceipts: 1, skipped: 0, duplicates: 0 });
    // The receipt's category is checked live by the route, not again as a chosen one.
    expect(planned.plan.categoryIds).toEqual([]);
  });

  it('a chosen receipt link wins over a suggested expense; a receipt not loaded falls back to the row’s date and text', () => {
    const planned = planConfirm(
      readingOf([tx('a', '-450')]),
      results({ a: { choice: 'LINK', reason: 'match', link: { kind: 'expense', id: 'exp-1' } } }),
      new Map([choice('a', { choice: 'LINK', link: { kind: 'receipt', id: 'rc-9' } })]),
      options,
    );
    if (planned.kind !== 'plan') throw new Error('refused');
    expect(planned.plan.entries[0]).toMatchObject({ kind: 'expense', expense: { occurredOn: '2026-11-03', vendor: 'Row a', categoryId: null }, receipt: { id: 'rc-9' } });
  });
});
