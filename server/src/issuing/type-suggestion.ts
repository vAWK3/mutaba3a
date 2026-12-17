import type { DocumentsPreference } from './documents-due.js';
import type { IssuedDocType } from './types.js';

/**
 * MUT-2151 (epic MUT-2132, ADR-637): the type the issue form opens on, one answer for the portal and the phone. In order:
 * the client's documents preference, the last opening document issued to that client, the last one this business issued,
 * the profile's default documents preference, the pack's default for its dealer type. Pure: the store hands it the rows (newest first).
 */
export type TypeSource = 'PREFERENCE' | 'LAST_TO_CLIENT' | 'LAST_BY_BUSINESS' | 'PROFILE_PREFERENCE' | 'DEFAULT';

/** What the issuer's dealer type allows, from the jurisdiction pack (`pack.dealer.types`). */
export interface TypeRule {
  issues: readonly IssuedDocType[];
  exemptFromVat: boolean;
  defaultType: IssuedDocType;
}

/**
 * The document a preference starts with: tax invoice first, payment request first, a tax invoice/receipt on payment.
 * A dealer that is exempt from VAT issues no tax document, so it starts with a payment request and, on payment, a
 * receipt. Null for NO_DOCUMENT, for no preference, and when the dealer may not issue that type.
 */
export function preferenceType(preference: DocumentsPreference | null, rule: Pick<TypeRule, 'issues' | 'exemptFromVat'>): IssuedDocType | null {
  const type: IssuedDocType | null =
    preference === 'TAX_INVOICE_FIRST' ? (rule.exemptFromVat ? 'PAYMENT_REQUEST' : 'TAX_INVOICE')
    : preference === 'PAYMENT_REQUEST_FIRST' ? 'PAYMENT_REQUEST'
    : preference === 'ON_PAYMENT' ? (rule.exemptFromVat ? 'RECEIPT' : 'TAX_INVOICE_RECEIPT')
    : null;
  return type !== null && rule.issues.includes(type) ? type : null;
}

/**
 * The newest row whose type the dealer may issue (a credit note never opens a document; a quote only while quotes are on).
 * MUT-2143 (ADR-639, pick C): a delivery note only while it is on for the business, and only from the client's own rows
 * (it is preselected per client; the business's last note says nothing about a new client).
 */
function lastOpening(rows: readonly { docType: IssuedDocType }[] | null, rule: TypeRule, quotesOn: boolean, deliveryNotesOn: boolean): IssuedDocType | null {
  const allowed = (type: IssuedDocType) => type !== 'CREDIT_NOTE' && (quotesOn || type !== 'QUOTE') && (deliveryNotesOn || type !== 'DELIVERY_NOTE') && rule.issues.includes(type);
  return rows?.find((r) => allowed(r.docType))?.docType ?? null;
}

export function suggestType(input: {
  /** The client's own preference; null = none (then the profile's default preference comes after the history). */
  preference: DocumentsPreference | null;
  /** Opening documents issued to the client, newest first; null when no client was asked about. */
  customerRows: readonly { docType: IssuedDocType }[] | null;
  /** Opening documents the business issued, newest first. */
  businessRows: readonly { docType: IssuedDocType }[];
  /** The profile's default documents preference (issuer details); null = none. */
  profilePreference?: DocumentsPreference | null;
  rule: TypeRule;
  quotesOn: boolean;
  /** MUT-2143: DELIVERY_NOTES is on and the business has the type on (switch or learned). */
  deliveryNotesOn?: boolean;
}): { docType: IssuedDocType; source: TypeSource } {
  const preferred = preferenceType(input.preference, input.rule);
  if (preferred) return { docType: preferred, source: 'PREFERENCE' };
  const toClient = lastOpening(input.customerRows, input.rule, input.quotesOn, input.deliveryNotesOn === true);
  if (toClient) return { docType: toClient, source: 'LAST_TO_CLIENT' };
  const byBusiness = lastOpening(input.businessRows, input.rule, input.quotesOn, false);
  if (byBusiness) return { docType: byBusiness, source: 'LAST_BY_BUSINESS' };
  const profile = preferenceType(input.profilePreference ?? null, input.rule);
  if (profile) return { docType: profile, source: 'PROFILE_PREFERENCE' };
  return { docType: input.rule.defaultType, source: 'DEFAULT' };
}
