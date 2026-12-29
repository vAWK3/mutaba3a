import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientDoor } from '../client-records/service.js';
import { ApiError } from '../errors.js';
import { isBusinessProfile, notOwner, ownsProfile } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { rulesOf } from '../jurisdictions/index.js';

/**
 * MUT-1164: who may read and write a business profile's card map, named in the path (`/v1/profiles/{profileId}/accounting-export/…`).
 * A personal profile, or one the caller has no part in, is 404 before anything else. Owners and co-owners, and an accountant with an
 * ACTIVE grant (readable under the Accountant plan), read and write. Anyone else who belongs to it (a firm's bookkeeper or
 * submitter) or whose grant ended (REVOKED, LEFT) is 403 READ_ONLY_PROFILE.
 */
export interface ExportActor {
  organization: Organization;
  userId: string;
  as: 'owner' | 'accountant';
}

export async function accountingExportDoor(store: LedgerStore, baseStore: LedgerStore, plan: AccountantPlanConfig, userId: string, profileId: string, now: Date, officeOn = false): Promise<ExportActor> {
  const organization = await store.organizations.getById(profileId);
  if (!organization || !isBusinessProfile(organization)) throw new ApiError('NOT_FOUND', 'Not found');
  // MUT-911: the file is Israeli bookkeeping software's; elsewhere there is none.
  if (!(await rulesOf(store, profileId)).offers.accountingExport) throw new ApiError('NOT_FOUND', 'Not found');
  const membership = await store.memberships.find(userId, profileId);
  if (membership) {
    if (!ownsProfile(organization, userId, membership.role)) throw notOwner();
    return { organization, userId, as: 'owner' };
  }
  try {
    await clientDoor(store, baseStore, plan, userId, profileId, now, officeOn);
    return { organization, userId, as: 'accountant' };
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'NOT_FOUND') throw error;
    const ended = (await store.accountantGrants.listForAccountant(userId)).some((g) => g.organizationId === profileId);
    if (ended) throw new ApiError('READ_ONLY_PROFILE', 'This access has ended', { reason: 'ACCESS_ENDED' });
    throw error;
  }
}
