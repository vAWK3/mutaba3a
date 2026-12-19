import { ApiError } from '../errors.js';
import { addressColumnsFor, type OrganizationAddress } from '../organization-address.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import type { TaxIdentityPatch, TaxIdentityWarning } from '../tax-identity/plan-write.js';
import { writeTaxIdentity } from '../tax-identity/service.js';
import { copyChanges, type IssuerIdentityCopy } from './compose.js';

/**
 * MUT-1970 (ADR-557): a partner app's write of a profile's business identity, through Business details' own write path
 * (MUT-1962's one write path): `writeTaxIdentity` as the owner (its validation, the `fieldChanges` marks the accountant
 * badge reads, the issuer copy in the same transaction) and the profile's address with its copy. The whole identity is
 * checked against one version first; a change to what documents print needs the owner's second step before anything is
 * written. Each store write moves the version and tells every connected app (`business_identity.changed`).
 */
export interface BusinessIdentityPatch extends TaxIdentityPatch {
  address?: Omit<OrganizationAddress, 'postalCode'> & { postalCode?: string | null | undefined };
}

export interface BusinessIdentityWriteInput {
  organization: Organization;
  userId: string;
  patch: BusinessIdentityPatch;
  /** The business identity version the caller read (If-Match). */
  expectedVersion: number;
  now: Date;
  /** The owner's second step; runs at most once, before any write, when the write changes what documents print. */
  secondStep: () => Promise<void>;
  /** For the audit rows: which app wrote it, and the request. */
  via: string;
  requestId: string | null;
}

export interface BusinessIdentityWritten {
  changedFields: string[];
  warnings: TaxIdentityWarning[];
}

export function versionMismatch(currentVersion: number): ApiError {
  return new ApiError('CONFLICT', 'The business details changed since you read them; re-read and retry with the current version', { reason: 'VERSION_MISMATCH', currentVersion });
}

export async function writeBusinessIdentity(store: LedgerStore, vault: SealedIdVault, input: BusinessIdentityWriteInput): Promise<BusinessIdentityWritten> {
  const { organization, now } = input;
  const current = await store.partnerEvents.businessIdentityVersion(organization.id);
  if (current !== input.expectedVersion) throw versionMismatch(current);
  let stepped = false;
  const secondStep = async () => {
    if (stepped) return;
    await input.secondStep();
    stepped = true;
  };
  const { address, ...identity } = input.patch;
  const changedFields: string[] = [];
  let warnings: TaxIdentityWarning[] = [];

  // The address's step first, so a refusal comes before the identity's write.
  const addressCopy: IssuerIdentityCopy | null = address ? { address: address.line1, city: address.city } : null;
  if (addressCopy && copyChanges(await store.issuing.getIssuer(organization.id), addressCopy).length > 0) await secondStep();

  if (Object.keys(identity).length > 0) {
    const record = await store.taxIdentities.get(organization.id);
    const written = await writeTaxIdentity(store, vault, { organization, userId: input.userId, by: 'OWNER', patch: identity, expectedVersion: record?.version ?? null, now, copy: { secondStep } });
    warnings = written.warnings;
    if (written.changedFields.length > 0) {
      changedFields.push(...written.changedFields);
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: input.userId, action: 'tax_identity.updated', entityType: 'tax_identity', entityId: organization.id, metadata: { fields: written.changedFields, as: 'owner', via: input.via }, requestId: input.requestId });
    }
  }

  if (address) {
    const columns = addressColumnsFor({ ...address, postalCode: address.postalCode ?? null });
    const same = columns.addressLine1 === organization.addressLine1 && columns.city === organization.city && columns.postalCode === (organization.postalCode ?? null) && columns.addressCountry === (organization.addressCountry ?? null);
    if (!same) {
      const result = await store.issuing.reconcileIdentity(organization.id, { identity: null, address: columns, copy: addressCopy! }, now);
      if (result === 'stale') throw versionMismatch(await store.partnerEvents.businessIdentityVersion(organization.id));
      changedFields.push('address');
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: input.userId, action: 'organization.updated', entityType: 'organization', entityId: organization.id, metadata: { fields: ['address'], via: input.via }, requestId: input.requestId });
    }
  }
  return { changedFields, warnings };
}
