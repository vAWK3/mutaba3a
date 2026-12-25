import type { BellReceipt, ExpenseReceiptRecord } from '../repositories/ports.js';

/** MUT-2619: what `forBell` carries besides where the receipt is; both stores build it here. */
export function bellFieldsOf(r: ExpenseReceiptRecord): Pick<BellReceipt, 'uploadBatchId' | 'uploadedByUserId' | 'filingStatus' | 'expenseId' | 'billId' | 'supplierCreditId' | 'suggested' | 'aiReadStatus' | 'unknownAt'> {
  return {
    uploadBatchId: r.uploadBatchId ?? null,
    uploadedByUserId: r.uploadedByUserId,
    filingStatus: r.filingStatus,
    expenseId: r.expenseId,
    billId: r.billId ?? null,
    supplierCreditId: r.supplierCreditId ?? null,
    suggested: r.suggested,
    aiReadStatus: r.aiReadStatus ?? 'NONE',
    unknownAt: r.unknownAt ?? null,
  };
}

/**
 * MUT-2606: what a "Receipts read" notification opens, for the push and the bell alike. One receipt: itself. Several
 * still waiting from the same upload batch: the list (no `receiptId`). A deleted one says so.
 */
export interface ReceiptBellTarget {
  profileId: string;
  receiptId?: string;
  deleted?: true;
}

export function receiptBellTarget(receipt: BellReceipt): ReceiptBellTarget {
  const profileId = receipt.organizationId;
  if (receipt.deleted) return { profileId, deleted: true };
  return receipt.waitingInBatch >= 2 ? { profileId } : { profileId, receiptId: receipt.id };
}
