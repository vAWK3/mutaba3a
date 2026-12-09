import type { DealerType } from '../issuing/types.js';

/**
 * MUT-1406 (ADR-474 d1, d2): what a business profile is registered as, and how its income is taxed. The tax identity owns
 * the business type; issuing and VAT periods keep their four dealer types, and a partnership is read as a licensed dealer
 * there (`dealerTypeOf`, the Israeli pack's `dealer.vatTypeOf`), so nothing in issuing learns a fifth type.
 *
 *   LICENSED = עוסק מורשה, EXEMPT = עוסק פטור, COMPANY = חברה, PARTNERSHIP = שותפות, NONPROFIT = עמותה.
 *   Income-tax track: REGULAR, SMALL_BUSINESS (בעל עסק זעיר), COMPANY (implied by a company; never chosen otherwise).
 */
export const BUSINESS_TYPES = ['LICENSED', 'EXEMPT', 'COMPANY', 'PARTNERSHIP', 'NONPROFIT'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const INCOME_TAX_TRACKS = ['REGULAR', 'SMALL_BUSINESS', 'COMPANY'] as const;
export type IncomeTaxTrack = (typeof INCOME_TAX_TRACKS)[number];

/**
 * MUT-1416 (epic MUT-1401): the line of business, a separate answer from the business type. It changes no document set and
 * no Income step; the accountant reads it, and the bookkeeping appendix and the ledger's chart template will. Services by default.
 */
export const PROFILE_ACTIVITIES = ['SERVICES', 'LIBERAL_PROFESSION'] as const;
export type ProfileActivity = (typeof PROFILE_ACTIVITIES)[number];
export const DEFAULT_ACTIVITY: ProfileActivity = 'SERVICES';

/** The dealer type issuing and VAT periods read for a business type: a partnership files and issues as a licensed dealer. */
export function dealerTypeOf(businessType: BusinessType): DealerType {
  return businessType === 'PARTNERSHIP' ? 'LICENSED' : businessType;
}

/** The fields whose last change is recorded in `fieldChanges` (who and when). The trade name is not one of them. */
export const REGISTRATION_FIELDS = ['businessType', 'incomeTaxTrack', 'activity', 'legalName', 'companyNumber', 'idNumber', 'withholdingFileNumber', 'vatFileNumber'] as const;
export type RegistrationField = (typeof REGISTRATION_FIELDS)[number];

export type FieldChangeBy = 'OWNER' | 'ACCOUNTANT';
export interface FieldChange {
  /** ISO 8601. */
  at: string;
  by: FieldChangeBy;
}
export type FieldChanges = Partial<Record<RegistrationField, FieldChange>>;

/** Which identifiers a business type carries: a company number for a company, nonprofit or partnership; an ID number for a person (licensed or exempt dealer) or a partner. */
export const TAKES_COMPANY_NUMBER: ReadonlySet<BusinessType> = new Set(['COMPANY', 'NONPROFIT', 'PARTNERSHIP']);
export const TAKES_ID_NUMBER: ReadonlySet<BusinessType> = new Set(['LICENSED', 'EXEMPT', 'PARTNERSHIP']);
