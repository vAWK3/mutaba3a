import type { IssueDocumentInput, IssueResult, IssuedDocumentRecord } from '../repositories/ports.js';
import { paymentIdsOf } from '../summaries/output-vat.js';

/**
 * MUT-2167 (ADR-642, flow-map question 1, Basel 2026-12-17): a registered business's receipt (400) that no tax document
 * stands behind gets a tax invoice (305) for its amount. The money is already in: the receipt posted its Received, which
 * is the income. So the 305 posts nothing (no Owed, no Received); it is linked to the receipt (`originalId`) and to the
 * receipt's Received (`paymentId`), and its VAT counts once, from the 305, on the 305's date (`hasNoOwed`; the receipt is
 * not VAT-bearing). The VAT period is the accountant's to confirm; the 305's date is the default.
 *
 * Offered only while the receipt's money stands on its own: a receipt that pays a tax invoice or a transaction invoice
 * (its Received pays an Owed, whose VAT already counts through that Owed) is refused, as is one whose money was
 * reversed. One 305 per receipt. Both stores ask `receiptInvoiceRefusal` under the receipt's lock. Pure.
 */

/** What a store reads of the receipt a 305 documents, under its lock. */
export interface ReceiptInvoiceFacts {
  receipt: Pick<IssuedDocumentRecord, 'docType' | 'customerId' | 'currency' | 'grossMinor' | 'originalId'> | null;
  /** Every Received the receipt posted is still POSTED. */
  moneyStands: boolean;
  /** A Received of the receipt has a live allocation on an Owed (it pays something). */
  paysOwed: boolean;
  /** A tax invoice already documents the receipt. */
  documented: boolean;
}

/** Whether this request is a tax invoice for an earlier document (a receipt here; MUT-2168 adds a transaction invoice). */
export function invoicesEarlierDocument(input: Pick<IssueDocumentInput, 'docType' | 'appliesToDocumentId'>): boolean {
  return input.docType === 'TAX_INVOICE' && !!input.appliesToDocumentId;
}

/** The Received a receipt posted (its payment and its payment lines'). */
export const receiptPaymentIds = (receipt: Pick<IssuedDocumentRecord, 'paymentId' | 'paymentLines'>): string[] => paymentIdsOf(receipt);

export function receiptInvoiceRefusal(
  facts: ReceiptInvoiceFacts,
  input: Pick<IssueDocumentInput, 'customerId' | 'currency' | 'composed'>,
): Extract<IssueResult, { kind: 'original_not_found' | 'original_refused' }> | null {
  const { receipt } = facts;
  if (!receipt || receipt.docType !== 'RECEIPT' || !receipt.customerId || receipt.customerId !== input.customerId) return { kind: 'original_not_found' };
  if (receipt.originalId || facts.paysOwed) return { kind: 'original_refused', reason: 'RECEIPT_PAYS_INVOICE' };
  if (!facts.moneyStands) return { kind: 'original_refused', reason: 'RECEIPT_REVERSED' };
  if (facts.documented) return { kind: 'original_refused', reason: 'RECEIPT_ALREADY_DOCUMENTED' };
  if (receipt.currency !== input.currency) return { kind: 'original_refused', reason: 'CURRENCY_MISMATCH' };
  if (receipt.grossMinor !== input.composed.grossMinor) return { kind: 'original_refused', reason: 'AMOUNT_MISMATCH' };
  return null;
}

/**
 * A tax invoice that documents a receipt: no Owed of its own and none shared, linked to the receipt's Received. It is
 * paid in full from the day it is issued (`settlementOf`, the `issued_document_states` view).
 */
export function documentsReceipt(doc: Pick<IssuedDocumentRecord, 'docType' | 'receivableId' | 'shareReceivableId' | 'paymentId'>): boolean {
  return doc.docType === 'TAX_INVOICE' && doc.receivableId === null && doc.shareReceivableId === null && doc.paymentId !== null;
}
