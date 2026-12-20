import { createHash } from 'node:crypto';
import type { Mtb3aCensus } from '../census/mtb3a.js';
import type { SeedMember, TeamRole } from '../../identity/team-client.js';

/**
 * BAR-46 (ADR-711 d3): which teams to seed from MTB3A. Pure: takes the census snapshot (the same read-only collection
 * BAR-43 makes) plus the Identity links, returns one plan per BUSINESS profile. Personal profiles get no team. Nothing
 * is guessed: a business with no owner is skipped and named, not seeded.
 *
 * A member's team id is the person's Identity uid once linked, else their MTB3A user id (`memberRef`, "until claimed").
 * A live invitation seeds an INVITED row under an opaque id (`invite:` + a hash), so no email leaves MTB3A.
 */
export interface TeamPlan { orgId: string; ownerId: string; members: SeedMember[] }
export interface BackfillPlan {
  plans: TeamPlan[];
  skipped: Array<{ orgId: string; reason: 'NO_OWNER' | 'OWNER_NOT_A_MEMBER' }>;
  counts: { businesses: number; seeded: number; skipped: number; members: number; invited: number; claimedMembers: number };
}

/** Owner and co-owner are ADMIN; every other MTB3A role is MEMBER (ADR-711 d2). */
export const teamRoleOf = (mtb3aRole: string): TeamRole => (mtb3aRole === 'OWNER' ? 'ADMIN' : 'MEMBER');

export const inviteRef = (orgId: string, email: string): string => `invite:${createHash('sha256').update(`${orgId}:${email}`).digest('hex').slice(0, 24)}`;

export function planBackfill(census: Pick<Mtb3aCensus, 'orgs' | 'memberships' | 'invitations'>, uidByUser: ReadonlyMap<string, string>, now: Date): BackfillPlan {
  const idOf = (userId: string): string => uidByUser.get(userId) ?? userId;
  const businesses = census.orgs.filter((o) => o.profileType === 'BUSINESS').sort((a, b) => a.organizationId.localeCompare(b.organizationId));
  const plans: TeamPlan[] = [];
  const skipped: BackfillPlan['skipped'] = [];
  let invited = 0;
  let claimed = 0;

  for (const org of businesses) {
    const rows = census.memberships.filter((m) => m.organizationId === org.organizationId).sort((a, b) => a.userId.localeCompare(b.userId));
    const owners = rows.filter((m) => m.role === 'OWNER');
    const ownerUserId = org.ownerUserId ?? owners[0]?.userId ?? null;
    if (!ownerUserId) { skipped.push({ orgId: org.organizationId, reason: 'NO_OWNER' }); continue; }
    if (!rows.some((m) => m.userId === ownerUserId)) { skipped.push({ orgId: org.organizationId, reason: 'OWNER_NOT_A_MEMBER' }); continue; }

    const members: SeedMember[] = rows.map((m) => ({ id: idOf(m.userId), role: m.userId === ownerUserId ? 'ADMIN' : teamRoleOf(m.role), status: 'ACTIVE' }));
    claimed += rows.filter((m) => uidByUser.has(m.userId)).length;
    for (const inv of census.invitations.filter((i) => i.organizationId === org.organizationId && i.expiresAt !== null && new Date(i.expiresAt) > now)) {
      members.push({ id: inviteRef(org.organizationId, inv.email), role: teamRoleOf(inv.role), status: 'INVITED' });
      invited += 1;
    }
    plans.push({ orgId: org.organizationId, ownerId: idOf(ownerUserId), members });
  }
  return {
    plans,
    skipped,
    counts: { businesses: businesses.length, seeded: plans.length, skipped: skipped.length, members: plans.reduce((n, p) => n + p.members.length, 0) - invited, invited, claimedMembers: claimed },
  };
}
