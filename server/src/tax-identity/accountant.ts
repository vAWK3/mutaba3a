import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { changedByClientOf } from '../client-records/desk.js';
import { clientDoor } from '../client-records/service.js';
import { ApiError } from '../errors.js';
import type { AccountantGrantRecord, LedgerStore, Organization } from '../repositories/ports.js';
import type { TaxIdentityRecord } from './records.js';
import { isBusinessProfile, serializeTaxIdentity } from './service.js';
import type { TaxIdentityWarning } from './plan-write.js';

/**
 * MUT-1410 (epic MUT-1400, ADR-474 d5): the accountant's door to a client's tax identity, `/v1/clients/{profileId}/…`.
 * A narrow write under /v1/clients (ADR-343 d1), so the profile guard keeps refusing every write by an accountant
 * credential (ADR-245's default-deny is untouched). The client must be an ACTIVE grant of the caller, readable under the
 * Accountant plan (else one 404, or 402 past the free client books), and a business profile (else 404).
 */
export interface ClientTaxIdentityActor {
  organization: Organization;
  grant: AccountantGrantRecord;
  userId: string;
}

export async function accountantTaxIdentityDoor(store: LedgerStore, baseStore: LedgerStore, plan: AccountantPlanConfig, userId: string, profileId: string, now: Date, officeOn = false): Promise<ClientTaxIdentityActor> {
  const grant = await clientDoor(store, baseStore, plan, userId, profileId, now, officeOn);
  const organization = await store.organizations.getById(profileId);
  if (!organization || !isBusinessProfile(organization)) throw new ApiError('NOT_FOUND', 'Not found');
  return { organization, grant, userId };
}

/**
 * The identity as the accountant reads it: the owner's shape, plus `changedByClient`, the registration fields the owner
 * changed after this accountant last opened the client (`identitySeenAt` on their own record), else after they took
 * the client on. The trade name never marks; the accountant's own edits never mark.
 */
export function serializeClientTaxIdentity(record: TaxIdentityRecord | null, identitySeenAt: Date | null, grant: Pick<AccountantGrantRecord, 'acceptedAt'>, warnings?: TaxIdentityWarning[]) {
  return {
    ...serializeTaxIdentity(record, { door: 'accountant', ...(warnings ? { warnings } : {}) }),
    changedByClient: record ? changedByClientOf(record.fieldChanges, identitySeenAt, grant.acceptedAt) : [],
  };
}
