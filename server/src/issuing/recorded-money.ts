import type { LinkedDocumentRow, PaymentRecord } from '../repositories/ports.js';
import { isLive } from './payment-request.js';

/**
 * MUT-2828, MUT-2829 (ADR-828): what a person is asked before a receipt or a tax invoice receipt is issued beside money
 * already recorded or an invoice still owed, and what "Same payment" does for each payment. Questions, never refusals:
 * a caller that does not ask issues as before. Pure.
 */

/** ISSUE_FROM_PAYMENT: issue the receipt from it (`fromEntry`). PUT_ON_INVOICE: it has its receipt, so only its money moves. */
export type SamePayment = 'ISSUE_FROM_PAYMENT' | 'PUT_ON_INVOICE';

type RecordedPayment = Pick<PaymentRecord, 'id' | 'status' | 'origin' | 'amountMinor' | 'allocatedMinor' | 'receiptNumber' | 'notForInvoice'>;

export const freeMinor = (p: Pick<PaymentRecord, 'amountMinor' | 'allocatedMinor'>): bigint => p.amountMinor - p.allocatedMinor;

const standsOn = (d: LinkedDocumentRow, paymentId: string) => d.paymentId === paymentId || d.paymentLineIds.includes(paymentId);

/** The receipt (or tax invoice receipt) issued for the payment, from `linkedDocuments`. */
export function receiptOf(paymentId: string, documents: readonly LinkedDocumentRow[]): LinkedDocumentRow | null {
  return documents.find((d) => (d.docType === 'RECEIPT' || d.docType === 'TAX_INVOICE_RECEIPT') && standsOn(d, paymentId)) ?? null;
}

/**
 * What "Same payment" does with this payment, or null when it can't be the invoice's money: nothing of it is free, it is
 * not for invoice, or a tax document already stands on it (a tax invoice receipt, or a receipt with a live tax invoice
 * of its own or naming another document). `documents` is `linkedDocuments` for the payment.
 */
export function samePaymentOf(p: RecordedPayment, documents: readonly LinkedDocumentRow[]): SamePayment | null {
  if (p.status !== 'POSTED' || p.notForInvoice || freeMinor(p) <= 0n) return null;
  const receipt = receiptOf(p.id, documents);
  if (!receipt) {
    if (p.receiptNumber) return 'PUT_ON_INVOICE';
    return p.allocatedMinor === 0n && (p.origin === 'CAPTURE' || p.origin === 'INTEGRATION') ? 'ISSUE_FROM_PAYMENT' : null;
  }
  if (receipt.docType !== 'RECEIPT' || receipt.originalId) return null;
  const creditedOn = (id: string) => documents.reduce((sum, d) => sum + (d.docType === 'CREDIT_NOTE' && d.originalId === id ? d.grossMinor : 0n), 0n);
  const invoiced = documents.some((d) => d.docType === 'TAX_INVOICE' && d.originalId === receipt.id && isLive({ grossMinor: d.grossMinor, creditedMinor: creditedOn(d.id) }));
  return invoiced ? null : 'PUT_ON_INVOICE';
}

/** Marks the allocation a person's "Same payment" wrote, so Undo takes off that one and no other. */
export const onInvoiceMark = (documentId: string): string => `on-invoice:${documentId}`;
