import { ApiError } from '../errors.js';
import type { DealerType } from '../issuing/types.js';
import type { OrganizationAddressColumns } from '../organization-address.js';
import { dealerTypeOf } from '../tax-identity/business-type.js';
import type { TaxIdentityPatch } from '../tax-identity/plan-write.js';
import { printedNumberOf, type IdentityFacts } from './compose.js';

/**
 * MUT-1962 (MUT-1949, ADR-554, D8): a phone build in the stores still sends the identity on `PUT /v1/issuer`. With
 * ONE_BUSINESS_IDENTITY on, what it sends that differs from the owners is written to the owners first, by the rules the
 * MUT-1406 backfill already uses for the number: a 51/52/58 number is a company number; a dealer with no ID gets it as
 * the ID; a dealer whose ID differs gets it as the VAT file (and the ID typed back clears the VAT file). Pure.
 */
export interface IssuerIdentityFields {
  legalName?: string | undefined;
  /** Normalised (the pack's `taxId.normalize`), or absent. */
  vatId?: string | undefined;
  dealerType?: DealerType | undefined;
}

const COMPANY_PREFIX = /^5[128]/;

export function identityPatchFromIssuer(body: IssuerIdentityFields, identity: IdentityFacts | null, idNumber: string | null): TaxIdentityPatch {
  const patch: TaxIdentityPatch = {};
  const name = body.legalName?.trim();
  if (name && name !== identity?.legalName) patch.legalName = name;
  const stored = identity?.businessType ?? null;
  if (body.dealerType && (stored === null || dealerTypeOf(stored) !== body.dealerType)) patch.businessType = body.dealerType;
  const type = patch.businessType ?? stored;
  const vatId = body.vatId;
  if (!vatId) return patch;
  const facts: IdentityFacts = { legalName: null, companyNumber: null, vatFileNumber: null, ...(identity ?? {}), businessType: type };
  if (printedNumberOf(facts, idNumber)?.value === vatId) return patch;
  if (type === 'COMPANY' || type === 'NONPROFIT' || type === 'PARTNERSHIP' || COMPANY_PREFIX.test(vatId)) patch.companyNumber = vatId;
  else if (idNumber === vatId) patch.vatFileNumber = null;
  else if (!idNumber) patch.idNumber = vatId;
  else patch.vatFileNumber = vatId;
  return patch;
}

/** An identity refusal, named by the issuer field the old client sent (so its form shows it on the right input). */
export function asIssuerFieldError(err: unknown): unknown {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_FAILED') return err;
  const details = (err.details ?? {}) as Record<string, unknown>;
  const field = details.field;
  const mapped = field === 'companyNumber' || field === 'idNumber' || field === 'vatFileNumber' ? 'vatId' : field === 'businessType' ? 'dealerType' : field;
  return mapped === field ? err : new ApiError('VALIDATION_FAILED', err.message, { ...details, field: mapped });
}

/**
 * The profile address an old client's `address` and `city` give, when it differs from the stored one (null otherwise).
 * Empty or absent values keep the stored ones: an old form sends null for a field it left empty, never a clear.
 */
export function addressFromIssuer(body: { address?: string | null | undefined; city?: string | null | undefined }, stored: OrganizationAddressColumns, issuingCountry: string): OrganizationAddressColumns | null {
  const line1 = body.address?.trim() || stored.addressLine1;
  const city = body.city?.trim() || stored.city;
  if (!line1 || !city || (line1 === stored.addressLine1 && city === stored.city)) return null;
  return { addressLine1: line1, city, postalCode: stored.postalCode, addressCountry: stored.addressCountry ?? issuingCountry };
}
