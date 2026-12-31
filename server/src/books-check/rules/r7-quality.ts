import { noteNamesAmount } from '../note-amount.js';
import type { SnapExpense, SnapReceipt, SnapVendor } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R7 (plan D4): data quality on an expense, always SUGGESTED, never on one a bill posted.
 *  (a) no category: the vendor's last category when it has one (`SET_FIELD`), else open the expense;
 *  (b) no vendor, and its one filed receipt names one;
 *  (c) on a business profile, its one filed receipt shows VAT in the same currency and the expense records none;
 *  (d) its amount differs from its one filed receipt's total in the same currency (153.00 for 153.03), unless the
 *      expense's own note names that total (MUT-2819: the person already said why).
 * (b)–(d) read only an expense with exactly one receipt: with more, which one the field came from is unknown.
 */
export function r7Findings(expenses: readonly SnapExpense[], receipts: ReadonlyMap<string, SnapReceipt>, vendors: ReadonlyMap<string, SnapVendor>, business: boolean): DraftFinding[] {
  const out: DraftFinding[] = [];
  const add = (e: SnapExpense, kind: string, receipt: SnapReceipt | null, action: 'SET_FIELD' | 'OPEN_EXPENSE', args: DraftFinding['actionArgs']) =>
    out.push({
      rule: 'R7',
      confidence: 'SUGGESTED',
      subjectKey: `R7:${kind}:e:${e.id}`,
      subjectOn: e.occurredOn,
      refs: { receiptIds: receipt ? [receipt.id] : [], expenseIds: [e.id], candidates: [] },
      action,
      actionArgs: { expenseId: e.id, ...args },
    });
  for (const e of expenses) {
    if (e.billPosted) continue;
    if (e.categoryId === null) {
      const last = e.vendorId ? (vendors.get(e.vendorId)?.lastCategoryId ?? null) : null;
      if (last) add(e, 'category', null, 'SET_FIELD', { field: 'categoryId', value: last });
      else add(e, 'category', null, 'OPEN_EXPENSE', { field: 'categoryId' });
    }
    const receipt = e.receiptIds.length === 1 ? (receipts.get(e.receiptIds[0]!) ?? null) : null;
    if (!receipt) continue;
    if (!e.vendor?.trim() && receipt.vendorName?.trim()) add(e, 'vendor', receipt, 'SET_FIELD', { field: 'vendor', value: receipt.vendorName.trim() });
    const sameCurrency = receipt.currency === e.currency;
    if (business && e.vatTreatment === null && sameCurrency && receipt.vatMinor !== null && receipt.vatMinor > 0n) {
      add(e, 'vat', receipt, 'SET_FIELD', { field: 'vat', vatMinor: receipt.vatMinor.toString(), vatRateBasisPoints: receipt.vatRateBasisPoints });
    }
    if (sameCurrency && receipt.totalMinor !== null && receipt.totalMinor !== e.amountMinor && !noteNamesAmount(e.notes, receipt.totalMinor, e.currency)) {
      add(e, 'amount', receipt, 'SET_FIELD', { field: 'amountMinor', value: receipt.totalMinor.toString() });
    }
  }
  return out;
}
