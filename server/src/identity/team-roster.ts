import type { Logger } from '../logger.js';
import type { BarmajiyatIdentityRepository, BusinessTeamRepository, UserRepository } from '../repositories/ports.js';
import type { TeamClient, TeamMembership } from './team-client.js';
import type { TeamMembershipChecker } from './team-membership.js';

/**
 * MUT-1893 (ADR-837): who is on a business's team in the Team service, so its owner can give somebody there an MTB3A
 * role. The team says who belongs; MTB3A alone says what they may do here, so this only reads. Callers have already
 * authorized the owner. A business whose team MTB3A keeps itself (MIRROR, LEGACY) has no such list: its members are all.
 */
export interface TeamPerson {
  /** Null until they have signed in to MTB3A. */
  userId: string | null;
  /** Their Barmajiyat name, read only for somebody with no MTB3A account; null when it isn't known. */
  name: string | null;
}

export type TeamStanding = 'active' | 'not_on_team' | 'unavailable';

export interface TeamRoster {
  /** The people on the team now; null when the Team service doesn't own this business's team, or doesn't answer. */
  people(organizationId: string, actingUserId: string): Promise<TeamPerson[] | null>;
  /** Whether this MTB3A person is on the team, asked now and never from the cache. */
  standing(organizationId: string, userId: string): Promise<TeamStanding>;
  /** MUT-2856: whose team row this is here (their Barmajiyat uid, or their MTB3A id until they link one); null for nobody's. */
  userIdOf(uid: string): Promise<string | null>;
  /** MUT-2856: whether they were removed from the team and added again after `since`, so what they held here ended (MUT-2781). Throws when the team doesn't answer. */
  rejoinedAfter(organizationId: string, userId: string, since: Date): Promise<boolean>;
  /** MUT-2856: `standing` by Barmajiyat account, for somebody who may have no MTB3A account yet. */
  standingOfUid(organizationId: string, uid: string): Promise<TeamStanding>;
  /** After a role is given: what was last read about the person is asked again. */
  forget(organizationId: string, userId: string): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function createTeamRoster(options: {
  client: Pick<TeamClient, 'state' | 'memberOf' | 'namesOf'>;
  teams: Pick<BusinessTeamRepository, 'listTeamSourced'>;
  identities: Pick<BarmajiyatIdentityRepository, 'findByUid' | 'findByUser'>;
  users: Pick<UserRepository, 'getById'>;
  checker: Pick<TeamMembershipChecker, 'forget'>;
  logger: Pick<Logger, 'warn'>;
}): TeamRoster {
  const { client, teams, identities, users, checker, logger } = options;
  const noAnswer = (error: unknown, message: string) => logger.warn({ error: error instanceof Error ? error.message : String(error) }, message);
  const teamOwned = async (organizationId: string) => (await teams.listTeamSourced()).includes(organizationId);

  /** A person's row is under their Barmajiyat uid, or under their MTB3A user id until they link one (team-access.ts). */
  const userOf = async (id: string): Promise<string | null> => {
    const link = await identities.findByUid(id);
    if (link) return link.userId;
    return UUID.test(id) && (await users.getById(id)) ? id : null;
  };

  const namesFor = async (actingUserId: string, uids: string[]): Promise<ReadonlyMap<string, string>> => {
    const acting = uids.length > 0 ? await identities.findByUser(actingUserId) : null;
    if (!acting) return new Map();
    try {
      return await client.namesOf(acting.uid, uids);
    } catch (error) {
      noAnswer(error, 'team service did not answer the names of a team');
      return new Map();
    }
  };

  return {
    async people(organizationId, actingUserId) {
      if (!(await teamOwned(organizationId))) return null;
      let members: Array<{ id: string; active: boolean }>;
      try {
        const state = await client.state(organizationId);
        if (!state || state.source !== 'TEAM') return null;
        members = state.members.map((m) => ({ id: m.id, active: m.status === 'ACTIVE' }));
      } catch (error) {
        noAnswer(error, 'team service did not answer who is on a team');
        return null;
      }
      const rows = await Promise.all(members.map(async (m) => ({ ...m, userId: await userOf(m.id) })));
      // Two rows of one person (before and after they linked) are one: the Barmajiyat row decides, as in `standing`.
      const linked = new Set(rows.filter((r) => r.userId && r.userId !== r.id).map((r) => r.userId));
      const active = rows.filter((r) => r.active && !(r.userId === r.id && linked.has(r.userId)));
      const names = await namesFor(actingUserId, active.filter((r) => r.userId === null).map((r) => r.id));
      return active.map(({ id, userId }) => ({ userId, name: userId ? null : (names.get(id) ?? null) }));
    },
    async standing(organizationId, userId) {
      if (!(await teamOwned(organizationId))) return 'not_on_team';
      try {
        const link = await identities.findByUser(userId);
        let row: TeamMembership | null = await client.memberOf(organizationId, link?.uid ?? userId);
        if (link && !row) row = await client.memberOf(organizationId, userId);
        return row?.source === 'TEAM' && row.status === 'ACTIVE' ? 'active' : 'not_on_team';
      } catch (error) {
        noAnswer(error, 'team service did not answer whether a person is on a team');
        return 'unavailable';
      }
    },
    userIdOf: userOf,
    async rejoinedAfter(organizationId, userId, since) {
      const link = await identities.findByUser(userId);
      let row = await client.memberOf(organizationId, link?.uid ?? userId);
      if (link && !row) row = await client.memberOf(organizationId, userId);
      return Boolean(row?.rejoined && since.getTime() < Date.parse(row.rejoined.at));
    },
    async standingOfUid(organizationId, uid) {
      if (!(await teamOwned(organizationId))) return 'not_on_team';
      try {
        const row = await client.memberOf(organizationId, uid);
        return row?.source === 'TEAM' && row.status === 'ACTIVE' ? 'active' : 'not_on_team';
      } catch (error) {
        noAnswer(error, 'team service did not answer whether a person is on a team');
        return 'unavailable';
      }
    },
    async forget(organizationId, userId) {
      const link = await identities.findByUser(userId);
      await Promise.all([...new Set([link?.uid ?? userId, userId])].map((id) => checker.forget(organizationId, id)));
    },
  };
}
