import type { Bill, BillDetail, BillPayment, PayablesSummary } from '../../api/client';
import { addDays } from '../../data/billRules';
import { todayInZone } from '../../format/dates';
import { profile } from '../../__tests__/harness';

/** MUT-309: bills for the portal tests, dated from the harness profile's today so tones don't drift with the calendar. */

export const TODAY = todayInZone('Asia/Jerusalem');
export const day = (offset: number) => addDays(TODAY, offset);

export const B1 = 'e1111111-1111-4111-8111-111111111111';
export const B2 = 'e2222222-2222-4222-8222-222222222222';
export const B3 = 'e3333333-3333-4333-8333-333333333333';
export const BP1 = 'f1111111-1111-4111-8111-111111111111';
export const RX1 = 'd9999999-9999-4999-8999-999999999999';

/** A firm profile that may read and write bills (ADR-360 d1). */
export function firmProfile(access: 'read-write' | 'read' | 'none' = 'read-write') {
  return profile({ firm: true, role: 'OWNER', access: { payments: 'read', expenses: 'read-write', capture: 'read-write', bills: access } });
}

export function bill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: B1,
    vendorId: 'v1111111-1111-4111-8111-111111111111',
    vendor: 'Al-Quds Office Supplies',
    currency: 'ILS',
    amount: '1170.00',
    vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '1000.00', vat: '170.00', gross: '1170.00' },
    issueDate: day(-28),
    dueDate: day(30),
    status: 'OPEN',
    paymentState: 'UNPAID',
    paid: '0.00',
    outstanding: '1170.00',
    overdue: false,
    daysOverdue: 0,
    title: 'Paper and toner',
    reference: 'INV-88231',
    notes: null,
    categoryId: null,
    receiptIds: [],
    createdByUserId: null,
    version: 1,
    createdAt: '2026-11-01T09:00:00Z',
    updatedAt: '2026-11-01T09:00:00Z',
    ...overrides,
  } as Bill;
}

export function partlyPaid(overrides: Partial<Bill> = {}): Bill {
  return bill({ paid: '500.00', outstanding: '670.00', paymentState: 'PARTIAL', version: 2, ...overrides });
}

export function billDetail(base: Bill, payments: BillDetail['payments'] = []): BillDetail {
  return { ...base, payments, receipts: [] } as BillDetail;
}

export function paymentOnBill(overrides: Partial<BillDetail['payments'][number]> = {}): BillDetail['payments'][number] {
  return { billPaymentId: BP1, number: 'BILLPAY-2026-0007', paidOn: day(-5), method: 'BANK', status: 'POSTED', amount: '500.00', vat: '73.00', postedExpenseId: 'x1', ...overrides };
}

export function billPayment(overrides: Partial<BillPayment> = {}): BillPayment {
  return {
    id: BP1,
    number: 'BILLPAY-2026-0008',
    vendorId: 'v1111111-1111-4111-8111-111111111111',
    currency: 'ILS',
    amount: '670.00',
    paidOn: TODAY,
    method: 'BANK',
    reference: null,
    notes: null,
    status: 'POSTED',
    reversedAt: null,
    reversalReason: null,
    allocations: [{ id: 'al1', billId: B1, amount: '670.00', vat: '97.00', postedExpenseId: 'x2' }],
    createdByUserId: null,
    version: 1,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  } as BillPayment;
}

export function payables(blocks: Array<{ currency: string; outstanding: string; overdue: string; aging?: Partial<PayablesSummary['currencies'][number]['aging']> }>): PayablesSummary {
  return {
    asOf: TODAY,
    currencies: blocks.map((b) => ({
      currency: b.currency,
      outstanding: b.outstanding,
      overdue: b.overdue,
      openBills: 1,
      overdueBills: 0,
      aging: { notDue: '0.00', days1To30: '0.00', days31To60: '0.00', days60Plus: '0.00', ...b.aging },
    })),
  } as PayablesSummary;
}
