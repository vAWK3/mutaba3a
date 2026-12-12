import { describe, expect, it } from 'vitest';
import { summarizeExpenses } from '../../expenses/summary.js';
import type { ExpenseCreditInRange } from '../../repositories/ports.js';
import { summarizeActivity } from '../activity.js';
import { isSpendCredit, spendCreditRows, withSpendCredits } from '../spend-credits.js';

const credit = (over: Partial<ExpenseCreditInRange> = {}): ExpenseCreditInRange => ({ applicationId: 'a1', expenseId: 'e1', currency: 'ILS', amountMinor: 20000n, appliedOn: '2026-12-05', categoryId: 'cat', vendorId: 'v', vendor: 'Print House', customerId: null, projectId: null, ...over });
const expense = (over: Partial<{ currency: string; amountMinor: bigint; occurredOn: string; categoryId: string | null; customerId: string | null }> = {}) => ({ currency: 'ILS', amountMinor: 100000n, occurredOn: '2026-11-18', categoryId: 'cat', customerId: null, ...over });

describe('MUT-1810: spend nets supplier credits on the credit note\'s date', () => {
  it('a credit is a negative spend row on its own date, under the expense\'s category; never counted as an expense', () => {
    const rows = spendCreditRows([credit()]);
    expect(rows).toEqual([{ credit: true, currency: 'ILS', amountMinor: -20000n, occurredOn: '2026-12-05', categoryId: 'cat', customerId: null, projectId: null, vendorId: 'v' }]);
    expect(isSpendCredit(rows[0]!)).toBe(true);
    const [ils] = summarizeExpenses(withSpendCredits([expense()], [credit()]));
    expect(ils).toMatchObject({ total: '800.00', count: 1, byCategory: [{ categoryId: 'cat', total: '800.00', count: 1 }] });
    // A month with only the credit: negative, as it is (no clamping), and no expense counted.
    expect(summarizeExpenses(withSpendCredits([], [credit()]))).toEqual([{ currency: 'ILS', total: '-200.00', count: 0, byCategory: [{ categoryId: 'cat', total: '-200.00', count: 0 }], byCustomer: [{ customerId: null, total: '-200.00', count: 0 }] }]);
  });

  it('narrowed to a client or a project, only that one\'s credits', () => {
    const rows = withSpendCredits([], [credit({ customerId: 'c1' }), credit({ customerId: 'c2', applicationId: 'a2' })], { customerId: 'c1' });
    expect(rows).toHaveLength(1);
    expect(withSpendCredits([], [credit({ projectId: 'p1' })], { projectId: 'p2' })).toEqual([]);
  });

  it('the activity summary lowers the credit\'s month and leaves the expense\'s month as it was; currencies stay apart', () => {
    const summary = summarizeActivity({
      payments: [],
      expenses: [expense()],
      expenseCredits: spendCreditRows([credit(), credit({ applicationId: 'a2', currency: 'USD', amountMinor: 500n })]),
      allocations: [],
      receivables: [],
      refunds: [],
      from: '2026-11-01',
      to: '2026-12-31',
      bucket: 'month',
    });
    const month = (m: string) => summary.history.find((h) => h.month === m)!.currencies;
    expect(month('2026-11')).toMatchObject([{ currency: 'ILS', spent: '1000.00' }]);
    expect(month('2026-12')).toMatchObject([{ currency: 'ILS', spent: '-200.00', byCategory: [{ categoryId: 'cat', total: '-200.00', count: 0 }] }, { currency: 'USD', spent: '-5.00' }]);
    expect(summary.currencies.find((c) => c.currency === 'ILS')!.spent).toBe('800.00');
    expect(summary.dataSince).toBe('2026-11-18');
  });
});
