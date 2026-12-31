import type { IssuedDocType } from '../../issuing/types.js';
import { ALLOCATION_THRESHOLDS, aboveAllocationThreshold } from './allocation-number.js';

/**
 * MUT-2799, MUT-2800: what Israel asks of a document after it was issued. The one place for both open questions for the
 * accountant, so an answer changes them here and nowhere else:
 *   1. how a number obtained after issuing goes on an invoice that is already signed (`printLateNumber`);
 *   2. when a certified copy (העתק נאמן למקור) may be given, and what it says (`mayProduce`, `certifiedCopyWords`).
 */

/** What deciding "does this issued document need an allocation number" reads. Amounts in the legal currency (ILS). */
export interface IssuedAllocationFacts {
  docType: IssuedDocType;
  documentDate: string;
  /** The currency of `netMinor` and `vatMinor`: ILS (a foreign-currency document's frozen shekel figures). */
  currency: string;
  netMinor: bigint;
  vatMinor: bigint;
  /** Null when the document names no customer. */
  customer: { taxId: string | null; country: string | null; kind: 'PERSON' | 'BUSINESS' } | null;
}

/**
 * A 305/320 with VAT, at or over the threshold on its date, to a business in Israel (or anyone who gave a nine-digit
 * number). A credit note, a private sale and a client abroad need none. A business with no number recorded counts.
 */
function needsLateNumber(doc: IssuedAllocationFacts): boolean {
  if (doc.docType !== 'TAX_INVOICE' && doc.docType !== 'TAX_INVOICE_RECEIPT') return false;
  const customer = doc.customer;
  if (!customer || (customer.country !== null && customer.country !== 'IL')) return false;
  if (customer.kind !== 'BUSINESS' && !/^\d{9}$/.test(customer.taxId ?? '')) return false;
  return aboveAllocationThreshold({ currency: doc.currency, occurredOn: doc.documentDate, netMinor: doc.netMinor, vatMinor: doc.vatMinor });
}

export const IL_AFTER_ISSUE = {
  allocation: {
    documentTypes: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT'] as readonly IssuedDocType[],
    /** No document under this needs a number on any date: what a store may filter on before the dated rule. */
    minNetMinor: ALLOCATION_THRESHOLDS.reduce((min, step) => (step.minNetMinor < min ? step.minNetMinor : min), ALLOCATION_THRESHOLDS[0]!.minNetMinor),
    needs: needsLateNumber,
    /** Open (accountant): a late number is kept on the document's record only; the signed PDF never changes. */
    printLateNumber: false,
  },
  certifiedCopy: {
    /** Open (accountant): no official rule was found, so any document whose original went out may have one. */
    mayProduce: (() => true) as (docType: IssuedDocType) => boolean,
    /** The mark printed where "מקור" or "העתק" stands, by the document's language. */
    words: { he: 'העתק נאמן למקור', ar: 'نسخة طبق الأصل', en: 'Certified copy' } as const,
  },
};

export type AfterIssueRules = typeof IL_AFTER_ISSUE;
