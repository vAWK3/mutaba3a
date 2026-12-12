import { describe, expect, it } from 'vitest';
import { billOutstanding, billPaymentState, billStatusFor, changesPaidMoney, daysOverdue } from '../../bills/state.js';
import { payablesSummary } from '../../bills/aging.js';
import { planBillPayment } from '../../bills/allocate.js';
import type { BillRecord, ExpenseRecord } from '../../repositories/ports.js';
import { creditLeft, creditStatusFor, expenseLeft, sameVendorName, validateApplication } from '../state.js';

const bill = (over: Partial<BillRecord> = {}): BillRecord => ({
  id: 'b1', organizationId: 'o', vendorId: 'v1', vendor: 'Print House', currency: 'ILS', grossMinor: 117000n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null,
  issueDate: '2026-11-01', dueDate: '2026-12-01', status: 'OPEN', paidMinor: 0n, creditedMinor: 0n, title: null, reference: '12345', notes: null, categoryId: null, createdByUserId: null,
  version: 1, createdAt: new Date(0), updatedAt: new Date(0), deletedAt: null, ...over,
});
const expense = (over: Partial<ExpenseRecord> = {}): ExpenseRecord => ({
  id: 'e1', organizationId: 'o', occurredOn: '2026-11-10', amountMinor: 50000n, currency: 'ILS', title: null, vendor: 'Print House', vendorId: 'v1', categoryId: null, customerId: null, projectId: null, notes: null,
  createdByUserId: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, version: 1, createdAt: new Date(0), updatedAt: new Date(0), deletedAt: null, ...over,
});
const credit = { currency: 'ILS', vendorId: 'v1', vendor: 'Print House', amountMinor: 11700n, appliedMinor: 0n };

describe('MUT-1800: a bill net of its credits (bills/state.ts is the only reader)', () => {
  it('outstanding = gross − paid − credited; SETTLED when paid + credited reach the gross', () => {
    const b = bill({ paidMinor: 50000n, creditedMinor: 11700n });
    expect(billOutstanding(b)).toBe(55300n);
    expect(billPaymentState(b)).toBe('PARTIAL');
    expect(billStatusFor(b)).toBe('OPEN');
    expect(billStatusFor(bill({ paidMinor: 105300n, creditedMinor: 11700n }))).toBe('SETTLED');
    expect(billPaymentState(bill({ creditedMinor: 117000n }))).toBe('SETTLED');
    expect(billPaymentState(bill({ creditedMinor: 100n }))).toBe('PARTIAL');
    expect(billOutstanding({ grossMinor: 10n, paidMinor: 3n })).toBe(7n);
  });

  it('aging and overdue count the net; a fully credited bill is not overdue', () => {
    expect(daysOverdue(bill({ creditedMinor: 117000n }), '2026-12-20')).toBe(0);
    expect(daysOverdue(bill({ creditedMinor: 17000n }), '2026-12-20')).toBe(19);
    const [ils] = payablesSummary([bill({ creditedMinor: 17000n })], '2026-12-20');
    expect(ils!.outstandingMinor).toBe(100000n);
  });

  it('payment allocation pays only the net: more is refused', () => {
    const b = bill({ creditedMinor: 17000n });
    const over = planBillPayment({ currency: 'ILS', amountMinor: 117000n, allocations: [{ billId: 'b1', amountMinor: 117000n }] }, [b]);
    expect(over).toMatchObject({ ok: false, error: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', outstandingMinor: 100000n } });
    expect(planBillPayment({ currency: 'ILS', amountMinor: 100000n, allocations: [{ billId: 'b1', amountMinor: 100000n }] }, [b]).ok).toBe(true);
  });

  it('a credited bill keeps its money fields like a paid one', () => {
    expect(changesPaidMoney(bill({ creditedMinor: 1n }), { grossMinor: 1n })).toBe(true);
    expect(changesPaidMoney(bill(), { grossMinor: 1n })).toBe(false);
  });
});

describe('MUT-1800: validateApplication (T6)', () => {
  it('caps at the smaller of the credit left and the target left', () => {
    expect(validateApplication(credit, { kind: 'bill', bill: bill() }, 11700n)).toEqual({ ok: true, leftMinor: 11700n });
    expect(validateApplication(credit, { kind: 'bill', bill: bill() }, 11701n)).toEqual({ ok: false, reason: 'AMOUNT_OVER_LEFT', leftMinor: 11700n });
    expect(validateApplication(credit, { kind: 'bill', bill: bill({ paidMinor: 110000n }) }, 8000n)).toEqual({ ok: false, reason: 'AMOUNT_OVER_LEFT', leftMinor: 7000n });
    expect(validateApplication(credit, { kind: 'expense', expense: expense({ amountMinor: 20000n }), creditedMinor: 15000n }, 6000n)).toEqual({ ok: false, reason: 'AMOUNT_OVER_LEFT', leftMinor: 5000n });
  });

  it('refuses another currency, another supplier, a dead target and a spent credit', () => {
    expect(validateApplication(credit, { kind: 'bill', bill: bill({ currency: 'USD' }) }, 1n)).toMatchObject({ ok: false, reason: 'CURRENCY_MISMATCH' });
    expect(validateApplication(credit, { kind: 'bill', bill: bill({ vendorId: 'v2' }) }, 1n)).toMatchObject({ ok: false, reason: 'VENDOR_MISMATCH' });
    expect(validateApplication(credit, { kind: 'bill', bill: bill({ deletedAt: new Date() }) }, 1n)).toMatchObject({ ok: false, reason: 'TARGET_NOT_LIVE' });
    expect(validateApplication(credit, { kind: 'bill', bill: null }, 1n)).toMatchObject({ ok: false, reason: 'TARGET_NOT_LIVE' });
    expect(validateApplication(credit, { kind: 'expense', expense: expense({ approval: 'PENDING' }), creditedMinor: 0n }, 1n)).toMatchObject({ ok: false, reason: 'TARGET_NOT_LIVE' });
    expect(validateApplication({ ...credit, appliedMinor: 11700n }, { kind: 'bill', bill: bill() }, 1n)).toMatchObject({ ok: false, reason: 'ALREADY_APPLIED' });
  });

  it('an expense without a vendor id matches by the typed name, case-folded', () => {
    expect(validateApplication(credit, { kind: 'expense', expense: expense({ vendorId: null, vendor: '  print   HOUSE ' }), creditedMinor: 0n }, 1n).ok).toBe(true);
    expect(validateApplication(credit, { kind: 'expense', expense: expense({ vendorId: null, vendor: 'Other' }), creditedMinor: 0n }, 1n)).toMatchObject({ ok: false, reason: 'VENDOR_MISMATCH' });
    expect(sameVendorName('', '')).toBe(false);
  });

  it('left and status helpers', () => {
    expect(creditLeft({ amountMinor: 10n, appliedMinor: 4n })).toBe(6n);
    expect(creditStatusFor({ amountMinor: 10n, appliedMinor: 10n })).toBe('APPLIED');
    expect(creditStatusFor({ amountMinor: 10n, appliedMinor: 9n })).toBe('OPEN');
    expect(expenseLeft({ amountMinor: 10n }, 3n)).toBe(7n);
  });
});
