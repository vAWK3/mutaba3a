import type { ComposedDocument } from './compose.js';
import type { IssuedDocType } from './types.js';
import { isForeignCustomer } from './export.js';

/** MUT-1966 (ADR-555): why no allocation number will be requested for a document whose type and amount would need one. */
export type AllocationSkipped = { reason: 'CUSTOMER_NO_NUMBER' | 'NO_CUSTOMER' };

/**
 * MUT-1966 (MUT-1951, ADR-555): a 305/320 at or over the threshold whose customer has no number at all (or that has
 * no customer) gets no allocation request. The preview says so, so the issue drawer can show one line before Issue.
 * A customer with any number is left to `needsAllocation` (a person with a 9-digit ID is asked for, as intended), and
 * a customer abroad never claims VAT back here. Null when the jurisdiction has no clearance.
 */
export function allocationSkippedOf(
  clearance: { allocationAmountsQualify: (doc: { docType: IssuedDocType; currency: string; documentDate: string; composed: ComposedDocument }) => boolean } | undefined,
  doc: { docType: IssuedDocType; currency: string; documentDate: string; composed: ComposedDocument },
  customer: { taxId: string | null; country: string | null } | null,
  homeCountry: string,
): AllocationSkipped | null {
  if (!clearance) return null;
  if (customer && (isForeignCustomer(customer, homeCountry) || (customer.taxId ?? '').trim() !== '')) return null;
  if (!clearance.allocationAmountsQualify(doc)) return null;
  return { reason: customer ? 'CUSTOMER_NO_NUMBER' : 'NO_CUSTOMER' };
}
