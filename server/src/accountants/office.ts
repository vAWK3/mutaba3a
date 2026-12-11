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

/**
 * MUT-1548 (ADR-512 d3, design §14.3): whether a member of an office works its desk. Partners (OWNER) do, the
 * office's owner always and co-owners while the owner holds team access. Staff wait for MUT-1549 (BOOKKEEPER by the
 * clients they manage or all clients); SUBMITTER never.
 */
export async function worksDesk(store: Pick<LedgerStore, 'organizations' | 'features'>, userId: string, officeId: string, role: MembershipRole): Promise<boolean> {
  if (role !== 'OWNER') return false;
  const office = await store.organizations.getById(officeId);
  if (!office?.accountantOfficeAt) return false;
  if (office.ownerUserId === userId) return true;
  return teamFeaturesOn(await withOwnerTeamAccessOne(store, office));
}

/**
 * MUT-1548 (ADR-512 d4, design §15.3): the grant through which the person opens the client while ACCOUNTANT_OFFICE
 * is on: one their office holds, if they work its desk; else a grant they accepted that has no office yet (an
 * accountant who has not set up an office). A grant whose office they left admits nothing.
 */
export async function officeClientGrant(store: Pick<LedgerStore, 'organizations' | 'features' | 'accountantGrants'>, userId: string, organizationId: string): Promise<AccountantGrantRecord | null> {
  const via = await store.accountantGrants.findActiveViaOffice(userId, organizationId);
  if (via && (await worksDesk(store, userId, via.grant.officeOrganizationId!, via.role))) return via.grant;
  const own = await store.accountantGrants.findActive(userId, organizationId);
  return own && own.officeOrganizationId === null ? own : null;
}

/**
 * MUT-1548: the grants on the person's desk. Off: the grants they accepted (as before). On: their office's, when they
 * work its desk, and any they accepted that has no office yet; oldest accepted first.
 */
export async function deskGrantsOf(store: Pick<LedgerStore, 'organizations' | 'features' | 'accountantGrants'>, userId: string, officeOn: boolean): Promise<AccountantGrantRecord[]> {
  const own = await store.accountantGrants.listForAccountant(userId);
  if (!officeOn) return own;
  const seat = await store.accountantGrants.officeMembershipOf(userId);
  const office = seat && (await worksDesk(store, userId, seat.officeId, seat.role)) ? await store.accountantGrants.listForOffice(seat.officeId) : [];
  const byId = new Map([...office, ...own.filter((g) => g.officeOrganizationId === null)].map((g) => [g.id, g]));
  return [...byId.values()].sort((a, b) => (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
}

/** MUT-1548 (design §20): `/v1/me.office`: the office the person works in and their role there; null when none. */
export async function officeViewOf(store: Pick<LedgerStore, 'accountantGrants'>, userId: string): Promise<{ profileId: string; role: MembershipRole } | null> {
  const seat = await store.accountantGrants.officeMembershipOf(userId);
  return seat ? { profileId: seat.officeId, role: seat.role } : null;
}
