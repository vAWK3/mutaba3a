import { ApiError } from '../errors.js';
import type { LedgerStore, ReceivableRecord } from '../repositories/ports.js';

/**
 * MUT-709: refuses (409 HAS_DOCUMENT) to reverse, correct or undo a payment an issued receipt or invoice-receipt stands
 * on. An issued document is final at the Tax Authority, so the money behind it stays; the way out is a credit note.
 */
export async function assertNoMoneyDocument(store: LedgerStore, organizationId: string, paymentId: string): Promise<void> {
  const document = await store.issuing.moneyDocumentOn(organizationId, paymentId);
  if (!document) return;
  throw new ApiError('CONFLICT', 'A document was issued for this payment; issue a credit note first', { reason: 'HAS_DOCUMENT', documentId: document.id, docType: document.docType, number: document.number });
}

/** MUT-2763: a payment on an entry an issued invoice took is never recorded again: the invoice keeps the payment it has. */
export function assertNoInvoicedEntry(entries: readonly Pick<ReceivableRecord, 'id' | 'origin'>[]): void {
  const invoiced = entries.find((r) => r.origin === 'ISSUED_DOCUMENT');
  if (invoiced) throw new ApiError('CONFLICT', 'An invoice was issued for what this payment paid; issue a credit note first', { reason: 'HAS_DOCUMENT', receivableId: invoiced.id });
}

/** The same, for whatever the payment pays now: also what a write lost to an invoice issued at the same moment answers. */
export async function assertPaysNoInvoicedEntry(store: LedgerStore, organizationId: string, paymentId: string): Promise<void> {
  assertNoInvoicedEntry(await entriesPaidBy(store, organizationId, paymentId));
}

export async function entriesPaidBy(store: Pick<LedgerStore, 'payments' | 'receivables'>, organizationId: string, paymentId: string): Promise<ReceivableRecord[]> {
  const paid = await store.payments.listAllocations(organizationId, paymentId);
  return store.receivables.getByIds(organizationId, [...new Set(paid.map((a) => a.receivableId))]);
}

/**
 * MUT-712: refuses (409 HAS_DOCUMENT) to re-date or credit an Owed an issued invoice stands on. As for a payment, the
 * way out is a credit note, which an owner or a bookkeeper issues.
 */
export async function assertNoInvoiceDocument(store: LedgerStore, organizationId: string, receivableId: string): Promise<void> {
  const document = await store.issuing.invoiceDocumentOn(organizationId, receivableId);
  if (!document) return;
  throw new ApiError('CONFLICT', 'A document was issued for this entry; issue a credit note first', { reason: 'HAS_DOCUMENT', documentId: document.id, docType: document.docType, number: document.number });
}
