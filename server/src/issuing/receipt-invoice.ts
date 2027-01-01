import type { AllocationRecord, IssueDocumentInput, IssueResult, IssuedDocumentRecord, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { creditCap } from './credit-split.js';
import { paymentIdsOf } from '../summaries/output-vat.js';
import { wasUndone } from './recorded-money.js';

/**
 * MUT-2167 (ADR-642, flow-map question 1, Basel 2026-12-17): a registered business's receipt (400) that no tax document
 * stands behind gets a tax invoice (305) for its amount. The money is already in: the receipt posted its Received, which
 * is the income. So the 305 posts nothing (no Owed, no Received); it is linked to the receipt (`originalId`) and to the
 * receipt's Received (`paymentId`), and its VAT counts once, from the 305, on the 305's date (`countedByItself`; the receipt is
 * not VAT-bearing). The VAT period is the accountant's to confirm; the 305's date is the default.
 *
 * MUT-2835 (ADR-830): a receipt partly used for an invoice takes a 305 for the rest of it. That one posts an Owed of its
 * own and the free money pays it in the same transaction, so each part counts through its own Owed (`receiptMoneyOf`).
 *
 * A receipt whose money is all on an invoice or a transaction invoice (its VAT already counts through that Owed) is
 * refused, as is one whose money was reversed. One live 305 per receipt (MUT-2194: one a credit note covers in full no longer counts). Both stores ask `receiptInvoiceRefusal` under the receipt's lock. Pure.
 */

/** What a store reads of the receipt a 305 documents, under its lock. */
export interface ReceiptInvoiceFacts {
  receipt: Pick<IssuedDocumentRecord, 'docType' | 'customerId' | 'currency' | 'grossMinor' | 'originalId'> | null;
  /** Every Received the receipt posted is still POSTED. */
  moneyStands: boolean;
  money: ReceiptMoney;
  /** A live tax invoice with no Owed of its own (not covered in full by credit notes) already documents the whole receipt. */
  documented: boolean;
}

/** Whether this request is a tax invoice for an earlier document (a receipt here; MUT-2168 adds a transaction invoice). */
export function invoicesEarlierDocument(input: Pick<IssueDocumentInput, 'docType' | 'appliesToDocumentId'>): boolean {
  return input.docType === 'TAX_INVOICE' && !!input.appliesToDocumentId;
}

/** The Received a receipt posted (its payment and its payment lines'). */
export const receiptPaymentIds = (receipt: Pick<IssuedDocumentRecord, 'paymentId' | 'paymentLines'>): string[] => paymentIdsOf(receipt);

/** What of a receipt's money is used (on an Owed, or given back) and what is free, over its Received. */
export interface ReceiptMoney {
  usedMinor: bigint;
  freeMinor: bigint;
}

export function receiptMoneyOf(payments: ReadonlyArray<Pick<PaymentRecord, 'amountMinor' | 'allocatedMinor'>>): ReceiptMoney {
  const usedMinor = payments.reduce((sum, p) => sum + p.allocatedMinor, 0n);
  return { usedMinor, freeMinor: payments.reduce((sum, p) => sum + p.amountMinor, 0n) - usedMinor };
}

/**
 * MUT-2835: its tax invoice posts an Owed that the free money pays: part of the money is used, or was ever on an Owed (a
 * credit note freed it), since the ledger then holds it as the client's money and not as income. An Undo never counted.
 */
export const invoicePostsOwed = (money: ReceiptMoney, allocations: ReadonlyArray<Pick<AllocationRecord, 'clientRequestKey'>>): boolean =>
  money.freeMinor > 0n && (money.usedMinor > 0n || allocations.some((a) => !wasUndone(a)));

/** What a tax invoice for the receipt must be for: all of it, or the free rest; 0 when nothing is free. */
export const invoiceableMinor = (receipt: Pick<IssuedDocumentRecord, 'grossMinor'>, money: ReceiptMoney): bigint => (money.usedMinor > 0n ? money.freeMinor : receipt.grossMinor);

export function receiptInvoiceRefusal(
  facts: ReceiptInvoiceFacts,
  input: Pick<IssueDocumentInput, 'customerId' | 'currency' | 'composed'>,
): Extract<IssueResult, { kind: 'original_not_found' | 'original_refused' }> | null {
  const { receipt } = facts;
  if (!receipt || receipt.docType !== 'RECEIPT' || !receipt.customerId || receipt.customerId !== input.customerId) return { kind: 'original_not_found' };
  if (receipt.originalId || invoiceableMinor(receipt, facts.money) <= 0n) return { kind: 'original_refused', reason: 'RECEIPT_PAYS_INVOICE' };
  if (!facts.moneyStands) return { kind: 'original_refused', reason: 'RECEIPT_REVERSED' };
  if (facts.documented) return { kind: 'original_refused', reason: 'RECEIPT_ALREADY_DOCUMENTED' };
  if (receipt.currency !== input.currency) return { kind: 'original_refused', reason: 'CURRENCY_MISMATCH' };
  if (invoiceableMinor(receipt, facts.money) !== input.composed.grossMinor) return { kind: 'original_refused', reason: 'AMOUNT_MISMATCH' };
  return null;
}

/**
 * A tax invoice that documents a receipt: no Owed of its own and none shared, linked to the receipt's Received. It is
 * paid in full from the day it is issued (`settlementOf`, the `issued_document_states` view).
 */
export function documentsReceipt(doc: Pick<IssuedDocumentRecord, 'docType' | 'receivableId' | 'shareReceivableId' | 'paymentId'>): boolean {
  return doc.docType === 'TAX_INVOICE' && doc.receivableId === null && doc.shareReceivableId === null && doc.paymentId !== null;
}

/**
 * MUT-2168 (ADR-642, flow-map question 2, Basel 2026-12-17): a tax invoice for a transaction invoice's (300) open amount.
 * It bills the 300's Owed (`shareReceivableId`), posts no Owed of its own, and closes the 300: it counts as covering the
 * request (`referringToRequest`), so a later 320 or 400 against the 300 is refused (REQUEST_SETTLED) and the VAT counts
 * once, from the 305 (through the 300's Owed, `outputVatRowsOf`). Payments after it are receipts against the 305.
 *
 * The 305 is for exactly what is left: the request's gross less what its documents cover, which must also be what its
 * Owed still owes (no payment on it waits for its document; that one's tax invoice/receipt comes first). Both stores ask
 * this under the Owed's lock, the lock every 320 or 400 against the request takes.
 */
export interface RequestInvoiceFacts {
  request: Pick<IssuedDocumentRecord, 'docType' | 'customerId' | 'currency' | 'grossMinor' | 'receivableId'> | null;
  cancelled: boolean;
  /** What the request's live 320s, 400s and 305s cover. */
  coveredMinor: bigint;
  /** The request's Owed, locked: what it still owes (0 when settled). */
  owedOutstandingMinor: bigint | null;
}

export function requestInvoiceRefusal(
  facts: RequestInvoiceFacts,
  input: Pick<IssueDocumentInput, 'customerId' | 'currency' | 'composed'>,
): Extract<IssueResult, { kind: 'original_not_found' | 'original_refused' }> | null {
  const { request } = facts;
  if (!request || request.docType !== 'PAYMENT_REQUEST' || !request.receivableId || facts.owedOutstandingMinor === null || request.customerId !== input.customerId || facts.cancelled) return { kind: 'original_not_found' };
  const open = request.grossMinor - facts.coveredMinor;
  if (open <= 0n) return { kind: 'original_refused', reason: 'REQUEST_SETTLED' };
  if (request.currency !== input.currency) return { kind: 'original_refused', reason: 'CURRENCY_MISMATCH' };
  if (input.composed.grossMinor !== open || input.composed.grossMinor !== facts.owedOutstandingMinor) return { kind: 'original_refused', reason: 'AMOUNT_MISMATCH' };
  return null;
}

/** A tax invoice that bills a transaction invoice's open amount: no Owed of its own, a share of the request's. */
export function billsRequestShare(doc: Pick<IssuedDocumentRecord, 'docType' | 'receivableId' | 'shareReceivableId'>): boolean {
  return doc.docType === 'TAX_INVOICE' && doc.receivableId === null && doc.shareReceivableId !== null;
}

/** The Owed a document's money lands on: its own, or (MUT-2168) the request's a 305 bills. */
export function owedOf(doc: Pick<IssuedDocumentRecord, 'docType' | 'receivableId' | 'shareReceivableId'>): string | null {
  return doc.receivableId ?? (billsRequestShare(doc) ? doc.shareReceivableId : null);
}

/**
 * MUT-2194 (ADR-642 point 7): a credit note on a tax invoice with no Owed of its own. It posts nothing to the ledger, as
 * the 305 it credits posted nothing; the VAT comes off through the documents (`vat-load.ts`).
 *
 *  - A receipt's 305: any part not credited yet. Credited in full, the receipt is without a tax document again.
 *  - A 305 that bills a request's open amount: all of it, while nothing was paid on it. The 300 is open again for the same
 *    amount and its Owed still owes it, so the 300 can be billed, paid or cancelled as before the 305. A part can't be
 *    credited (AMOUNT_MISMATCH): whether the client then owes less is not decided (ADR-642).
 */
type NoOwedInvoice = Pick<IssuedDocumentRecord, 'docType' | 'grossMinor' | 'receivableId' | 'shareReceivableId' | 'paymentId'>;
type OwedMoney = Pick<ReceivableRecord, 'grossMinor' | 'paidMinor' | 'creditedMinor'>;

export function hasNoOwnOwed(doc: Pick<NoOwedInvoice, 'docType' | 'receivableId' | 'shareReceivableId' | 'paymentId'>): boolean {
  return documentsReceipt(doc) || billsRequestShare(doc);
}

/** What the request's Owed still owes of the share this 305 bills: what was paid past its earlier part is the 305's. */
export function unpaidShareMinor(doc: Pick<NoOwedInvoice, 'grossMinor'>, owed: OwedMoney): bigint {
  const paid = owed.paidMinor + owed.creditedMinor - (owed.grossMinor - doc.grossMinor);
  return paid <= 0n ? doc.grossMinor : paid >= doc.grossMinor ? 0n : doc.grossMinor - paid;
}

/** What a credit note may credit of such a 305 now (0 when nothing). `owed` is the request's, for a 305 that bills its share. */
export function creditableMinorOf(doc: NoOwedInvoice, owed: OwedMoney | null, creditedMinor: bigint): bigint {
  const left = creditCap(doc.grossMinor, creditedMinor);
  if (!billsRequestShare(doc)) return left;
  return owed && left === doc.grossMinor && unpaidShareMinor(doc, owed) === doc.grossMinor ? doc.grossMinor : 0n;
}

/** Why the credit note is refused, or null. Both stores ask it under the receipt's (or the request's Owed's) lock. */
export function noOwedCreditRefusal(
  facts: { invoice: NoOwedInvoice; owed: OwedMoney | null; creditedMinor: bigint },
  input: Pick<IssueDocumentInput, 'composed'>,
): Extract<IssueResult, { kind: 'credit_exceeds_original' | 'original_paid' | 'original_not_found' | 'original_refused' }> | null {
  const { invoice, owed } = facts;
  const maximumMinor = creditCap(invoice.grossMinor, facts.creditedMinor);
  if (input.composed.grossMinor > maximumMinor) return { kind: 'credit_exceeds_original', maximumMinor };
  if (!billsRequestShare(invoice)) return null;
  if (!owed) return { kind: 'original_not_found' };
  const outstandingMinor = unpaidShareMinor(invoice, owed);
  if (outstandingMinor < invoice.grossMinor) return { kind: 'original_paid', outstandingMinor };
  return input.composed.grossMinor === invoice.grossMinor ? null : { kind: 'original_refused', reason: 'AMOUNT_MISMATCH' };
}
