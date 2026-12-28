import type { Logger } from '../logger.js';
import type { BusinessTeamRepository } from '../repositories/ports.js';
import type { TeamClient } from './team-client.js';
import { teamName } from '../scripts/team-backfill/plan.js';

/**
 * MUT-2554 (ADR-799): puts one business in the Team service with its owner before the partner door answers, so the
 * app's own team works from the first minute. Answers whether the Team service now has it with that owner. It never
 * throws and never waits past `TEAM_REGISTER_BUDGET_MS`: the MIRROR reconciler (every 5 minutes) seeds what this misses.
 */
export type RegisterBusinessTeam = (input: { organizationId: string; uid: string; name?: string }) => Promise<boolean>;

export const TEAM_REGISTER_BUDGET_MS = 3_000;

export function createTeamRegister(options: {
  client: Pick<TeamClient, 'state' | 'seed'>;
  /** BAR-46 (ADR-795): what MTB3A recorded of the business's team; the mirror's two rules below read and write it. */
  teams: Pick<BusinessTeamRepository, 'get' | 'record'>;
  now: () => Date;
  logger: Logger;
  budgetMs?: number;
  /** MUT-2722 (TEAM_NAMES): sends the business's name with it. Off: the name never leaves. */
  names?: boolean;
}): RegisterBusinessTeam {
  const { client, teams, now, logger, budgetMs = TEAM_REGISTER_BUDGET_MS, names = false } = options;
  const register = async (organizationId: string, uid: string, name: string | undefined): Promise<boolean> => {
    // A team that exists is never seeded over: its members and owner are the reconciler's or the team's own.
    const existing = await client.state(organizationId);
    if (existing) return existing.ownerId === uid;
    const known = await teams.get(organizationId);
    // The team owns itself and is not there: seeding it would hand it back to MTB3A.
    if (known?.source === 'TEAM') return false;
    // Recorded before it is sent: the only way to tell MTB3A's rows from another app's staff later.
    await teams.record({ organizationId, source: 'MIRROR', mirroredMemberIds: [...new Set([...(known?.mirroredMemberIds ?? []), uid])].sort(), at: now() });
    await client.seed(organizationId, uid, [{ id: uid, role: 'ADMIN', status: 'ACTIVE' }], ...(name ? [name] : []));
    return true;
  };
  return async ({ organizationId, uid, name }) => {
    let timer: NodeJS.Timeout | undefined;
    try {
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer in ${budgetMs} ms`)), budgetMs);
      });
      return await Promise.race([register(organizationId, uid, names ? teamName(name) : undefined), late]);
    } catch (error) {
      logger.warn({ organizationId, error: error instanceof Error ? error.message : String(error) }, 'the Team service did not take a new business; the reconciler will');
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
}
