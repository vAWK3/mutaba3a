import { todayIn } from '../../dates.js';
import type { AccountantGrantRecord, LedgerStore, Organization } from '../../repositories/ports.js';
import { opensPayrollThrough } from '../access.js';

/**
 * MUT-2431 (ADR-780 d2, d3): who may read a client's filed hours. One rule, for whom a month can be filed to and for who
 * opens it: a person working through the access it was filed to, who may see that client's payroll, and who has no role in
 * the business itself. Asked on every request, so an access that ended reads nothing on the next one.
 *
 * The store is the one beneath the guard.
 */
type ReaderStore = Pick<LedgerStore, 'organizations' | 'features' | 'accountantGrants' | 'clientRecords' | 'memberships'>;

/** Owner, co-owner, bookkeeper or submitter: they never read the business's filed hours, whatever else they are (MUT-2575: `hidden`). */
export async function hasRoleIn(store: Pick<LedgerStore, 'memberships'>, userId: string, organization: Organization): Promise<boolean> {
  return organization.ownerUserId === userId || (await store.memberships.find(userId, organization.id)) !== null;
}

export async function mayReadHours(store: ReaderStore, userId: string, organization: Organization, grantId: string | null, officeOn: boolean): Promise<boolean> {
  if (grantId === null || organization.personalOwnerUserId !== null || (await hasRoleIn(store, userId, organization))) return false;
  const grant = (await store.accountantGrants.listByOrganization(organization.id)).find((g) => g.id === grantId);
  return grant !== undefined && opensPayrollThrough(store, userId, grant, officeOn);
}

/** Whoever might read through an access: the person who accepted it, and the office's members. */
async function candidatesOf(store: ReaderStore, grant: AccountantGrantRecord, officeOn: boolean): Promise<Set<string>> {
  const staff = officeOn && grant.officeOrganizationId ? (await store.memberships.listByOrganization(grant.officeOrganizationId)).map((m) => m.userId) : [];
  return new Set([...(grant.accountantUserId ? [grant.accountantUserId] : []), ...staff]);
}

async function somebodyReads(store: ReaderStore, organization: Organization, grant: AccountantGrantRecord, officeOn: boolean): Promise<boolean> {
  for (const userId of await candidatesOf(store, grant, officeOn)) if (await mayReadHours(store, userId, organization, grant.id, officeOn)) return true;
  return false;
}

/** MUT-2575: everyone who may read what is filed to this access. */
export async function readersThrough(store: ReaderStore, organization: Organization, grantId: string, officeOn: boolean): Promise<string[]> {
  const grant = (await store.accountantGrants.listByOrganization(organization.id)).find((g) => g.id === grantId);
  const readers: string[] = [];
  for (const userId of grant ? await candidatesOf(store, grant, officeOn) : []) if (await mayReadHours(store, userId, organization, grantId, officeOn)) readers.push(userId);
  return readers;
}

/** The accesses a month can be filed to, oldest first: ACTIVE, and somebody would read it there. */
export async function fileableGrants(store: ReaderStore, organization: Organization, officeOn: boolean): Promise<AccountantGrantRecord[]> {
  const active = (await store.accountantGrants.listByOrganization(organization.id)).filter((g) => g.status === 'ACTIVE');
  const readable: AccountantGrantRecord[] = [];
  for (const grant of active) if (await somebodyReads(store, organization, grant, officeOn)) readable.push(grant);
  return readable.sort((a, b) => (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
}

/** As the app shows it before the first filing and after a change: the office's name, or the accountant's own. */
export async function accountantView(store: Pick<LedgerStore, 'organizations' | 'users'>, organization: Organization, grant: AccountantGrantRecord): Promise<{ id: string; name: string; since: string }> {
  const office = grant.officeOrganizationId ? await store.organizations.getById(grant.officeOrganizationId) : null;
  const name = office?.name ?? (grant.accountantUserId ? (await store.users.getById(grant.accountantUserId))?.displayName : undefined);
  return { id: grant.id, name: name ?? '', since: todayIn(organization.timezone, grant.acceptedAt ?? grant.createdAt) };
}
