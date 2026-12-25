import type { BellReceipt } from '../repositories/ports.js';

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
