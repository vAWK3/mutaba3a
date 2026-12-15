import type { IsoDate } from '../dates.js';
import type { ReceivableRecord } from '../repositories/ports.js';
import type { VatRow } from './vat-summary.js';

/**
 * MUT-2076 (Basel, 2026-12-15): output VAT counts only from the tax invoice (a 305, or a 320 when it is the tax invoice
 * and receipt in one), or from the receipt (a 400) when the payment comes first. A transaction invoice (a 300) has no
 * tax event and never counts. One rule, read by the VAT summary, its rows and the desk's books band through
 * `vat-load.ts`. Pure.
 *
 * An Owed with no issued document at all (a profile that does not issue here, or invoices elsewhere) keeps the old rule:
 * its VAT counts on its posting date. Only an Owed a document stands behind follows the documents.
 */

export interface OutputDocument {
  /** TAX_INVOICE, TAX_INVOICE_RECEIPT, RECEIPT or PAYMENT_REQUEST; a cancelled request is left out by the caller. */
  docType: string;
  documentDate: IsoDate;
  /** The payments a receipt proves (its payment and later payment lines). */
  paymentIds: readonly string[];
  /**
   * The document bills this whole Owed: a 305 on it, or a 320 that posted it. A 320 that only paid a transaction invoice's
   * Owed (it applies to the request) is a payment document: it covers what it was paid, like a receipt.
   */
  billsOwed: boolean;
}

export interface OutputFacts {
  /** The live documents behind the Owed (`amountBackingOfReceivable`'s own selection). */
  documents: readonly OutputDocument[];
  /** What each live payment put on this Owed. */
  paidByPayment: ReadonlyMap<string, bigint>;
}

export type OutputOwed = Pick<ReceivableRecord, 'id' | 'currency' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'title' | 'customerId' | 'projectId' | 'postingDate'>;

/** The Owed's VAT as dated tax events; null when no document stands behind it (`facts` absent: the posting-date rule applies). A transaction invoice alone gives none. */
export function outputVatRowsOf(r: OutputOwed, facts: OutputFacts | undefined): VatRow[] | null {
  if (!facts) return null;
  const docs = facts.documents;
  const vat = r.vatMinor ?? 0n;
  const isTaxDoc = (d: OutputDocument) => d.billsOwed && (d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT');
  const taxDates = docs.filter(isTaxDoc).map((d) => d.documentDate).sort();
  const taxDate = taxDates[0] ?? null;
  const share = (covered: bigint) => (r.grossMinor > 0n ? (vat * covered) / r.grossMinor : 0n);
  const row = (date: IsoDate, grossMinor: bigint, vatMinor: bigint): VatRow => ({
    kind: 'receivable', id: r.id, side: 'output', date, currency: r.currency, netMinor: grossMinor - vatMinor, vatMinor, grossMinor, title: r.title ?? null, vendor: null, customerId: r.customerId, projectId: r.projectId, taxInvoice: false,
  });
  const rows: VatRow[] = [];
  let covered = 0n;
  // A receipt (or a 320 that only paid) before any tax invoice is the tax event for what it covers; one on or after the tax invoice's day adds nothing.
  const receipts = docs.filter((d) => !isTaxDoc(d) && (d.docType === 'RECEIPT' || d.docType === 'TAX_INVOICE_RECEIPT') && (taxDate === null || d.documentDate < taxDate)).sort((a, b) => (a.documentDate < b.documentDate ? -1 : a.documentDate > b.documentDate ? 1 : 0));
  for (const d of receipts) {
    const paid = [...new Set(d.paymentIds)].reduce((n, id) => n + (facts.paidByPayment.get(id) ?? 0n), 0n);
    const next = covered + paid > r.grossMinor ? r.grossMinor : covered + paid;
    if (next > covered) rows.push(row(d.documentDate, next - covered, share(next) - share(covered)));
    covered = next;
  }
  if (taxDate !== null) rows.push(row(taxDate, r.grossMinor - covered, vat - share(covered)));
  return rows;
}
