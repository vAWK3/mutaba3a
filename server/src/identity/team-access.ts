import type { Context } from 'hono';
import { tryGetContext } from 'hono/context-storage';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { BarmajiyatIdentityRepository, BusinessTeamRepository, LedgerStore } from '../repositories/ports.js';
import type { TeamMembershipChecker } from './team-membership.js';

/**
 * MUT-1893 (access part; ADR-711 d10): a person the team removed from a business whose source is TEAM is refused on their
 * next request, within a minute, whatever kind of session they hold. Off (TEAM_ACCESS) nothing here runs.
 *
 *  - Which businesses are TEAM is MTB3A's own record (`business_teams`, written by the reconciler job), so a MIRROR or
 *    LEGACY business is never asked about (BAR-46 AC4). A change of source counts once that job has seen it.
 *  - The team may only take access away: it is asked after MTB3A's own membership is found, never instead of it. A person
 *    with no MTB3A role still has none.
 *  - A person's row is under their linked Identity uid, or under their MTB3A user id until they link one.
 *  - Freshness (60 s) and the outage grace (600 s from the last ACTIVE answer) are the checker's.
 */
export type AccessVerdict = 'allowed' | 'removed' | 'unavailable';
export interface TeamAccessGate {
  /** `memberSince`: when MTB3A's membership was made, asked only when the team says the person joined again (MUT-2781). */
  verdict(userId: string, organizationId: string, memberSince?: () => Promise<Date | null>): Promise<AccessVerdict>;
}

/** How long this process keeps the list of TEAM businesses. */
export const TEAM_SOURCES_FRESH_MS = 15_000;

export function createTeamAccessGate(options: {
  teams: Pick<BusinessTeamRepository, 'listTeamSourced'>;
  identities: Pick<BarmajiyatIdentityRepository, 'findByUser'>;
  checker: Pick<TeamMembershipChecker, 'check'>;
  now?: () => number;
}): TeamAccessGate {
  const { teams, identities, checker } = options;
  const clock = options.now ?? Date.now;
  let sources: { ids: Promise<ReadonlySet<string>>; at: number } | null = null;

  const teamSourced = (): Promise<ReadonlySet<string>> => {
    if (!sources || clock() - sources.at >= TEAM_SOURCES_FRESH_MS) {
      const mine = { ids: teams.listTeamSourced().then((ids) => new Set(ids)), at: clock() };
      sources = mine;
      // A failed read is not kept: the next request reads again.
      mine.ids.catch(() => { if (sources === mine) sources = null; });
    }
    return sources.ids;
  };

  return {
    async verdict(userId, organizationId, memberSince) {
      if (!(await teamSourced()).has(organizationId)) return 'allowed';
      const link = await identities.findByUser(userId);
      let check = await checker.check(organizationId, link?.uid ?? userId);
      if (link && check.verdict === 'UNKNOWN') check = await checker.check(organizationId, userId);
      if (check.verdict === 'UNAVAILABLE') return 'unavailable';
      // Handed back to MTB3A since the job last looked: MTB3A's own membership decides.
      if (check.source === 'MIRROR') return 'allowed';
      if (check.verdict !== 'ACTIVE') return 'removed';
      // MUT-2781 (ADR-834): a role MTB3A held from before the person was removed and added again doesn't come back.
      if (check.rejoinedAt && memberSince) {
        const since = await memberSince();
        if (since && since.getTime() < Date.parse(check.rejoinedAt)) return 'removed';
      }
      return 'allowed';
    },
  };
}

/** The operator, the jobs and the billing engine act on MTB3A's own records, and closing an account ends all of a person's. */
const OWN_RECORDS = /^\/(admin|jobs|engine|v1\/operator|v1\/me\/closure)(\/|$)/;

/**
 * The store the app runs on, with the gate in front of the reads that say a person belongs to a business. It sits here and
 * not in one middleware because some ninety places ask (the profile header, a profile named in a path, a connected agent, a
 * paired device, a download, an office's client): they all ask the store. Outside a request nothing is gated.
 */
export function withTeamAccess(store: LedgerStore, gate: TeamAccessGate): LedgerStore {
  const asked = new WeakMap<Context, Map<string, Promise<AccessVerdict>>>();
  const requestOf = (): Context<AppEnv> | null => {
    const c = tryGetContext<AppEnv>();
    return c && !OWN_RECORDS.test(c.req.path) ? c : null;
  };
  /** One answer per person and business for a whole request. */
  const verdictIn = (c: Context, userId: string, organizationId: string): Promise<AccessVerdict> => {
    const known = asked.get(c) ?? new Map<string, Promise<AccessVerdict>>();
    asked.set(c, known);
    const key = `${userId}:${organizationId}`;
    const verdict = known.get(key) ?? gate.verdict(userId, organizationId, async () => (await store.memberships.find(userId, organizationId))?.createdAt ?? null);
    known.set(key, verdict);
    return verdict;
  };
  /** Whether what MTB3A holds stands. No answer from the team is a 503 to the person asking, and says nothing about others. */
  const stands = async (c: Context<AppEnv>, userId: string, organizationId: string): Promise<boolean> => {
    const verdict = await verdictIn(c, userId, organizationId);
    if (verdict !== 'unavailable') return verdict === 'allowed';
    const asking = c.get('identity')?.user.id ?? c.get('agent')?.user.id ?? userId;
    if (asking !== userId) return true;
    throw new ApiError('SERVICE_UNAVAILABLE', 'Your access to this business could not be checked; try again shortly');
  };

  const { memberships, accountantGrants } = store;
  const gatedMemberships: Pick<LedgerStore['memberships'], 'find' | 'listByUser'> = {
    find: async (userId, organizationId) => {
      const membership = await memberships.find(userId, organizationId);
      const c = requestOf();
      return membership && c && !(await stands(c, userId, organizationId)) ? null : membership;
    },
    listByUser: async (userId) => {
      const rows = await memberships.listByUser(userId);
      const c = requestOf();
      if (!c) return rows;
      // A list leaves out what can't be confirmed: the person's other businesses still open.
      const verdicts = await Promise.all(rows.map((m) => verdictIn(c, userId, m.organizationId)));
      return rows.filter((_, i) => verdicts[i] === 'allowed');
    },
  };
  // An office's staff reach its clients through their membership of the office, read inside these two.
  const gatedGrants: Pick<LedgerStore['accountantGrants'], 'findActiveViaOffice' | 'officeMembershipOf'> = {
    findActiveViaOffice: async (userId, organizationId) => {
      const via = await accountantGrants.findActiveViaOffice(userId, organizationId);
      const c = requestOf();
      return via?.grant.officeOrganizationId && c && !(await stands(c, userId, via.grant.officeOrganizationId)) ? null : via;
    },
    officeMembershipOf: async (userId) => {
      const seat = await accountantGrants.officeMembershipOf(userId);
      const c = requestOf();
      return seat && c && (await verdictIn(c, userId, seat.officeId)) !== 'allowed' ? null : seat;
    },
  };

  const over = <T extends object>(target: T, methods: Partial<T>): T =>
    new Proxy(target, {
      get(from, prop) {
        const own = Object.hasOwn(methods, prop) ? methods[prop as keyof T] : undefined;
        if (own !== undefined) return own;
        const value: unknown = Reflect.get(from, prop, from);
        return typeof value === 'function' ? value.bind(from) : value;
      },
    });
  return over(store, { memberships: over(memberships, gatedMemberships), accountantGrants: over(accountantGrants, gatedGrants) } as Partial<LedgerStore>);
}
