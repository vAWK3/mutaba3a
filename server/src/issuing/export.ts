import { validationError } from '../agreements/compose.js';
import type { CustomerRecord } from '../repositories/ports.js';

/**
 * MUT-1866 (ADR-544, plan T6/T7): a client's country, and export at 0% VAT. A client with a country other than the
 * issuer's is abroad: their tax number is free text (scheme FOREIGN) and a document to them is zero-rated export by
 * default (Israel: VAT Law section 30(a)(5)), every line at 0%, in any currency. Behind `issuing_foreign_currency`.
 */
export const DOCUMENT_VAT_TREATMENTS = ['STANDARD', 'ZERO_RATED_EXPORT'] as const;
export type DocumentVatTreatment = (typeof DOCUMENT_VAT_TREATMENTS)[number];

/** The country every client without one is in: the issuer's (Israel's pack, the only one). */
export const HOME_COUNTRY = 'IL';

type ClientFacts = Pick<CustomerRecord, 'country' | 'vatTreatment'>;

/** A client abroad: a country set, other than the issuer's. Their tax number is free text (scheme FOREIGN). */
export function isForeignCustomer(customer: Pick<CustomerRecord, 'country'>, issuerCountry: string = HOME_COUNTRY): boolean {
  return customer.country != null && customer.country !== issuerCountry;
}

/**
 * Whether a document to this client may be zero-rated as export: the client is abroad, or (a client from before
 * countries) has no country and was marked ZERO_RATED. A client in the issuer's country by its own country never is.
 */
export function exportClient(customer: ClientFacts, issuerCountry: string = HOME_COUNTRY): boolean {
  return isForeignCustomer(customer, issuerCountry) || (customer.country == null && customer.vatTreatment === 'ZERO_RATED');
}

/**
 * The VAT treatment a document is issued under (T6). Gate off: null (stored as before), and ZERO_RATED_EXPORT is 422
 * FEATURE_OFF. A credit note keeps its original's. Otherwise the request's, checked; absent, the default: export for a
 * client abroad on a VAT-bearing document of a dealer who charges VAT, else standard.
 */
export function resolveVatTreatment(input: {
  requested: DocumentVatTreatment | undefined;
  foreignOn: boolean;
  /** The document type carries VAT and the dealer charges it (not an exempt dealer, not a receipt). */
  vatApplies: boolean;
  customer: ClientFacts | null;
  issuerCountry: string;
  /** A credit note's original. */
  original: { vatTreatment?: string | null } | null;
}): DocumentVatTreatment | null {
  if (!input.foreignOn) {
    if (input.requested === 'ZERO_RATED_EXPORT') throw validationError('FEATURE_OFF', 'Export at 0% VAT is not available yet', { field: 'vatTreatment' });
    return null;
  }
  if (input.original) {
    const kept: DocumentVatTreatment = input.original.vatTreatment === 'ZERO_RATED_EXPORT' ? 'ZERO_RATED_EXPORT' : 'STANDARD';
    if (input.requested && input.requested !== kept) throw validationError('VAT_TREATMENT_FIXED_BY_ORIGINAL', 'A credit note keeps its original document\'s VAT treatment', { field: 'vatTreatment' });
    return kept;
  }
  const abroad = input.customer !== null && exportClient(input.customer, input.issuerCountry);
  if (input.requested === 'ZERO_RATED_EXPORT') {
    if (!input.vatApplies) throw validationError('VAT_TREATMENT_NOT_APPLICABLE', 'This document carries no VAT to zero-rate', { field: 'vatTreatment' });
    if (!abroad) throw validationError('ZERO_RATED_NEEDS_FOREIGN_CUSTOMER', 'Export at 0% VAT is for a client abroad: set the client\'s country', { field: 'vatTreatment' });
    return 'ZERO_RATED_EXPORT';
  }
  if (input.requested === 'STANDARD') return 'STANDARD';
  return input.vatApplies && abroad ? 'ZERO_RATED_EXPORT' : 'STANDARD';
}
