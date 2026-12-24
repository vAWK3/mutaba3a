import type { IsoDate } from '../dates.js';
import { docTypeTitle, DOCUMENT_LANGUAGES, type DocumentLanguage } from '../issuing/labels.js';
import type { IssuedDocumentRecord, ReceivableRecord } from '../repositories/ports.js';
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
  /**
   * MUT-2194 (ADR-642 point 7): a 305 that billed this Owed's share (a transaction invoice's open amount) and that a credit
   * note took back whole. What it counted stays on its date and comes off on the credit note's; the Owed's later tax
   * documents then count as if it had never been issued.
   */
  credited?: { invoiceId: string; noteId: string; date: IsoDate };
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
  const docs = facts.documents.filter((d) => !d.credited);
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
  const paidBefore = (date: IsoDate | null) => docs.filter((d) => !isTaxDoc(d) && (d.docType === 'RECEIPT' || d.docType === 'TAX_INVOICE_RECEIPT') && (date === null || d.documentDate < date)).sort((a, b) => (a.documentDate < b.documentDate ? -1 : a.documentDate > b.documentDate ? 1 : 0));
  const upTo = (minor: bigint) => (minor > r.grossMinor ? r.grossMinor : minor);
  const paidOf = (d: OutputDocument) => [...new Set(d.paymentIds)].reduce((n, id) => n + (facts.paidByPayment.get(id) ?? 0n), 0n);
  for (const d of paidBefore(taxDate)) {
    const next = upTo(covered + paidOf(d));
    if (next > covered) rows.push(row(d.documentDate, next - covered, share(next) - share(covered)));
    covered = next;
  }
  if (taxDate !== null) rows.push(row(taxDate, r.grossMinor - covered, vat - share(covered)));
  for (const { credited, documentDate } of facts.documents) {
    if (!credited) continue;
    const before = paidBefore(documentDate).reduce((n, d) => upTo(n + paidOf(d)), 0n);
    const counted = row(documentDate, r.grossMinor - before, vat - share(before));
    rows.push({ ...counted, kind: 'document', id: credited.invoiceId });
    rows.push({ ...counted, kind: 'document', id: credited.noteId, date: credited.date, netMinor: -counted.netMinor!, vatMinor: -counted.vatMinor!, grossMinor: -counted.grossMinor });
  }
  return rows;
}

export type UnbackedDocument = Pick<IssuedDocumentRecord, 'id' | 'docType' | 'number' | 'documentDate' | 'currency' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'language' | 'jurisdictionPackVersion' | 'customerId' | 'projectId' | 'receivableId' | 'shareReceivableId' | 'paymentId' | 'paymentLines'>;

/** The Received a document was issued with (its payment and its payment lines'). */
export function paymentIdsOf(d: Pick<IssuedDocumentRecord, 'paymentId' | 'paymentLines'>): string[] {
  return [...new Set([...(d.paymentId ? [d.paymentId] : []), ...d.paymentLines.flatMap((l) => (l.paymentId ? [l.paymentId] : []))])];
}

/**
 * MUT-1278: a tax invoice or tax invoice/receipt that no Owed stands behind: no Owed of its own or shared, and none of
 * its Received pays an Owed (`allocatedPayments`: the payments with a live allocation). Money received with no client
 * takes such a 320 (MUT-660 N1: linked, nothing posted), and MUT-2167 (ADR-644) a 305 issued for a receipt's amount (linked
 * to the receipt's Received, nothing posted; the receipt itself carries no VAT), counted on the 305's date: the VAT period
 * the accountant is still to confirm. Every other 305/320 is counted through its Owed
 * (`outputVatRowsOf`), so this never counts one twice.
 */
export function hasNoOwed(d: UnbackedDocument, allocatedPayments: ReadonlySet<string>): boolean {
  if (d.docType !== 'TAX_INVOICE' && d.docType !== 'TAX_INVOICE_RECEIPT') return false;
  if (d.receivableId !== null || d.shareReceivableId !== null) return false;
  return !paymentIdsOf(d).some((id) => allocatedPayments.has(id));
}

/** MUT-1278: such a document's output VAT: the document's own net, VAT and gross, on its date. Its title is how it was printed ("Tax invoice/receipt 12"). */
export function outputVatRowOfDocument(d: UnbackedDocument): VatRow {
  const language: DocumentLanguage = (DOCUMENT_LANGUAGES as readonly string[]).includes(d.language) ? (d.language as DocumentLanguage) : 'ar';
  return {
    kind: 'document', id: d.id, side: 'output', date: d.documentDate, currency: d.currency, netMinor: d.netMinor, vatMinor: d.vatMinor, grossMinor: d.grossMinor, title: `${docTypeTitle(language, d.docType, d.jurisdictionPackVersion)} ${d.number}`, vendor: null, customerId: d.customerId, projectId: d.projectId, taxInvoice: false,
  };
}

/** MUT-2194: a credit note that posted nothing to the ledger (its 305 documents a receipt): it takes its own VAT off, on its date. */
export function outputVatRowOfCreditNote(d: UnbackedDocument): VatRow {
  const row = outputVatRowOfDocument(d);
  return { ...row, netMinor: -d.netMinor, vatMinor: -d.vatMinor, grossMinor: -d.grossMinor };
}
