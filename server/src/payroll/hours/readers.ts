import { officeClientGrant } from '../../accountants/office.js';
import { todayIn } from '../../dates.js';
import type { AccountantGrantRecord, LedgerStore, Organization } from '../../repositories/ports.js';

/**
 * MUT-2431 (ADR-780 d2, d3): who may read a client's filed hours. One rule, for whom a month can be filed to and for who
 * opens it: a person working through the access it was filed to, who may see that client's payroll, and who has no role in
 * the business itself. Asked on every request, so an access that ended reads nothing on the next one.
 *
 * The store is the one beneath the guard.
 */
type ReaderStore = Pick<LedgerStore, 'organizations' | 'features' | 'accountantGrants' | 'clientRecords' | 'memberships'>;

export async function mayReadHours(store: ReaderStore, userId: string, organization: Organization, grantId: string | null, officeOn: boolean): Promise<boolean> {
  if (grantId === null || organization.personalOwnerUserId !== null || organization.ownerUserId === userId) return false;
  if (await store.memberships.find(userId, organization.id)) return false;
  // The payroll door's own grant (payroll/access.ts clientDoor).
  const grant = officeOn ? await officeClientGrant(store, userId, organization.id) : await store.accountantGrants.findActive(userId, organization.id);
  return grant?.id === grantId;
}

async function somebodyReads(store: ReaderStore, organization: Organization, grant: AccountantGrantRecord, officeOn: boolean): Promise<boolean> {
  const staff = officeOn && grant.officeOrganizationId ? (await store.memberships.listByOrganization(grant.officeOrganizationId)).map((m) => m.userId) : [];
  for (const userId of new Set([...(grant.accountantUserId ? [grant.accountantUserId] : []), ...staff])) {
    if (await mayReadHours(store, userId, organization, grant.id, officeOn)) return true;
  }
  return false;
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
