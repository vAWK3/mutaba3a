import { createHash } from 'node:crypto';
import type { Mtb3aCensus } from '../census/mtb3a.js';
import type { SeedMember } from '../../identity/team-client.js';
import { teamRoleOf } from '../../identity/team-roles.js';

/**
 * BAR-46 (ADR-711 d3): which teams to seed from MTB3A. Pure: takes the census snapshot (the same read-only collection
 * BAR-43 makes) plus the Identity links, returns one plan per business (`isTeamBusiness`). Personal profiles get no team.
 * Nothing is guessed: a business with no owner is skipped and named, not seeded.
 *
 * The owner is the person who created the business, else a firm's named owner (MUT-2651), else its first partner by id.
 * A firm nobody created has no stored profile type (`organizations_owner_type_check`). It is planned once it has a named
 * owner (Basel, 2026-12-26; ADR-795 d8), and only when that person has linked their Barmajiyat account: linking changes
 * their team id, so a firm is copied only under the id it keeps (d7 moves the owner of a business copied earlier).
 *
 * A member's team id is the person's Identity uid once linked, else their MTB3A user id (`memberRef`, "until claimed").
 * A live invitation seeds an INVITED row under an opaque id (`invite:` + a hash), so no email leaves MTB3A.
 */
/** `ownerId` is the owner's team id, `ownerUserId` the same person's MTB3A user id (never sent). `name` only with TEAM_NAMES (MUT-2722). */
export interface TeamPlan { orgId: string; ownerId: string; ownerUserId: string; name?: string; members: SeedMember[] }
export interface BackfillPlan {
  plans: TeamPlan[];
  skipped: Array<{ orgId: string; reason: 'NO_OWNER' | 'OWNER_NOT_A_MEMBER' | 'OWNER_NOT_LINKED' }>;
  counts: { businesses: number; seeded: number; skipped: number; members: number; invited: number; claimedMembers: number };
}

export { teamRoleOf } from '../../identity/team-roles.js';

/** As the Team service takes it: 1 to 200 characters. undefined: there is nothing to send. */
export const teamName = (name: string | undefined): string | undefined => name?.trim().slice(0, 200).trim() || undefined;

export const inviteRef = (orgId: string, email: string): string => `invite:${createHash('sha256').update(`${orgId}:${email}`).digest('hex').slice(0, 24)}`;

/** A business a person created, or a firm nobody created that has a named owner. An empty firm has none. */
export const isTeamBusiness = (o: { profileType: string | null; firmOwnerUserId?: string | null; personalOwnerUserId: string | null }): boolean =>
  o.profileType === 'BUSINESS' || (o.profileType === null && o.personalOwnerUserId === null && Boolean(o.firmOwnerUserId));

export function planBackfill(census: Pick<Mtb3aCensus, 'orgs' | 'memberships' | 'invitations'>, uidByUser: ReadonlyMap<string, string>, now: Date, names: ReadonlyMap<string, string> = new Map()): BackfillPlan {
  const idOf = (userId: string): string => uidByUser.get(userId) ?? userId;
  const businesses = census.orgs.filter(isTeamBusiness).sort((a, b) => a.organizationId.localeCompare(b.organizationId));
  const plans: TeamPlan[] = [];
  const skipped: BackfillPlan['skipped'] = [];
  let invited = 0;
  let claimed = 0;

  for (const org of businesses) {
    const rows = census.memberships.filter((m) => m.organizationId === org.organizationId).sort((a, b) => a.userId.localeCompare(b.userId));
    const owners = rows.filter((m) => m.role === 'OWNER');
    const ownerUserId = org.ownerUserId ?? org.firmOwnerUserId ?? owners[0]?.userId ?? null;
    if (!ownerUserId) { skipped.push({ orgId: org.organizationId, reason: 'NO_OWNER' }); continue; }
    if (!rows.some((m) => m.userId === ownerUserId)) { skipped.push({ orgId: org.organizationId, reason: 'OWNER_NOT_A_MEMBER' }); continue; }
    if (org.profileType === null && !uidByUser.has(ownerUserId)) { skipped.push({ orgId: org.organizationId, reason: 'OWNER_NOT_LINKED' }); continue; }

    const members: SeedMember[] = rows.map((m) => ({ id: idOf(m.userId), role: m.userId === ownerUserId ? 'ADMIN' : teamRoleOf(m.role), status: 'ACTIVE' }));
    claimed += rows.filter((m) => uidByUser.has(m.userId)).length;
    for (const inv of census.invitations.filter((i) => i.organizationId === org.organizationId && i.expiresAt !== null && new Date(i.expiresAt) > now)) {
      members.push({ id: inviteRef(org.organizationId, inv.email), role: teamRoleOf(inv.role), status: 'INVITED' });
      invited += 1;
    }
    const name = teamName(names.get(org.organizationId));
    plans.push({ orgId: org.organizationId, ownerId: idOf(ownerUserId), ownerUserId, ...(name ? { name } : {}), members });
  }
  return {
    plans,
    skipped,
    counts: { businesses: businesses.length, seeded: plans.length, skipped: skipped.length, members: plans.reduce((n, p) => n + p.members.length, 0) - invited, invited, claimedMembers: claimed },
  };
}
