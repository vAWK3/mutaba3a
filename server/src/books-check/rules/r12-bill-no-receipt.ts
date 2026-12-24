import { addDays, type IsoDate } from '../../dates.js';
import type { SnapBill } from '../types.js';
import type { DraftFinding } from './draft.js';
import { billArgs } from './r11-bill-past-due.js';

/** A paid bill waits this many days for its קבלה before it is a finding (the supplier needs a moment to send it). */
export const R12_GRACE_DAYS = 3;

/**
 * R12 (MUT-1422): a paid bill with no proof of payment on it, three or more days after its last payment, on a business
 * profile. What counts as proof is `isProofKind` (expenses/backing.ts, MUT-2040), as Needs receipt reads it: snapshot.ts
 * sets `hasProof` from it. One SUGGESTED finding per bill; its fix adds the קבלה on the payment.
 */
export function r12Findings(bills: readonly SnapBill[], business: boolean, today: IsoDate): DraftFinding[] {
  if (!business) return [];
  const due = addDays(today, -R12_GRACE_DAYS);
  return bills
    .filter((b) => b.status === 'SETTLED' && b.paidOn !== null && b.paidOn <= due && !b.hasProof)
    .map((b) => ({
      rule: 'R12',
      confidence: 'SUGGESTED',
      subjectKey: `R12:b:${b.id}`,
      subjectOn: b.paidOn,
      refs: { receiptIds: [], expenseIds: [], candidates: [] },
      action: 'ADD_BILL_RECEIPT',
      actionArgs: billArgs(b),
    }));
}
