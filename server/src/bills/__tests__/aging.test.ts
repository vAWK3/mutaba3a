import { describe, expect, it } from 'vitest';
import { payablesSummary, type AgingBill } from '../aging.js';
import { billPaymentState, daysOverdue } from '../state.js';

/** MUT-308 (firm-books §8.3, AC2): payables per currency with aging buckets; nothing summed across currencies. */
describe('payablesSummary', () => {
  const asOf = '2026-11-29';
  const b = (currency: string, dueDate: string, grossMinor: bigint, paidMinor = 0n): AgingBill => ({ currency, dueDate, grossMinor, paidMinor, status: paidMinor === grossMinor ? 'SETTLED' : 'OPEN' });

  it('buckets by days past due: not due (today included), 1–30, 31–60, over 60', () => {
    const summary = payablesSummary(
      [
        b('ILS', '2026-11-29', 1000n), // due today: not due
        b('ILS', '2026-12-10', 2000n), // not due
        b('ILS', '2026-11-28', 300n), // 1 day
        b('ILS', '2026-10-30', 400n), // 30 days
        b('ILS', '2026-10-29', 500n), // 31 days
        b('ILS', '2026-09-30', 600n), // 60 days
        b('ILS', '2026-09-29', 700n), // 61 days
      ],
      asOf,
    );
    expect(summary).toEqual([
      {
        currency: 'ILS',
        outstandingMinor: 5500n,
        overdueMinor: 2500n,
        openBills: 7,
        overdueBills: 5,
        aging: { notDueMinor: 3000n, days1To30Minor: 700n, days31To60Minor: 1100n, days60PlusMinor: 700n },
      },
    ]);
  });

  it('counts what is still owed, not the gross; settled bills drop out', () => {
    const [ils] = payablesSummary([b('ILS', '2026-11-01', 10000n, 4000n), b('ILS', '2026-11-01', 5000n, 5000n)], asOf);
    expect(ils).toMatchObject({ outstandingMinor: 6000n, openBills: 1, aging: { days1To30Minor: 6000n } });
  });

  it('one block per currency, sorted by code, never added together', () => {
    const summary = payablesSummary([b('USD', '2026-12-01', 100n), b('ILS', '2026-12-01', 100n), b('JOD', '2026-11-01', 1000n)], asOf);
    expect(summary.map((s) => [s.currency, s.outstandingMinor])).toEqual([
      ['ILS', 100n],
      ['JOD', 1000n],
      ['USD', 100n],
    ]);
  });

  it('nothing open: no blocks', () => {
    expect(payablesSummary([], asOf)).toEqual([]);
  });
});

describe('billPaymentState and daysOverdue', () => {
  it('UNPAID, PARTIAL, SETTLED from paid against gross', () => {
    expect(billPaymentState({ grossMinor: 100n, paidMinor: 0n })).toBe('UNPAID');
    expect(billPaymentState({ grossMinor: 100n, paidMinor: 40n })).toBe('PARTIAL');
    expect(billPaymentState({ grossMinor: 100n, paidMinor: 100n })).toBe('SETTLED');
  });

  it('days overdue counts from the day after the due date; 0 when due today or later, or settled', () => {
    expect(daysOverdue({ dueDate: '2026-11-28', grossMinor: 1n, paidMinor: 0n }, '2026-11-29')).toBe(1);
    expect(daysOverdue({ dueDate: '2026-11-29', grossMinor: 1n, paidMinor: 0n }, '2026-11-29')).toBe(0);
    expect(daysOverdue({ dueDate: '2026-12-29', grossMinor: 1n, paidMinor: 0n }, '2026-11-29')).toBe(0);
    expect(daysOverdue({ dueDate: '2026-10-01', grossMinor: 1n, paidMinor: 1n }, '2026-11-29')).toBe(0);
  });
});
