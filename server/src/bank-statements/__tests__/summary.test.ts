import { describe, expect, it } from 'vitest';
import { statementSummaryOf } from '../summary.js';
import type { StatementReading, StatementTransaction } from '../types.js';

const row = (date: string, amountMinor: string, currency: StatementTransaction['currency']): StatementTransaction =>
  ({ page: 1, date, description: 'x', category: null, amountMinor, currency, original: null, installment: null, balanceMinor: null, rowKey: `${date}${amountMinor}` }) as StatementTransaction;
const reading = (currency: StatementReading['currency'], transactions: StatementTransaction[]): StatementReading =>
  ({ kind: 'card', accountTail: '1234', statementDate: null, currency, transactions, unreadable: [], checks: [] }) as StatementReading;

describe('statementSummaryOf (MUT-1495)', () => {
  it('the period runs from the first to the last transaction date; the total is the signed sum in the statement’s currency', () => {
    const s = statementSummaryOf(reading('ILS', [row('2026-11-09', '-900', 'ILS'), row('2026-10-28', '-500', 'ILS'), row('2026-11-03', '1200', 'ILS')]));
    expect(s).toEqual({ periodFrom: '2026-10-28', periodTo: '2026-11-09', totalMinor: '-200', currency: 'ILS' });
  });

  it('leaves out rows in another currency (money keeps its currency)', () => {
    const s = statementSummaryOf(reading('ILS', [row('2026-11-01', '-500', 'ILS'), row('2026-11-02', '-9900', 'USD')]));
    expect(s.totalMinor).toBe('-500');
  });

  it('takes the currency its rows share when the statement names none, and none when they differ', () => {
    expect(statementSummaryOf(reading(null, [row('2026-11-01', '-500', 'USD'), row('2026-11-02', '100', 'USD')]))).toMatchObject({ currency: 'USD', totalMinor: '-400' });
    expect(statementSummaryOf(reading(null, [row('2026-11-01', '-500', 'USD'), row('2026-11-02', '100', 'EUR')]))).toMatchObject({ currency: null, totalMinor: null });
  });

  it('is empty for a statement with no rows, and sums past 2^53 exactly', () => {
    expect(statementSummaryOf(reading('ILS', []))).toEqual({ periodFrom: null, periodTo: null, totalMinor: null, currency: null });
    expect(statementSummaryOf(reading('ILS', [row('2026-11-01', '9007199254740993', 'ILS'), row('2026-11-02', '2', 'ILS')])).totalMinor).toBe('9007199254740995');
  });
});
