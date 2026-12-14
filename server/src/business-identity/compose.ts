import type { DealerType } from '../issuing/types.js';
import type { OrganizationAddressColumns } from '../organization-address.js';
import { dealerTypeOf, type BusinessType } from '../tax-identity/business-type.js';

/**
 * MUT-1962 (MUT-1949, ADR-554): one business identity. The profile's Business details own the legal name, the business
 * type and the number printed on documents (`profile_tax_identities`); the profile owns its address (`organizations`,
 * MUT-788). `issuer_details.legalName / dealerType / vatId / address / city` are a copy the server writes in the owner's
 * transaction, so the twenty-odd readers of the issuer (PDF, uniform file, SHAAM, Form 101…) read one truth unchanged.
 * Pure: no store, no key. The caller opens the sealed ID number.
 */

/** The issuer columns the owners decide. A field is absent when its owner has nothing to give (the issuer keeps its own). */
export interface IssuerIdentityCopy {
  legalName?: string;
  dealerType?: DealerType;
  vatId?: string;
  address?: string;
  city?: string;
}

export const COPY_FIELDS = ['legalName', 'dealerType', 'vatId', 'address', 'city'] as const;
export type CopyField = (typeof COPY_FIELDS)[number];

/** The identity facts the copy reads (the stored row or a planned write's values). */
export interface IdentityFacts {
  legalName: string | null;
  businessType: BusinessType | null;
  companyNumber: string | null;
  vatFileNumber: string | null;
}

/** Where the printed number comes from, by business type (the pack's `taxIdentity.requiredForIssuing.numberByType`). */
export type PrintedNumberKind = 'companyNumber' | 'vatFileNumber' | 'idNumber';

/** Only Israel's identity rules are written today (ADR-287: IL is the only live jurisdiction); elsewhere the issuer keeps its number. */
const COPIES_NUMBER_FOR: ReadonlySet<string> = new Set(['IL']);

const COMPANY_NUMBERED: ReadonlySet<BusinessType> = new Set(['COMPANY', 'NONPROFIT', 'PARTNERSHIP']);

/** The number documents print, and where it came from: a company number for a company, nonprofit or partnership; a dealer's VAT file, else their ID. */
export function printedNumberOf(identity: IdentityFacts | null, idNumber: string | null): { kind: PrintedNumberKind; value: string } | null {
  if (!identity?.businessType) return null;
  if (COMPANY_NUMBERED.has(identity.businessType)) return identity.companyNumber ? { kind: 'companyNumber', value: identity.companyNumber } : null;
  if (identity.vatFileNumber) return { kind: 'vatFileNumber', value: identity.vatFileNumber };
  return idNumber ? { kind: 'idNumber', value: idNumber } : null;
}

/** The issuer copy of what the owners hold. `issuingCountry` is the issuer's (IL when it has none yet). */
export function issuerCopyOf(identity: IdentityFacts | null, idNumber: string | null, address: Pick<OrganizationAddressColumns, 'addressLine1' | 'city'> | null, issuingCountry = 'IL'): IssuerIdentityCopy {
  const copy: IssuerIdentityCopy = {};
  const legalName = identity?.legalName?.trim();
  if (legalName) copy.legalName = legalName;
  if (identity?.businessType) copy.dealerType = dealerTypeOf(identity.businessType);
  const number = COPIES_NUMBER_FOR.has(issuingCountry) ? printedNumberOf(identity, idNumber) : null;
  if (number) copy.vatId = number.value;
  const line1 = address?.addressLine1?.trim();
  const city = address?.city?.trim();
  if (line1 && city) Object.assign(copy, { address: line1, city });
  return copy;
}

/** The copy's fields that differ from what the issuer holds now (none when the issuer has no row). */
export function copyChanges(issuer: Partial<Record<CopyField, string | null>> | null, copy: IssuerIdentityCopy): CopyField[] {
  if (!issuer) return [];
  return COPY_FIELDS.filter((f) => copy[f] !== undefined && copy[f] !== (issuer[f] ?? null));
}
