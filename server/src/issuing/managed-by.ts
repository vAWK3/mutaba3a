import { ApiError } from '../errors.js';
import { isMalafatFirm } from '../personal-profile.js';
import type { IssuerDetailsRecord, Organization } from '../repositories/ports.js';

/**
 * MUT-726 (epic MUT-713, ADR-513 d5): a Malafat firm's invoicing setup is managed in Malafat. MTB3A stores it; the
 * portal and the phone show it read-only; Malafat's Partner edits only what Malafat's brand pack lacks (the
 * invoicing items), with the delegated token. Branding comes only from the brand pack (MUT-1740).
 *
 * `managedInMalafat` on a profile (GET /v1/me, MUT-596) says Malafat names its members; `managedBy` on the issuing
 * reads says who edits the invoicing setup. Both are true of a Malafat firm, but only `managedBy` waits for the switch.
 */
export type ManagedBy = 'MALAFAT';

export function managedByOf(organization: Pick<Organization, 'memberSyncAt'>, malafatFirmIssuing: boolean): ManagedBy | null {
  return malafatFirmIssuing && isMalafatFirm(organization) ? 'MALAFAT' : null;
}

/** 409 CONFLICT `details.reason: MANAGED_IN_MALAFAT`: this change is made in Malafat. */
export function managedInMalafat(): ApiError {
  return new ApiError('CONFLICT', 'This is set in Malafat', { reason: 'MANAGED_IN_MALAFAT' });
}

/** 422 `details.reason: FROM_BRAND_PACK` naming the field: Malafat's brand pack sets it (MUT-1740). */
export function fromBrandPack(field: string): ApiError {
  return new ApiError('VALIDATION_FAILED', 'This comes from the firm’s branding in Malafat', { field, reason: 'FROM_BRAND_PACK' });
}

/** The business details that come from Malafat's brand pack (MUT-1740); the rest are its invoicing items. */
export const BRAND_DETAIL_FIELDS = ['address', 'city', 'phone', 'email', 'website'] as const;
/** The defaults that are branding (the letterhead); language, VAT pricing, terms and bank details are invoicing items. */
export const BRAND_DEFAULT_FIELDS = ['documentStyle', 'ink', 'accent', 'footerNote', 'signLine', 'signerName'] as const;

type BrandField = (typeof BRAND_DETAIL_FIELDS)[number] | (typeof BRAND_DEFAULT_FIELDS)[number];

/**
 * A delegated write on a managed profile may send a brand field only unchanged: anything else is 422 FROM_BRAND_PACK.
 * `sent` holds what the request carries (undefined = not sent); empty strings count as null, as the routes store them.
 */
export function assertBrandUnchanged(sent: Partial<Record<BrandField, unknown>>, current: Partial<Pick<IssuerDetailsRecord, BrandField>> | null): void {
  for (const [field, value] of Object.entries(sent) as Array<[BrandField, unknown]>) {
    if (value === undefined) continue;
    const before = current ? (current[field] ?? null) : null;
    if ((value === '' ? null : value) !== before) throw fromBrandPack(field);
  }
}

/** Where each field of GET /v1/issuer comes from on a managed profile. */
export function issuerFieldSources(): Record<string, 'brand' | 'invoicing'> {
  const sources: Record<string, 'brand' | 'invoicing'> = {};
  for (const f of [...BRAND_DETAIL_FIELDS, ...BRAND_DEFAULT_FIELDS]) sources[f] = 'brand';
  for (const f of ['legalName', 'vatId', 'dealerType', 'country', 'bankDetails', 'defaultLanguage', 'pricesIncludeVat', 'paymentTermsDays']) sources[f] = 'invoicing';
  return sources;
}
