import { documentNumberLabel } from './labels.js';
import type { IssuedDocType } from './types.js';
import { formatRate } from './pdf/model.js';
import type { IssuedDocumentRecord } from '../repositories/ports.js';

/**
 * MUT-2017 (epic MUT-2005, ADR-673): the iQR of an issued document: a QR holding its own data as compact JSON, so the buyer's
 * expense app (iCount's published convention, help.icount.co.il/expenses/iqr, plus our `alloc`) fills an expense with one scan.
 * Not a Tax Authority standard. Every value is a printed one: the issuer and client as printed, the number as labelled, the
 * dates as dated, the amounts as shown; nothing is added. Money from minor units as decimal strings, in the document's own
 * currency (ADR-004). Keys keep this order; an empty one is left out. `url` (an active share link) is left out until the
 * share links name their document.
 */
export interface IqrFacts {
  /** The software registration certificate number (MUT-567); left out while it is the placeholder or absent. */
  appRegId?: string | null | undefined;
}

export interface IqrPayload {
  provider: 'MTB3A';
  app_reg_id?: string;
  vat_id?: string;
  name?: string;
  email?: string;
  to_vat_id?: string;
  doctype?: string;
  docnum: string;
  date: string;
  paydate?: string;
  cur: string;
  rate?: string;
  sum: string;
  vat?: string;
  wht?: string;
  url?: string;
  alloc?: string;
}

/** The Tax Authority's document type codes; a quote has none (iCount's value is unpublished), so it prints no `doctype`. */
const DOCTYPE_CODE: Readonly<Record<IssuedDocType, string | null>> = {
  TAX_INVOICE: '305',
  TAX_INVOICE_RECEIPT: '320',
  CREDIT_NOTE: '330',
  RECEIPT: '400',
  PAYMENT_REQUEST: '300',
  DELIVERY_NOTE: '200',
  QUOTE: null,
};

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** The placeholder a deployment without a certificate runs with (config.ts UNREGISTERED_SOFTWARE_NUMBER). */
const UNREGISTERED_SOFTWARE_NUMBER = '00000000';

/** A registration number that is a real certificate, not the placeholder. */
export function isRealRegistrationNumber(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^\d{8}$/.test(value) && value !== UNREGISTERED_SOFTWARE_NUMBER;
}

function decimal(minor: bigint, exponent: number): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const unit = 10n ** BigInt(exponent);
  return `${negative ? '-' : ''}${abs / unit}.${(abs % unit).toString().padStart(exponent, '0')}`;
}

const EXPONENTS: Readonly<Record<string, number>> = { JOD: 3, BHD: 3, OMR: 3 };

export function iqrPayload(doc: IssuedDocumentRecord, facts: IqrFacts = {}): IqrPayload {
  const exponent = EXPONENTS[doc.currency] ?? 2;
  const issuer = doc.issuer;
  const customer = doc.customer;
  const printedDue = doc.dueDate && (doc.docType === 'TAX_INVOICE' || doc.docType === 'PAYMENT_REQUEST') ? doc.dueDate : undefined;
  const foreign = doc.baseCurrency != null && doc.currency !== doc.baseCurrency && !!doc.fxRate;
  const code = DOCTYPE_CODE[doc.docType];
  // A receipt's sum is its total (what was received); every other document's, before VAT.
  const sum = doc.docType === 'RECEIPT' ? doc.grossMinor : doc.netMinor;
  const payload: IqrPayload = {
    provider: 'MTB3A',
    ...(isRealRegistrationNumber(facts.appRegId) ? { app_reg_id: facts.appRegId } : {}),
    ...(str(issuer['vatId']) ? { vat_id: str(issuer['vatId'])! } : {}),
    ...(str(issuer['legalName']) ? { name: str(issuer['legalName'])! } : {}),
    ...(str(issuer['email']) ? { email: str(issuer['email'])! } : {}),
    ...(str(customer['taxId']) ? { to_vat_id: str(customer['taxId'])! } : {}),
    ...(code ? { doctype: code } : {}),
    docnum: documentNumberLabel(doc.docType, doc.number),
    date: doc.documentDate,
    ...(printedDue ? { paydate: printedDue } : {}),
    cur: doc.currency,
    rate: foreign ? formatRate(doc.fxRate!) : '1',
    sum: decimal(sum, exponent),
    ...(doc.vatRateBasisPoints > 0 ? { vat: decimal(doc.vatMinor, exponent) } : {}),
    ...(doc.allocationNumber ? { alloc: doc.allocationNumber } : {}),
  };
  return payload;
}

/** Compact JSON in the payload's key order (the object's insertion order). */
export function iqrJson(payload: IqrPayload): string {
  return JSON.stringify(payload);
}

/** The iQR text a document prints, or null when it was issued without one. */
export function iqrTextOf(doc: IssuedDocumentRecord, facts: IqrFacts = {}): string | null {
  return doc.hasIqr ? iqrJson(iqrPayload(doc, facts)) : null;
}
