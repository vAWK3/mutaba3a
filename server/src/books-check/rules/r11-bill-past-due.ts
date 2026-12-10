import type { IsoDate } from '../../dates.js';
import type { SnapBill } from '../types.js';
import type { DraftFinding } from './draft.js';

/** What a bill finding carries for the row to draw without another read (ids and field values; never logged). */
export const billArgs = (b: SnapBill) => ({ billId: b.id, vendor: b.vendor, amountMinor: b.grossMinor.toString(), currency: b.currency, dueOn: b.dueOn, paidOn: b.paidOn });

/**
 * R11 (MUT-1422): an unpaid bill (still OPEN) whose due day has passed, on a business profile. One SUGGESTED finding per
 * bill; its fix opens Pay bill. Nothing to apply on the server: the person pays it there, and the finding goes with the
 * next run.
 */
export function r11Findings(bills: readonly SnapBill[], business: boolean, today: IsoDate): DraftFinding[] {
  if (!business) return [];
  return bills
    .filter((b) => b.status === 'OPEN' && b.dueOn < today)
    .map((b) => ({
      rule: 'R11',
      confidence: 'SUGGESTED',
      subjectKey: `R11:b:${b.id}`,
      subjectOn: b.dueOn,
      refs: { receiptIds: [], expenseIds: [], candidates: [] },
      action: 'PAY_BILL',
      actionArgs: billArgs(b),
    }));
}
