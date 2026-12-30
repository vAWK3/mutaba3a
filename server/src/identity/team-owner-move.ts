import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { isTeamBusiness } from '../scripts/team-backfill/plan.js';
import type { TeamClient } from './team-client.js';
import { TEAM_REGISTER_BUDGET_MS } from './team-register.js';

/**
 * A person's team id becomes their Barmajiyat uid when they link. Until the team service knows it, Billing (which asks the team
 * who owns the business) refuses them. This moves the owner of the businesses they own right after the link is saved.
 * Best effort: it never throws and never waits past the budget; the MIRROR reconciler (every 5 minutes) does what this
 * misses and removes the old id. Only a mirrored team still owned by this same person's MTB3A id is touched.
 */
export type MoveOwnedTeams = (person: { userId: string; uid: string }) => Promise<void>;

export function createTeamOwnerMove(options: {
  client: Pick<TeamClient, 'state' | 'changeOwner'>;
  store: Pick<LedgerStore, 'memberships' | 'organizations' | 'businessTeams'>;
  now: () => Date;
  logger: Logger;
  budgetMs?: number;
}): MoveOwnedTeams {
  const { client, store, now, logger, budgetMs = TEAM_REGISTER_BUDGET_MS } = options;

  async function move(organizationId: string, userId: string, uid: string): Promise<void> {
    const known = await store.businessTeams.get(organizationId);
    if (known?.source !== 'MIRROR') return;
    const team = await client.state(organizationId);
    if (team?.source !== 'MIRROR' || team.ownerId !== userId) return;
    // Recorded before it is sent, as the reconciler does: a run that stops after the call still knows both ids are MTB3A's.
    await store.businessTeams.record({ organizationId, source: 'MIRROR', mirroredMemberIds: [...new Set([...known.mirroredMemberIds, userId, uid])].sort(), at: now() });
    await client.changeOwner(organizationId, uid, userId);
  }

  async function moveAll(userId: string, uid: string): Promise<void> {
    const mine = await store.memberships.listByUser(userId);
    const owned = (await store.organizations.getByIds(mine.map((m) => m.organizationId)))
      .filter((o) => isTeamBusiness({ profileType: o.profileType ?? null, firmOwnerUserId: o.firmOwnerUserId ?? null, personalOwnerUserId: o.personalOwnerUserId }) && (o.ownerUserId ?? o.firmOwnerUserId) === userId);
    const results = await Promise.allSettled(owned.map((o) => move(o.id, userId, uid)));
    results.forEach((r, i) => { if (r.status === 'rejected') missed(r.reason, owned[i]!.id); });
  }

  const missed = (error: unknown, organizationId?: string) =>
    logger.warn({ ...(organizationId ? { organizationId } : {}), error: error instanceof Error ? error.message : String(error) }, 'a linked owner was not moved in the Team service; the reconciler will');

  return async ({ userId, uid }) => {
    let timer: NodeJS.Timeout | undefined;
    try {
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer in ${budgetMs} ms`)), budgetMs);
      });
      await Promise.race([moveAll(userId, uid), late]);
    } catch (error) {
      missed(error);
    } finally {
      clearTimeout(timer);
    }
  };
}
