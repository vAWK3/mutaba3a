import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { isTeamBusiness } from '../scripts/team-backfill/plan.js';
import type { TeamClient } from './team-client.js';

/**
 * A person's team id becomes their Barmajiyat uid when they link. Until the team service knows it, Billing (which asks the team
 * who owns the business) refuses them. This moves the owner of the businesses they own right after the link is saved.
 * Best effort, whether or not the Barmajiyat step is compulsory: it never throws, and the sign-in or link waits at most
 * OWNER_MOVE_WAIT_MS for it. A slower move goes on by itself; the MIRROR reconciler (every 5 minutes) does what this misses
 * and removes the old id. Only a mirrored team still owned by this same person's MTB3A id is touched.
 */
/** Usually enough for one business, so the bill opens at once, and never felt when the Team service is slow. */
export const OWNER_MOVE_WAIT_MS = 400;

export type MoveOwnedTeams = (person: { userId: string; uid: string }) => Promise<void>;

export function createTeamOwnerMove(options: {
  client: Pick<TeamClient, 'state' | 'changeOwner'>;
  store: Pick<LedgerStore, 'memberships' | 'organizations' | 'businessTeams'>;
  now: () => Date;
  logger: Logger;
  waitMs?: number;
}): MoveOwnedTeams {
  const { client, store, now, logger, waitMs = OWNER_MOVE_WAIT_MS } = options;

  async function move(organizationId: string, userId: string, uid: string): Promise<void> {
    const known = await store.businessTeams.get(organizationId);
    if (known?.source !== 'MIRROR') return;
    const team = await client.state(organizationId);
    if (team?.source !== 'MIRROR' || team.ownerId !== userId) return;
    // Recorded before it is sent, as the reconciler does: a run that stops after the call still knows both ids are MTB3A's.
    // Added in one statement: the reconciler may be recording other rows of this team right now.
    if (!(await store.businessTeams.addMirrored({ organizationId, memberIds: [userId, uid], at: now() }))) return;
    await client.changeOwner(organizationId, uid, userId);
  }

  async function moveAll(userId: string, uid: string): Promise<void> {
    const mine = await store.memberships.listByUser(userId);
    const owned = (await store.organizations.getByIds(mine.map((m) => m.organizationId)))
      .filter((o) => isTeamBusiness({ profileType: o.profileType ?? null, firmOwnerUserId: o.firmOwnerUserId ?? null, personalOwnerUserId: o.personalOwnerUserId }) && (o.ownerUserId ?? o.firmOwnerUserId) === userId);
    const results = await Promise.allSettled(owned.map((o) => move(o.id, userId, uid)));
    results.forEach((r, i) => { if (r.status === 'rejected') missed(r.reason, owned[i]!.id); });
  }

  const missed = (error: unknown, organizationId?: string): void =>
    logger.warn({ ...(organizationId ? { organizationId } : {}), error: error instanceof Error ? error.message : String(error) }, 'a linked owner was not moved in the Team service; the reconciler will');

  return async ({ userId, uid }) => {
    let timer: NodeJS.Timeout | undefined;
    const moved = moveAll(userId, uid).catch((error: unknown) => missed(error));
    const waited = new Promise<void>((resolve) => { timer = setTimeout(resolve, waitMs); });
    await Promise.race([moved, waited]);
    clearTimeout(timer);
  };
}
