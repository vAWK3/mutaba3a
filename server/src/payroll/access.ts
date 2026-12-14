import { assertClientReadable } from '../auth/middleware.js';
import { officeClientGrant } from '../accountants/office.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { ownedProfileOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-992 (ADR-395): the two doors to a business's payroll, and the one answer each gives: who acts, on which profile.
 *
 *   owner      /v1/profiles/{profileId}/payroll/...  the profile's owner or co-owner (ownsProfile): else 404 when they
 *              can't see the profile, 403 NOT_OWNER for a firm's bookkeeper or submitter.
 *   accountant /v1/clients/{profileId}/payroll/...   an ACTIVE grant on the profile, readable under the Accountant plan
 *              (ADR-251, ADR-343 d12): else one 404, as if it did not exist; 402 past the free client books.
 *
 * Business profiles only: a person's personal profile is 404 through both (ADR-395 d6). A REVOKED or LEFT grant is not
 * ACTIVE, so it loses access on its next request. Sessions only: route security refuses every other credential, and the
 * store's `sessionOnly` class refuses them again below the routes.
 */
export type PayrollDoor = 'owner' | 'accountant';

export interface PayrollActor {
  organization: Organization;
  userId: string;
  as: PayrollDoor;
}

const notFound = () => new ApiError('NOT_FOUND', 'Not found');

function assertBusiness(organization: Organization): void {
  if (organization.personalOwnerUserId !== null) throw notFound();
}

export async function ownerDoor(store: LedgerStore, userId: string, profileId: string): Promise<PayrollActor> {
  const organization = await ownedProfileOf(store, userId, profileId);
  assertBusiness(organization);
  return { organization, userId, as: 'owner' };
}

/** `baseStore` is the store under every guard, which the plan check reads (as authenticate() and ADR-343's routes do). */
export async function clientDoor(store: LedgerStore, baseStore: LedgerStore, plan: AccountantPlanConfig | undefined, userId: string, profileId: string, now: Date, officeOn = false): Promise<PayrollActor> {
  // MUT-1548: through the office the person works in while ACCOUNTANT_OFFICE is on (as selectProfile).
  const grant = officeOn ? await officeClientGrant(store, userId, profileId) : await store.accountantGrants.findActive(userId, profileId);
  if (!grant) throw notFound();
  await assertClientReadable(baseStore, plan, grant, userId, now);
  const organization = await store.organizations.getById(profileId);
  if (!organization) throw notFound();
  assertBusiness(organization);
  return { organization, userId, as: 'accountant' };
}

/**
 * MUT-1995 (ADR-563): the accountants the payroll door (`clientDoor`) admits to a business profile, as user ids: the
 * people on its ACTIVE grants, and (ACCOUNTANT_OFFICE on) their office's members, each kept only when `officeClientGrant`
 * (or, office off, `findActive`) gives them the grant, so staff outside their desk scope are left out. A personal profile: none.
 */
export async function payrollAccountantIds(store: LedgerStore, organization: Organization, officeOn: boolean): Promise<string[]> {
  if (organization.personalOwnerUserId !== null) return [];
  const grants = (await store.accountantGrants.listByOrganization(organization.id)).filter((g) => g.status === 'ACTIVE');
  const candidates = new Set<string>();
  for (const grant of grants) {
    if (grant.accountantUserId) candidates.add(grant.accountantUserId);
    if (officeOn && grant.officeOrganizationId) for (const m of await store.memberships.listByOrganization(grant.officeOrganizationId)) candidates.add(m.userId);
  }
  const admitted: string[] = [];
  for (const userId of candidates) {
    const grant = officeOn ? await officeClientGrant(store, userId, organization.id) : await store.accountantGrants.findActive(userId, organization.id);
    if (grant) admitted.push(userId);
  }
  return admitted;
}
