import type { JurisdictionPack } from '../../jurisdictions/index.js';
import type { SuggestedField } from '../../repositories/ports.js';

/**
 * MUT-507: what kind of document an invoice issued elsewhere is, from its title. `UNKNOWN` is the stored value when the
 * reader read no title (`IssuedInvoiceReading.docType` is then null).
 */
export const ISSUED_DOC_TYPES = ['TAX_INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'DAILY_SUMMARY', 'UNKNOWN'] as const;
export type IssuedDocType = (typeof ISSUED_DOC_TYPES)[number];

/** One side of the document: its name and its registration number (nine digits), each null when not read surely. */
export interface PartyReading {
  name: SuggestedField<string> | null;
  registrationNo: SuggestedField<string> | null;
}

/**
 * MUT-507: what the reader read on one invoice issued elsewhere. Each field is `{value, source, confidence}` or null
 * (not read, or under the reader's confidence threshold): never a guess. Money is minor units of `currency` as a
 * decimal string, and `netMinor + vatMinor = grossMinor` whenever all three are filled. Pure data: no I/O made it.
 */
export interface IssuedInvoiceReading {
  readerVersion: string;
  number: SuggestedField<string> | null;
  /** YYYY-MM-DD. */
  documentDate: SuggestedField<string> | null;
  /** YYYY-MM-DD, never before `documentDate`. */
  dueDate: SuggestedField<string> | null;
  /** ISO 4217, one the API takes. */
  currency: SuggestedField<string> | null;
  netMinor: SuggestedField<string> | null;
  vatMinor: SuggestedField<string> | null;
  grossMinor: SuggestedField<string> | null;
  vatRateBasisPoints: SuggestedField<number> | null;
  /** Never `UNKNOWN`: a page with no title the reader knows has null here. */
  docType: SuggestedField<IssuedDocType> | null;
  billedTo: PartyReading;
  issuer: PartyReading;
  /** The issuer is not this profile and the bill-to block names this profile: a supplier's bill, never income. */
  billToYou: boolean;
  /** The VAT rate is neither 0 nor the jurisdiction's standard rate (on the document date): the person confirms it. */
  rateUnusual: boolean;
  /** MUT-2210: the document is marked as a draft: not income yet, skipped by default. */
  draft: boolean;
  /** MUT-2210: the document is marked «copy true to original»: a repeat of one already issued. */
  copy: boolean;
}

/** What the reader knows of the profile it reads for: its registration numbers (tax id, issuer details) and names. */
export interface OwnIdentity {
  registrationNumbers: readonly string[];
  names: readonly string[];
}

export interface ReadIssuedInvoiceOptions {
  readerVersion: string;
  own: OwnIdentity;
  /** The profile's jurisdiction (its issuer's country), for the standard VAT rate the unusual-rate flag compares with. */
  pack: Pick<JurisdictionPack, 'vat' | 'datedTables'>;
}
