import { owedOf } from './receipt-invoice.js';
import type { FromQuoteView, IssuedDocumentCancellationRecord, IssuedDocumentRecord, LedgerStore, QuoteConversionView } from '../repositories/ports.js';
import { deliveryOf, sendCountOf, type Delivery } from './delivery.js';
import type { PaymentRequestFacts } from './payment-request.js';
import { quoteFacts, type QuoteFacts } from './quote.js';
import { stateOf, type DocumentState } from './settlement.js';
import { isNoMoneyDocType } from './types.js';

export interface DerivedState {
  document: IssuedDocumentRecord;
  request: PaymentRequestFacts | null;
  /** MUT-1975: a quote's facts (status, converted, remaining, conversions); null on every other type. */
  quote: QuoteFacts<QuoteConversionView> | null;
  /** MUT-1975: the quote a document was converted from, and its share; null otherwise. */
  fromQuote: FromQuoteView | null;
  /** MUT-2143: a delivery note's cancellation; null while it stands and on every other type. */
  cancellation: IssuedDocumentCancellationRecord | null;
  state: DocumentState;
  delivery: Delivery;
  /** MUT-1641: SEND copies that did not fail or bounce. */
  sendCount: number;
}

/** Every credit note of the client (or the profile), for MUT-664's settlement of a page of tax invoices. */
async function creditNotesOf(store: Pick<LedgerStore, 'issuing'>, organizationId: string, customerId: string | undefined): Promise<IssuedDocumentRecord[]> {
  const notes: IssuedDocumentRecord[] = [];
  let cursor: { createdAt: Date; id: string } | null = null;
  do {
    const page = await store.issuing.list(organizationId, { docType: 'CREDIT_NOTE', ...(customerId ? { customerId } : {}) }, { limit: 200, cursor });
    notes.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return notes;
}

/**
 * MUT-664 (D22), MUT-662, MUT-1605, MUT-1641: the state of a page of documents by the pure definition (`stateOf`,
 * `deliveryOf`). Batched for the whole page, never per row: the Owed rows (tax invoices and payment requests), the
 * credit notes, the payment requests' facts and the copies. Every document read goes through here, and the Postgres
 * view's parity test compares against it.
 */
export async function deriveStates(store: Pick<LedgerStore, 'issuing' | 'receivables'>, organizationId: string, docs: readonly IssuedDocumentRecord[], today: string, customerId?: string): Promise<DerivedState[]> {
  if (docs.length === 0) return [];
  // MUT-2168: a 305 that bills a request's share reads the request's Owed.
  const owedIds = docs.flatMap((d) => ((d.docType === 'TAX_INVOICE' || d.docType === 'PAYMENT_REQUEST') && owedOf(d) ? [owedOf(d)!] : []));
  const hasInvoices = docs.some((d) => d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT' || d.docType === 'RECEIPT');
  const customers = new Set(docs.map((d) => d.customerId));
  const noteScope = customerId ?? (customers.size === 1 ? ([...customers][0] ?? undefined) : undefined);
  const [owed, creditNotes, facts, copies, quotes, fromQuotes, cancellations] = await Promise.all([
    owedIds.length ? store.receivables.getByIds(organizationId, owedIds) : [],
    hasInvoices ? creditNotesOf(store, organizationId, noteScope) : [],
    store.issuing.paymentRequestFacts(organizationId, docs.filter((d) => d.docType === 'PAYMENT_REQUEST').map((d) => d.id)),
    store.issuing.copiesOf(organizationId, docs.map((d) => d.id)),
    store.issuing.quoteRows(organizationId, docs.filter((d) => d.docType === 'QUOTE').map((d) => d.id)),
    store.issuing.fromQuoteOf(organizationId, docs.filter((d) => !isNoMoneyDocType(d.docType) && d.docType !== 'CREDIT_NOTE').map((d) => d.id)),
    store.issuing.cancellationsOf(organizationId, docs.filter((d) => d.docType === 'DELIVERY_NOTE').map((d) => d.id)),
  ]);
  const owedById = new Map(owed.map((r) => [r.id, r]));
  return docs.map((d) => {
    const request = facts.get(d.id) ?? null;
    const own = copies.get(d.id) ?? [];
    const rows = quotes.get(d.id);
    return {
      document: d,
      request,
      fromQuote: fromQuotes.get(d.id) ?? null,
      cancellation: cancellations.get(d.id) ?? null,
      quote: rows ? quoteFacts({ grossMinor: d.grossMinor, validUntil: d.validUntil ?? d.documentDate }, rows.conversions, rows.cancellation, today) : null,
      state: stateOf(d, owedOf(d) ? (owedById.get(owedOf(d)!) ?? null) : null, creditNotes, request, today),
      delivery: deliveryOf(own),
      sendCount: sendCountOf(own),
    };
  });
}
