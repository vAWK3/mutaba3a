import { describe, expect, it } from 'vitest';
import { boundsFor, loadSnapshot, widenBounds } from '../snapshot.js';
import type { IsoDate } from '../../dates.js';

const TODAY = '2026-12-03' as IsoDate;
const bounds = boundsFor(TODAY, new Date('2026-12-03T10:00:00Z'));

describe('MUT-1060 the expense window (real-data check: a backlog of old invoices)', () => {
  it('stays 13 months back when every To-review receipt is recent', () => {
    expect(widenBounds(bounds, [{ filingStatus: 'TO_REVIEW', date: '2026-11-20' as IsoDate, receivedOn: '2026-12-02' as IsoDate }])).toBe(bounds);
  });

  it('starts 10 days before the oldest To-review receipt when that is older than 13 months', () => {
    const wide = widenBounds(bounds, [
      { filingStatus: 'TO_REVIEW', date: '2025-05-12' as IsoDate, receivedOn: '2026-12-02' as IsoDate },
      { filingStatus: 'TO_REVIEW', date: null, receivedOn: '2026-12-02' as IsoDate },
      { filingStatus: 'FILED', date: '2024-01-01' as IsoDate, receivedOn: '2024-01-02' as IsoDate },
    ]);
    expect(wide.expensesFrom).toBe('2025-05-02');
    expect(wide.conversionsFrom).toBe('2025-04-29');
  });

  it('loadSnapshot reads again with the wider window and keeps the old expense a candidate', async () => {
    const seen: string[] = [];
    const receipt = { id: 'r1', version: 1, filingStatus: 'TO_REVIEW', expenseId: null, billId: null, receivedOn: '2026-12-02', createdAt: new Date('2026-12-02T08:00:00Z'), contentSha256: null, approved: null, suggested: { date: { value: '2025-05-12' } } };
    const oldExpense = { id: 'e1', version: 1, occurredOn: '2025-05-02', occurredTime: null, amountMinor: 5000n, currency: 'USD', vendor: 'Host', vendorId: null, categoryId: null, notes: null, vatTreatment: null, billPaymentId: null, receiptWaived: false, createdAt: new Date('2025-05-02T00:00:00Z') };
    const store = {
      expenses: { needsReceiptIds: async () => [] as string[] },
      booksCheck: {
        dismissals: async () => [],
        snapshot: async (_org: string, b: { expensesFrom: string }) => {
          seen.push(b.expensesFrom);
          return { receipts: [receipt], expenses: b.expensesFrom <= '2025-05-02' ? [oldExpense] : [], conversions: [], vendors: [], bills: [], writtenOff: [] };
        },
      },
    };
    const org = { id: 'o1', timezone: 'Asia/Jerusalem', personalOwnerUserId: null, profileType: 'BUSINESS' };
    const { snapshot } = await loadSnapshot(store as never, org as never, new Date('2026-12-03T10:00:00Z'), null);
    expect(seen).toEqual([bounds.expensesFrom, '2025-05-02']);
    expect(snapshot.expenses.map((e) => e.id)).toEqual(['e1']);
  });
});
