import type { TaxIdentity } from '../api/client';

/**
 * MUT-1948 (Basel picked option B, 2026-12-14): Business details read first, edited one group at a time. Pure rules for
 * the four groups, which one opens by itself, and what the one summary line names. The same groups serve the owner's
 * drawer, the profile page's section and the accountant's Full details.
 */
export type IdentityGroup = 'name' | 'type' | 'numbers' | 'address';
export const IDENTITY_GROUPS: readonly IdentityGroup[] = ['name', 'type', 'numbers', 'address'];

/** What issuing can still lack, in form order: the setup's `taxIdentityFields` plus the profile address. */
export type IdentityGap = 'legalName' | 'businessType' | 'companyNumber' | 'idNumber' | 'address';
const GAP_ORDER: readonly IdentityGap[] = ['legalName', 'businessType', 'companyNumber', 'idNumber', 'address'];

export const groupOfGap = (gap: IdentityGap): IdentityGroup =>
  gap === 'legalName' ? 'name' : gap === 'businessType' ? 'type' : gap === 'address' ? 'address' : 'numbers';

export function gapsOf(needed: ReadonlySet<string> | undefined, addressMissing: boolean): IdentityGap[] {
  return GAP_ORDER.filter((gap) => (gap === 'address' ? addressMissing : needed?.has(gap) === true));
}

/** The profile address as the form holds it (street and city; the country stays as saved). */
export interface AddressDraft {
  line1: string;
  city: string;
}

export const addressFilled = (address: Partial<AddressDraft> | null | undefined): boolean => !!address?.line1?.trim() && !!address.city?.trim();

/** A group with a gap, or with nothing in it yet, opens by itself: a new profile lands on empty forms, not on a wall of «—». */
export function openGroupsOf(identity: TaxIdentity, options: { gaps: readonly IdentityGap[]; withAddress: boolean; address: Partial<AddressDraft> | null | undefined }): Set<IdentityGroup> {
  const open = new Set<IdentityGroup>(options.gaps.map(groupOfGap));
  if (!identity.legalName?.trim()) open.add('name');
  if (!identity.businessType) open.add('type');
  if (!identity.companyNumber && !identity.idNumber && !identity.vatFileNumber && !identity.withholdingFileNumber) open.add('numbers');
  if (options.withAddress && !addressFilled(options.address)) open.add('address');
  if (!options.withAddress) open.delete('address');
  return open;
}
