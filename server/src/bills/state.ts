import { compareIsoDates, daysBetween, type IsoDate } from '../dates.js';
import { BILL_MONEY_FIELDS, type BillRecord, type UpdateBillPatch } from '../repositories/ports.js';

/** MUT-308: how much of a bill is paid, as the portal and phone read it (AC1: PARTIAL, then SETTLED). MUT-1800: credits count as paid. */
export type BillPaymentState = 'UNPAID' | 'PARTIAL' | 'SETTLED';

/** The money fields every bill reader needs. `creditedMinor` absent reads 0 (MUT-1800). */
export interface BillMoney {
  grossMinor: bigint;
  paidMinor: bigint;
  creditedMinor?: bigint;
}

/** Paid plus credited: what no longer stands owed. */
function covered(bill: BillMoney): bigint {
  return bill.paidMinor + (bill.creditedMinor ?? 0n);
}

export function billPaymentState(bill: BillMoney): BillPaymentState {
  const done = covered(bill);
  if (done <= 0n) return 'UNPAID';
  return done >= bill.grossMinor ? 'SETTLED' : 'PARTIAL';
}

/** What a bill still owes: gross − paid − credited (MUT-1800, ADR-527). The only reader of a bill's outstanding. */
export function billOutstanding(bill: BillMoney): bigint {
  return bill.grossMinor - covered(bill);
}

/** The status a bill's money gives it: SETTLED exactly when paid + credited reach the gross (the DB CHECK). */
export function billStatusFor(bill: BillMoney): 'OPEN' | 'SETTLED' {
  return billOutstanding(bill) === 0n ? 'SETTLED' : 'OPEN';
}

/** Whole days past the due date as of `today`, in the profile's calendar; 0 when due today or later, or paid. */
export function daysOverdue(bill: BillMoney & { dueDate: IsoDate }, today: IsoDate): number {
  if (billOutstanding(bill) <= 0n || compareIsoDates(bill.dueDate, today) >= 0) return 0;
  return daysBetween(bill.dueDate, today);
}

/**
 * B308-11: whether a patch would change a money field of a bill that has anything paid or credited on it (MUT-1800). A
 * field sent with the value it already has changes nothing, so a client that re-sends a whole form is not refused for it.
 */
export function changesPaidMoney(bill: BillRecord, patch: UpdateBillPatch): boolean {
  if (covered(bill) <= 0n) return false;
  return BILL_MONEY_FIELDS.some((field) => patch[field] !== undefined && patch[field] !== bill[field]);
}
