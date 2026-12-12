import type { IssuedDocType } from '../issuing/types.js';
import type { JurisdictionPack, TaxIdentityIssuingField } from '../jurisdictions/pack.js';
import type { CustomerKind } from '../repositories/ports.js';
import type { TaxIdentityRecord } from './records.js';

/**
 * MUT-1853 (epic MUT-1401, ADR-541): tax details are required, both ways, while TAX_DETAILS_REQUIRED is on. Pure rules, no
 * store: the routes read what they need and ask here.
 *
 *   customer save   a BUSINESS customer at home (no `taxIdCountry`, or the issuer country's) has its number when it is
 *                   created, switched to Business, or its number or country is changed. Any other edit of an existing
 *                   business without a number saves as before (Basel, Q6: caught only when invoiced).
 *   issue           a document type in the pack's `issuing.customerTaxIdRequiredFor` to such a customer needs its number.
 *   profile         a business profile's tax identity holds the pack's `taxIdentity.requiredForIssuing`.
 *
 * A business abroad (another `taxIdCountry`) is never asked: its number is optional and free-form (Basel, Q5).
 */

export type TaxIdentityField = TaxIdentityIssuingField;

/** The customer facts the rules read. */
export interface CustomerTaxFacts {
  kind: CustomerKind;
  taxId: string | null;
  taxIdCountry: string | null;
}

/** Whether a customer's number is the home country's (null country = the issuer's own, Israel today). */
export function domesticCustomer(customer: Pick<CustomerTaxFacts, 'taxIdCountry'>, homeCountry: string): boolean {
  return customer.taxIdCountry === null || customer.taxIdCountry === homeCountry;
}

/** A BUSINESS customer at home with no number: what the save and issue rules refuse. */
function businessWithoutNumber(customer: CustomerTaxFacts, homeCountry: string): boolean {
  return customer.kind === 'BUSINESS' && domesticCustomer(customer, homeCountry) && !customer.taxId?.trim();
}

/**
 * The save rule: `result` is the customer as it would be saved; `touched` whether this write creates it or changes its
 * kind, number or country. True = refuse with 422 TAX_ID_REQUIRED.
 */
export function customerTaxIdGap(result: CustomerTaxFacts, touched: boolean, homeCountry: string): boolean {
  return touched && businessWithoutNumber(result, homeCountry);
}

/** The issue rule: true = refuse this document type to this customer with 409 CUSTOMER_TAX_ID_REQUIRED. */
export function customerTaxIdRequiredToIssue(customer: CustomerTaxFacts | null, docType: IssuedDocType, pack: Pick<JurisdictionPack, 'country' | 'issuing'>): boolean {
  return customer !== null && pack.issuing.customerTaxIdRequiredFor.includes(docType) && businessWithoutNumber(customer, pack.country);
}

/** The identity facts the profile rule reads: no number itself, only whether each is there. */
export type TaxIdentityIssuingFacts = Pick<TaxIdentityRecord, 'businessType' | 'legalName' | 'companyNumber' | 'vatFileNumber'> & { hasIdNumber: boolean };

/** The facts of a stored identity (null: no row yet). */
export function issuingFactsOf(record: (Pick<TaxIdentityRecord, 'businessType' | 'legalName' | 'companyNumber' | 'vatFileNumber'> & Partial<Pick<TaxIdentityRecord, 'idNumberSealed'>>) | null): TaxIdentityIssuingFacts | null {
  if (!record) return null;
  return { businessType: record.businessType, legalName: record.legalName, companyNumber: record.companyNumber, vatFileNumber: record.vatFileNumber, hasIdNumber: !!record.idNumberSealed };
}

/**
 * What a business profile's tax identity still lacks to issue, in the form's order. Without a business type only the type
 * (and the legal name) are named: which number it needs follows from the type. `idNumber` is met by the sealed ID or the
 * VAT file number (a dealer's VAT file is its registration).
 */
export function taxIdentityGaps(facts: TaxIdentityIssuingFacts | null, rule: JurisdictionPack['taxIdentity']['requiredForIssuing']): TaxIdentityField[] {
  const filled = (v: string | null | undefined) => !!v?.trim();
  const gaps: TaxIdentityField[] = [];
  for (const field of rule.fields) if (!filled(facts?.[field])) gaps.push(field);
  const type = facts?.businessType ?? null;
  if (type === null) return gaps;
  const number = rule.numberByType[type];
  const has = number === 'companyNumber' ? filled(facts?.companyNumber) : !!facts?.hasIdNumber || filled(facts?.vatFileNumber);
  if (!has) gaps.push(number);
  return gaps;
}

/** A foreign customer's number (MUT-1853 Q5): trimmed, upper-cased, 1–32 of A–Z, 0–9, space, dot and dash; else null. */
export function foreignTaxId(raw: string): string | null {
  const value = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  return /^[A-Z0-9 .-]{1,32}$/.test(value) ? value : null;
}

/** An ISO 3166-1 alpha-2 country code, upper-cased; else null. */
export function countryCode(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(value) ? value : null;
}
