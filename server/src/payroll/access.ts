import { assertClientReadable } from '../auth/middleware.js';
import { worksClient } from '../accountants/office.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { ownedProfileOf } from '../personal-profile.js';
import type { AccountantGrantRecord, LedgerStore, MembershipRole, Organization } from '../repositories/ports.js';

/**
 * MUT-992 (ADR-395): the two doors to a business's payroll, and the one answer each gives: who acts, on which profile.
 *
 *   owner      /v1/profiles/{profileId}/payroll/...  the profile's owner or co-owner (ownsProfile): else 404 when they
 *              can't see the profile, 403 NOT_OWNER for a firm's bookkeeper or submitter.
 *   accountant /v1/clients/{profileId}/payroll/...   an ACTIVE grant on the profile, readable under the Accountant plan
 *              (ADR-251, ADR-343 d12): else one 404, as if it did not exist; 402 past the free client books. In an
 *              office, `opensPayrollThrough` below: its owners, and the staff an owner lets in (MUT-2574).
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

type AccessStore = Pick<LedgerStore, 'organizations' | 'features' | 'accountantGrants' | 'clientRecords' | 'memberships'>;

/**
 * MUT-2574 (ADR-395 d2): whether a role in an accountant's office opens clients' payroll: its owners always, staff
 * (BOOKKEEPER) only while an owner lets them, a SUBMITTER never. Which clients is the desk scope's to say (office.ts).
 */
async function memberOpensPayroll(store: Pick<LedgerStore, 'clientRecords'>, userId: string, officeId: string, role: MembershipRole): Promise<boolean> {
  if (role === 'OWNER') return true;
  return role === 'BOOKKEEPER' && (await store.clientRecords.payrollAllowed(officeId, userId));
}

/**
 * MUT-2574: THE rule for a client's payroll: may this person open it through this access? Every way to payroll as an
 * accountant asks here, on every request: the client door, whoever a push goes to, the desk, Waiting, the books check
 * and the filed hours (hours/readers.ts). Through an office: a member who works the client there and whose role opens
 * payroll in that same office, so another office with the same client changes nothing. Else (no office yet, or
 * ACCOUNTANT_OFFICE off): the person who accepted it.
 */
export async function opensPayrollThrough(store: AccessStore, userId: string, grant: AccountantGrantRecord, officeOn: boolean): Promise<boolean> {
  if (grant.status !== 'ACTIVE') return false;
  const officeId = officeOn ? grant.officeOrganizationId : null;
  if (officeId === null) return grant.accountantUserId === userId;
  const member = await store.memberships.find(userId, officeId);
  return member !== null && (await memberOpensPayroll(store, userId, officeId, member.role)) && (await worksClient(store, userId, officeId, member.role, grant.organizationId));
}

/** MUT-2574: the access through which the person opens this client's payroll (an office's before their own, then the oldest), or null. */
export async function payrollGrantOf(store: AccessStore, userId: string, organizationId: string, officeOn: boolean): Promise<AccountantGrantRecord | null> {
  if (!officeOn) return store.accountantGrants.findActive(userId, organizationId);
  const grants = (await store.accountantGrants.listByOrganization(organizationId)).filter((g) => g.status === 'ACTIVE');
  grants.sort((a, b) => Number(a.officeOrganizationId === null) - Number(b.officeOrganizationId === null) || (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
  for (const grant of grants) if (await opensPayrollThrough(store, userId, grant, officeOn)) return grant;
  return null;
}

/**
 * MUT-2574: of the client books on the person's desk (`clientBooksOf`, so within their desk scope), the ones whose
 * payroll they open: the same rule in a fixed number of reads however many clients.
 */
export async function payrollClientsOf(store: AccessStore, userId: string, profileIds: readonly string[], officeOn: boolean): Promise<string[]> {
  if (!officeOn || profileIds.length === 0) return [...profileIds];
  const seat = await store.accountantGrants.officeMembershipOf(userId);
  if (!seat || (await memberOpensPayroll(store, userId, seat.officeId, seat.role))) return [...profileIds];
  const own = new Set((await store.accountantGrants.listForAccountant(userId)).filter((g) => g.status === 'ACTIVE' && g.officeOrganizationId === null).map((g) => g.organizationId));
  return profileIds.filter((id) => own.has(id));
}

/** `baseStore` is the store under every guard, which the plan check reads (as authenticate() and ADR-343's routes do). */
export async function clientDoor(store: LedgerStore, baseStore: LedgerStore, plan: AccountantPlanConfig | undefined, userId: string, profileId: string, now: Date, officeOn = false): Promise<PayrollActor> {
  const grant = await payrollGrantOf(store, userId, profileId, officeOn);
  if (!grant) throw notFound();
  await assertClientReadable(baseStore, plan, grant, userId, now);
  const organization = await store.organizations.getById(profileId);
  if (!organization) throw notFound();
  assertBusiness(organization);
  return { organization, userId, as: 'accountant' };
}

/**
 * MUT-1995 (ADR-563): the accountants the payroll door (`clientDoor`) admits to a business profile, as user ids: the
 * people on its ACTIVE grants, and (ACCOUNTANT_OFFICE on) their office's members, each kept only when the door's rule
 * (`payrollGrantOf`) admits them. A personal profile: none.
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
  for (const userId of candidates) if (await payrollGrantOf(store, userId, organization.id, officeOn)) admitted.push(userId);
  return admitted;
}
