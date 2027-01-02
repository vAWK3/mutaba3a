import { ApiError } from '../errors.js';
import { isMalafatFirm } from '../personal-profile.js';
import type { IssuerDetailsRecord, Organization } from '../repositories/ports.js';
import { mainOwnerOf } from '../co-owners.js';

/**
 * MUT-726 (epic MUT-713, ADR-513 d5): a Malafat firm's invoicing setup is managed in Malafat. MTB3A stores it; the
 * portal and the phone show the invoicing items read-only; Malafat's Partner edits them with the delegated token.
 *
 * MUT-1883 (ADR-542) flips the branding: it is the business profile's, edited in MTB3A only. A portal or phone session
 * of a Partner changes it (contacts, letterhead, logo, signature, stamp); Malafat's delegated token may send a brand
 * field only as it stands (422 BRANDING_IN_MTB3A). While a brand pack from the retired push is still kept (between the
 * deploy and the import script), a portal branding write waits for the import (409 BRAND_IMPORT_PENDING).
 *
 * `managedInMalafat` on a profile (GET /v1/me, MUT-596) says Malafat names its members; `managedBy` on the issuing
 * reads says who edits the invoicing setup. Both are true of a Malafat firm, but only `managedBy` waits for the switch.
 */
export type ManagedBy = 'MALAFAT';

export function managedByOf(organization: Pick<Organization, 'memberSyncAt'>, malafatFirmIssuing: boolean): ManagedBy | null {
  return malafatFirmIssuing && isMalafatFirm(organization) ? 'MALAFAT' : null;
}

/** MUT-2647: what a Malafat firm's documents print is its creator's (or named owner's) to change in MTB3A, nobody else's. */
export function printedIsLocked(organization: Pick<Organization, 'memberSyncAt' | 'ownerUserId' | 'personalOwnerUserId' | 'firmOwnerUserId'>, malafatFirmIssuing: boolean, userId: string): boolean {
  return managedByOf(organization, malafatFirmIssuing) !== null && userId !== mainOwnerOf(organization);
}

/** 409 CONFLICT `details.reason: MANAGED_IN_MALAFAT` (with the field, when one is named): this change is made in Malafat. */
export function managedInMalafat(field?: string): ApiError {
  return new ApiError('CONFLICT', 'This is set in Malafat', { reason: 'MANAGED_IN_MALAFAT', ...(field ? { field } : {}) });
}

/** MUT-1883: 422 `details.reason: BRANDING_IN_MTB3A` naming the field: Malafat's delegated token no longer changes branding. */
export function brandingInMtb3a(field: string): ApiError {
  return new ApiError('VALIDATION_FAILED', 'The business’s branding is edited in MTB3A', { field, reason: 'BRANDING_IN_MTB3A' });
}

/** MUT-1883: 409 `details.reason: BRAND_IMPORT_PENDING`: the old brand pack is still kept; the import (minutes) comes first. */
export function brandImportPending(field?: string): ApiError {
  return new ApiError('CONFLICT', 'The branding from Malafat is being moved here; try again in a few minutes', { reason: 'BRAND_IMPORT_PENDING', ...(field ? { field } : {}) });
}

/** The business details that are branding (MUT-1740, the profile's since MUT-1883); the rest are invoicing items. */
export const BRAND_DETAIL_FIELDS = ['address', 'city', 'phone', 'email', 'website'] as const;
/** The defaults that are branding (the letterhead); language, VAT pricing, terms and bank details are invoicing items. */
export const BRAND_DEFAULT_FIELDS = ['documentStyle', 'ink', 'accent', 'footerNote', 'signLine', 'signerName'] as const;
/** MUT-1883: the letterhead images, each its own route; named as the field of a refusal. */
export const BRAND_IMAGE_FIELDS = ['logo', 'signature', 'stamp'] as const;
/** The defaults a managed firm's Partner sets in Malafat (MUT-726); a portal session may send them only as they stand. */
export const INVOICING_DEFAULT_FIELDS = ['defaultLanguage', 'pricesIncludeVat', 'paymentTermsDays', 'bankDetails'] as const;

type BrandField = (typeof BRAND_DETAIL_FIELDS)[number] | (typeof BRAND_DEFAULT_FIELDS)[number];

/**
 * Each field `sent` (undefined = not sent) must equal `current`; empty strings count as null, as the routes store them.
 * The first that differs is refused with `refusal(field)`: BRANDING_IN_MTB3A for Malafat's delegated token,
 * BRAND_IMPORT_PENDING for a portal session while the old pack is kept, MANAGED_IN_MALAFAT for an invoicing item.
 */
export function assertUnchanged<F extends string>(sent: Partial<Record<F, unknown>>, current: Partial<Record<F, unknown>> | null, refusal: (field: F) => ApiError): void {
  for (const [field, value] of Object.entries(sent) as Array<[F, unknown]>) {
    if (value === undefined) continue;
    const before = current ? (current[field] ?? null) : null;
    if ((value === '' ? null : value) !== before) throw refusal(field);
  }
}

/** A delegated write on a managed profile may send a brand field only unchanged: anything else is 422 BRANDING_IN_MTB3A. */
export function assertBrandUnchanged(sent: Partial<Record<BrandField, unknown>>, current: Partial<Pick<IssuerDetailsRecord, BrandField>> | null, refusal: (field: string) => ApiError = brandingInMtb3a): void {
  assertUnchanged<BrandField>(sent, current, refusal);
}

/** Where each field of GET /v1/issuer comes from on a managed profile: `brand` is edited in MTB3A, `invoicing` in Malafat. */
export function issuerFieldSources(): Record<string, 'brand' | 'invoicing'> {
  const sources: Record<string, 'brand' | 'invoicing'> = {};
  for (const f of [...BRAND_DETAIL_FIELDS, ...BRAND_DEFAULT_FIELDS]) sources[f] = 'brand';
  for (const f of ['legalName', 'vatId', 'dealerType', 'country', 'bankDetails', 'defaultLanguage', 'pricesIncludeVat', 'paymentTermsDays']) sources[f] = 'invoicing';
  return sources;
}
