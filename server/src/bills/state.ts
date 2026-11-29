import { compareIsoDates, daysBetween, type IsoDate } from '../dates.js';
import { BILL_MONEY_FIELDS, type BillRecord, type UpdateBillPatch } from '../repositories/ports.js';

/** MUT-308: how much of a bill is paid, as the portal and phone read it (AC1: PARTIAL, then SETTLED). */
export type BillPaymentState = 'UNPAID' | 'PARTIAL' | 'SETTLED';

export function billPaymentState(bill: { grossMinor: bigint; paidMinor: bigint }): BillPaymentState {
  if (bill.paidMinor <= 0n) return 'UNPAID';
  return bill.paidMinor >= bill.grossMinor ? 'SETTLED' : 'PARTIAL';
}

/** What a bill still owes. */
export function billOutstanding(bill: { grossMinor: bigint; paidMinor: bigint }): bigint {
  return bill.grossMinor - bill.paidMinor;
}

/** Whole days past the due date as of `today`, in the profile's calendar; 0 when due today or later, or paid. */
export function daysOverdue(bill: { dueDate: IsoDate; grossMinor: bigint; paidMinor: bigint }, today: IsoDate): number {
  if (billOutstanding(bill) <= 0n || compareIsoDates(bill.dueDate, today) >= 0) return 0;
  return daysBetween(bill.dueDate, today);
}

/**
 * B308-11: whether a patch would change a money field of a bill that has anything paid on it. A field sent with the
 * value it already has changes nothing, so a client that re-sends a whole form is not refused for it.
 */
export function changesPaidMoney(bill: BillRecord, patch: UpdateBillPatch): boolean {
  if (bill.paidMinor <= 0n) return false;
  return BILL_MONEY_FIELDS.some((field) => patch[field] !== undefined && patch[field] !== bill[field]);
}
