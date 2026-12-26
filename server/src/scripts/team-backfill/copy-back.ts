import type { SeedMember, TeamClient, TeamRole } from '../../identity/team-client.js';
import { teamRoleOf } from '../../identity/team-roles.js';
import type { LedgerStore, RemoveMemberResult } from '../../repositories/ports.js';
import { MEMBER_REMOVED_ACTION } from '../../firm.js';
import { profileOwnerOf } from '../../personal-profile.js';
import { isTeamBusiness } from './plan.js';

/**
 * BAR-46: before a business goes back from TEAM to MIRROR, MTB3A's memberships have to say what the team says: in MIRROR
 * they are the truth again, so a person the team removed would come back. This copies one business's team into them.
 *
 *  - It writes one kind of change: a person the team marked REMOVED loses their MTB3A membership (audited).
 *  - It never gives anyone access. A person on the team with an MTB3A account and no membership is listed under
 *    `needsRole`: the team knows ADMIN and MEMBER, MTB3A has more roles, and which one is the owner's to say.
 *  - Everything else that differs is listed and left: another role, an MTB3A member the team never had, a person who is
 *    not an MTB3A user (another app's staff), and a removal MTB3A can't make (`refused`).
 *
 * A person's row is the one under their linked Identity uid, else the one under their MTB3A user id ("until claimed").
 * Safe to repeat: what was done is no longer there to do.
 */
export interface CopyBackPlan {
  /** Removed by the team, still members here. `malafatSeat`: Malafat still lists them, so its next member sync adds them again. */
  remove: Array<{ userId: string; role: string; malafatSeat: boolean }>;
  needsRole: Array<{ userId: string; teamRole: TeamRole }>;
  roleDiffers: Array<{ userId: string; role: string; teamRole: TeamRole }>;
  notOnTeam: Array<{ userId: string; role: string; teamStatus: 'NONE' | 'INVITED' }>;
  /** Team ids of ACTIVE people who are not MTB3A users. */
  notMtb3a: string[];
}
export type CopyBackResult =
  | { kind: 'refused'; reason: 'NOT_FOUND' | 'NO_TEAM' | 'NOT_TEAM' | 'OWNER_DIFFERS' }
  | {
      kind: 'done';
      applied: boolean;
      plan: CopyBackPlan;
      removed: string[];
      /** Removals MTB3A's own rules forbid: the creator, the last OWNER. Settle these by hand before the return. */
      refused: Array<{ userId: string; reason: Exclude<RemoveMemberResult['kind'], 'removed'> }>;
      /** Nothing is left that the return to MIRROR would undo or lose. */
      ready: boolean;
    };

type Store = Pick<LedgerStore, 'organizations' | 'memberships' | 'users' | 'barmajiyatIdentities' | 'externalIdentities'>;

async function planCopyBack(store: Store, organizationId: string, team: readonly SeedMember[]): Promise<CopyBackPlan> {
  const rows = new Map(team.map((m) => [m.id, m]));
  const [members, seats] = await Promise.all([store.memberships.listByOrganization(organizationId), store.externalIdentities.listByOrganization(organizationId)]);
  const seated = new Set(seats.map((s) => s.userId));
  const plan: CopyBackPlan = { remove: [], needsRole: [], roleDiffers: [], notOnTeam: [], notMtb3a: [] };
  const rowOf = async (userId: string): Promise<SeedMember | null> => {
    const link = await store.barmajiyatIdentities.findByUser(userId);
    return (link && rows.get(link.uid)) ?? rows.get(userId) ?? null;
  };

  for (const { userId, role } of [...members].sort((a, b) => a.userId.localeCompare(b.userId))) {
    const row = await rowOf(userId);
    if (row?.status === 'REMOVED') plan.remove.push({ userId, role, malafatSeat: seated.has(userId) });
    else if (row?.status !== 'ACTIVE') plan.notOnTeam.push({ userId, role, teamStatus: row ? 'INVITED' : 'NONE' });
    else if (row.role !== teamRoleOf(role)) plan.roleDiffers.push({ userId, role, teamRole: row.role });
  }

  const here = new Set(members.map((m) => m.userId));
  const listed = new Set<string>();
  for (const row of [...team].sort((a, b) => a.id.localeCompare(b.id))) {
    if (row.status !== 'ACTIVE') continue;
    const userId = (await store.barmajiyatIdentities.findByUid(row.id))?.userId ?? (UUID.test(row.id) && (await store.users.getById(row.id)) ? row.id : null);
    if (!userId) { plan.notMtb3a.push(row.id); continue; }
    if (here.has(userId) || listed.has(userId)) continue;
    listed.add(userId);
    // An old row under the MTB3A id counts for nothing once the person's own uid row says otherwise.
    const own = await rowOf(userId);
    if (own?.status === 'ACTIVE') plan.needsRole.push({ userId, teamRole: own.role });
  }
  return plan;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function copyBack(store: Store, client: Pick<TeamClient, 'state'>, input: { organizationId: string; apply: boolean; at: Date }): Promise<CopyBackResult> {
  const { organizationId, apply, at } = input;
  const organization = await store.organizations.getById(organizationId);
  if (!organization || !isTeamBusiness(organization)) return { kind: 'refused', reason: 'NOT_FOUND' };
  const team = await client.state(organizationId);
  if (!team) return { kind: 'refused', reason: 'NO_TEAM' };
  // In MIRROR, MTB3A's memberships already are the truth and the copy may lag behind them.
  if (team.source !== 'TEAM') return { kind: 'refused', reason: 'NOT_TEAM' };
  const ownerUserId = profileOwnerOf(organization) ?? organization.firmOwnerUserId;
  const ownerUid = ownerUserId ? (await store.barmajiyatIdentities.findByUser(ownerUserId))?.uid : undefined;
  // Two different owners means one side is wrong about whose business this is: nobody is removed on that.
  if (!ownerUserId || (team.ownerId !== ownerUid && team.ownerId !== ownerUserId)) return { kind: 'refused', reason: 'OWNER_DIFFERS' };

  const plan = await planCopyBack(store, organizationId, team.members);
  const removed: string[] = [];
  const refused: Extract<CopyBackResult, { kind: 'done' }>['refused'] = [];
  if (apply) {
    for (const { userId } of plan.remove) {
      const result = await store.memberships.removeMember({
        organizationId, userId, at, byTeam: true,
        audit: { organizationId, actorType: 'ADMIN', actorId: null, action: MEMBER_REMOVED_ACTION, entityType: 'user', entityId: userId, metadata: { reason: 'team_copy_back' }, requestId: null },
      });
      if (result.kind === 'removed') removed.push(userId);
      else if (result.kind !== 'not_found') refused.push({ userId, reason: result.kind });
    }
  }
  const settled = apply ? refused.length === 0 : plan.remove.length === 0;
  return { kind: 'done', applied: apply, plan, removed, refused, ready: settled && !plan.remove.some((r) => r.malafatSeat) && plan.needsRole.length === 0 && plan.roleDiffers.length === 0 && plan.notOnTeam.length === 0 };
}
