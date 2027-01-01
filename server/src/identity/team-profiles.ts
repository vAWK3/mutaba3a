import type { BarmajiyatIdentityRepository } from '../repositories/ports.js';
import type { TeamClient, TeamOrgRow } from './team-client.js';
import type { TeamMembershipChecker } from './team-membership.js';

/**
 * BAR-69 (ADR-711 d10, ux.md §3.2): `/v1/me`'s profile list for a person linked to Barmajiyat Identity, merged on the
 * server so the phone app and the portal read one list.
 *
 *  - Local LEGACY and MIRROR businesses stay as MTB3A lists them (their team is MTB3A's own memberships).
 *  - A business the Team service owns (source TEAM) stays only while the Team says the person is ACTIVE there: removed
 *    in the Team means gone from the list within a minute (the membership cache's freshness); past the outage grace a
 *    TEAM business drops out too, while local businesses are untouched.
 *  - A TEAM business the person is on but holds no MTB3A role in is listed apart (`teamNoAccess`), so the switchers can
 *    show it greyed, "No access in MTB3A", instead of it disappearing.
 *  - Personal profiles never reach the Team service (BAR-75): only business ids are asked about.
 *
 * Refusing the request itself on the access path is team-access.ts (MUT-1893, TEAM_ACCESS); this decides only the list.
 */
export interface TeamNoAccessRow { id: string; name: string | null }
export interface TeamProfileDecision {
  /** Business ids to leave out of `profiles`. */
  hide: ReadonlySet<string>;
  /** TEAM businesses the person is on without an MTB3A role, in the Team's order. */
  noAccess: TeamNoAccessRow[];
}

export interface TeamProfilesView {
  decide(userId: string, businessIds: readonly string[]): Promise<TeamProfileDecision | null>;
}

const ORGS_FRESH_MS = 60_000;
/** After no answer, nobody waits for that person's list again for this long. */
const ORGS_FAILED_MS = 15_000;
const ORGS_MAX_ENTRIES = 5_000;

type WarnLogger = { warn(fields: object, message: string): void };

/** A person's businesses in the Team service, kept a minute in this process; none when it doesn't answer, and for a moment after. Shared by the profile list and the first visit (BAR-131): whoever asks while a call runs waits for that one. */
export function createTeamOrgsReader(options: { client: Pick<TeamClient, 'orgsOf'>; now?: () => number; logger?: WarnLogger }): (uid: string) => Promise<TeamOrgRow[]> {
  const { client, logger } = options;
  const clock = options.now ?? Date.now;
  // It only feeds the greyed rows and what is missing here, so a short in-process cache is enough (no grace: down = none).
  const orgsCache = new Map<string, { rows: TeamOrgRow[]; until: number }>();
  const asking = new Map<string, Promise<TeamOrgRow[]>>();
  const keep = (uid: string, rows: TeamOrgRow[], ms: number) => {
    if (orgsCache.size >= ORGS_MAX_ENTRIES && !orgsCache.has(uid)) orgsCache.delete(orgsCache.keys().next().value!);
    orgsCache.set(uid, { rows, until: clock() + ms });
    return rows;
  };

  const ask = async (uid: string): Promise<TeamOrgRow[]> => {
    try {
      return keep(uid, await client.orgsOf(uid), ORGS_FRESH_MS);
    } catch (error) {
      logger?.warn({ error: error instanceof Error ? error.message : String(error) }, 'team service did not answer the org list');
      return keep(uid, [], ORGS_FAILED_MS);
    }
  };

  return (uid) => {
    const hit = orgsCache.get(uid);
    if (hit && clock() < hit.until) return Promise.resolve(hit.rows);
    const running = asking.get(uid);
    if (running) return running;
    const call = ask(uid).finally(() => asking.delete(uid));
    asking.set(uid, call);
    return call;
  };
}

export function createTeamProfilesView(options: {
  identities: Pick<BarmajiyatIdentityRepository, 'findByUser'>;
  client: Pick<TeamClient, 'orgsOf'>;
  checker: Pick<TeamMembershipChecker, 'check'>;
  now?: () => number;
  logger?: WarnLogger;
  /** The shared reader; its own when left out. */
  orgsOf?: (uid: string) => Promise<TeamOrgRow[]>;
}): TeamProfilesView {
  const { identities, checker } = options;
  const orgsOf = options.orgsOf ?? createTeamOrgsReader(options);

  return {
    async decide(userId, businessIds) {
      const link = await identities.findByUser(userId);
      if (!link) return null;
      const local = new Set(businessIds);
      const [checks, orgs] = await Promise.all([Promise.all(businessIds.map(async (id) => [id, await checker.check(id, link.uid)] as const)), orgsOf(link.uid)]);
      const hide = new Set(checks.filter(([, c]) => c.source === 'TEAM' && c.verdict !== 'ACTIVE').map(([id]) => id));
      const noAccess = orgs.filter((o) => o.source === 'TEAM' && o.status === 'ACTIVE' && !local.has(o.orgId)).map((o) => ({ id: o.orgId, name: o.name }));
      return { hide, noAccess };
    },
  };
}

/**
 * Applies a decision to a built Me: `profiles` loses the hidden ones (order kept), a default pointing at a hidden one
 * reads null (as for any profile that left the list, MUT-2121), and `teamNoAccess` is added when there are any.
 */
export function applyTeamDecision<M extends { user: { defaultProfileId: string | null }; profiles: Array<{ id: string }> }>(me: M, decision: TeamProfileDecision | null): M & { teamNoAccess?: TeamNoAccessRow[] } {
  if (!decision) return me;
  const { hide } = decision;
  const profiles = hide.size === 0 ? me.profiles : me.profiles.filter((p) => !hide.has(p.id));
  const user = me.user.defaultProfileId && hide.has(me.user.defaultProfileId) ? { ...me.user, defaultProfileId: null } : me.user;
  return { ...me, user, profiles, ...(decision.noAccess.length > 0 ? { teamNoAccess: decision.noAccess } : {}) };
}
