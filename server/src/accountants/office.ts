import { deskKey } from '../client-records/records.js';
import { teamFeaturesOn, withOwnerTeamAccessOne } from '../firm.js';
import type { AccountantGrantRecord, LedgerStore, MembershipRole } from '../repositories/ports.js';

/**
 * MUT-1548 (ADR-512 d3): the office a person works in, from their memberships of profiles marked
 * `accountantOfficeAt`: an OWNER membership before staff, then the oldest office, then the id.
 */
export function pickOffice(rows: ReadonlyArray<{ officeId: string; role: MembershipRole; at: Date }>): { officeId: string; role: MembershipRole } | null {
  const sorted = [...rows].sort((a, b) => Number(b.role === 'OWNER') - Number(a.role === 'OWNER') || a.at.getTime() - b.at.getTime() || a.officeId.localeCompare(b.officeId));
  return sorted[0] ? { officeId: sorted[0].officeId, role: sorted[0].role } : null;
}

type OfficeStore = Pick<LedgerStore, 'organizations' | 'features' | 'accountantGrants' | 'clientRecords'>;

/**
 * MUT-1548/1549 (ADR-512 d3–d4, design §14.3, §15.2): how much of an office's desk a member works. Partners (OWNER):
 * every client, the office's owner always and co-owners while the owner holds team access. Staff (BOOKKEEPER), while
 * the owner holds team access: every client when an owner switched "all clients" on for them, else the ones they
 * manage. SUBMITTER: none.
 */
export async function deskScopeOf(store: OfficeStore, userId: string, officeId: string, role: MembershipRole): Promise<'all' | 'managed' | null> {
  if (role === 'SUBMITTER') return null;
  const office = await store.organizations.getById(officeId);
  if (!office?.accountantOfficeAt) return null;
  if (role === 'OWNER' && office.ownerUserId === userId) return 'all';
  if (!teamFeaturesOn(await withOwnerTeamAccessOne(store, office))) return null;
  if (role === 'OWNER') return 'all';
  return (await store.clientRecords.allClientsOf(officeId, userId)) ? 'all' : 'managed';
}

/** MUT-1549: whether this member manages the client in the office. */
async function manages(store: OfficeStore, userId: string, officeId: string, organizationId: string): Promise<boolean> {
  const record = await store.clientRecords.get(deskKey(userId, officeId, true), organizationId);
  return record?.managerUserId === userId;
}

/** MUT-1549: whether a member of the office with this role works this client there: within their desk scope. */
export async function worksClient(store: OfficeStore, userId: string, officeId: string, role: MembershipRole, organizationId: string): Promise<boolean> {
  const scope = await deskScopeOf(store, userId, officeId, role);
  return scope === 'all' || (scope === 'managed' && (await manages(store, userId, officeId, organizationId)));
}

/**
 * MUT-1548/1549 (ADR-512 d4, design §15.3): the grant through which the person opens the client while
 * ACCOUNTANT_OFFICE is on: one their office holds, within their desk scope; else a grant they accepted that has no
 * office yet (an accountant who has not set up an office). A grant whose office they left admits nothing.
 */
export async function officeClientGrant(store: OfficeStore, userId: string, organizationId: string): Promise<AccountantGrantRecord | null> {
  const via = await store.accountantGrants.findActiveViaOffice(userId, organizationId);
  if (via && (await worksClient(store, userId, via.grant.officeOrganizationId!, via.role, organizationId))) return via.grant;
  const own = await store.accountantGrants.findActive(userId, organizationId);
  return own && own.officeOrganizationId === null ? own : null;
}

/**
 * MUT-1548/1549: the grants on the person's desk. Off: the grants they accepted (as before). On: their office's within
 * their desk scope, and any they accepted that has no office yet; oldest accepted first.
 */
export async function deskGrantsOf(store: OfficeStore, userId: string, officeOn: boolean): Promise<AccountantGrantRecord[]> {
  const own = await store.accountantGrants.listForAccountant(userId);
  if (!officeOn) return own;
  const seat = await store.accountantGrants.officeMembershipOf(userId);
  const scope = seat ? await deskScopeOf(store, userId, seat.officeId, seat.role) : null;
  let office = scope && seat ? await store.accountantGrants.listForOffice(seat.officeId) : [];
  if (scope === 'managed' && seat) {
    const managed = new Set(await store.clientRecords.managedBy(seat.officeId, userId));
    office = office.filter((g) => managed.has(g.organizationId));
  }
  const byId = new Map([...office, ...own.filter((g) => g.officeOrganizationId === null)].map((g) => [g.id, g]));
  return [...byId.values()].sort((a, b) => (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
}

/** MUT-1548 (design §20): `/v1/me.office`: the office the person works in and their role there; null when none. */
export async function officeViewOf(store: Pick<LedgerStore, 'accountantGrants'>, userId: string): Promise<{ profileId: string; role: MembershipRole } | null> {
  const seat = await store.accountantGrants.officeMembershipOf(userId);
  return seat ? { profileId: seat.officeId, role: seat.role } : null;
}
