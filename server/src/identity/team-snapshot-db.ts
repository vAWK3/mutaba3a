import { PrismaClient } from '@prisma/client';
import { bool, guarded, iso, str, type Reader } from '../scripts/census/core.js';
import { QUERIES } from '../scripts/census/mtb3a.js';
import type { TeamSource } from './team-client.js';
import type { TeamSnapshot } from './team-reconciler.js';

/**
 * BAR-78: what the reconciler reads from MTB3A's database, inside a READ ONLY transaction and through the census's SELECT
 * gate. Only the tables the plan needs (profiles, memberships, live invitations, Identity links, user ids and what was
 * mirrored before); no person's details. The names of businesses are read only with TEAM_NAMES (MUT-2722), by a query of their
 * own: the census's file must not gain them, and a personal profile's name is a person's.
 */
const MEMBERSHIPS_SINCE = `SELECT m."userId", m."organizationId", m."role"::text AS "role", m."createdAt" FROM "memberships" m`;
const TEAMS = `SELECT "organizationId", "source", "mirroredMemberIds" FROM "business_teams"`;
const NAMES = `SELECT "id", "name" FROM "organizations" WHERE "profileType"::text = 'BUSINESS' OR ("profileType" IS NULL AND "personalOwnerUserId" IS NULL)`;
const USERS = `SELECT "id" FROM "users"`;
const LINKS = `SELECT "userId", "uid" FROM "barmajiyat_identities"`;

export async function readTeamSnapshot(reader: Reader, options: { names?: boolean } = {}): Promise<TeamSnapshot> {
  const db = guarded(reader);
  const [orgs, memberships, invitations, links, teams, users] = await Promise.all([db.rows(QUERIES.orgs), db.rows(MEMBERSHIPS_SINCE), db.rows(QUERIES.invitations), db.rows(LINKS), db.rows(TEAMS), db.rows(USERS)]);
  const names = options.names ? await db.rows(NAMES) : null;
  return {
    ...(names ? { names: new Map(names.map((r) => [str(r.id), str(r.name)])) } : {}),
    census: {
      orgs: orgs.map((r) => ({
        organizationId: str(r.id), profileType: r.profileType == null ? null : str(r.profileType), ownerUserId: r.ownerUserId == null ? null : str(r.ownerUserId),
        firmOwnerUserId: r.firmOwnerUserId == null ? null : str(r.firmOwnerUserId), personalOwnerUserId: r.personalOwnerUserId == null ? null : str(r.personalOwnerUserId), memberSynced: bool(r.memberSynced), firmEnabled: bool(r.firmEnabled),
      })),
      memberships: memberships.map((r) => ({ userId: str(r.userId), organizationId: str(r.organizationId), role: str(r.role) })),
      invitations: invitations.map((r) => ({ organizationId: str(r.organizationId), email: str(r.email).normalize('NFKC').trim().toLowerCase(), role: str(r.role), expiresAt: iso(r.expiresAt) })),
    },
    uids: new Map(links.map((r) => [str(r.userId), str(r.uid)])),
    teams: new Map(teams.map((r) => [str(r.organizationId), { source: str(r.source) as TeamSource, mirroredMemberIds: (r.mirroredMemberIds as string[] | null) ?? [] }])),
    userIds: new Set(users.map((r) => str(r.id))),
    memberSince: new Map(memberships.flatMap((r) => (r.createdAt instanceof Date ? [[`${str(r.organizationId)}:${str(r.userId)}`, r.createdAt] as const] : []))),
  };
}

/** One small client of its own, created on the first run (the API's store keeps its own pool). */
export function prismaTeamSnapshotLoader(databaseUrl: string, options: { names?: boolean } = {}): () => Promise<TeamSnapshot> {
  let db: PrismaClient | null = null;
  return async () => {
    db ??= new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    return db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return readTeamSnapshot({ rows: (sql) => tx.$queryRawUnsafe<Array<Record<string, unknown>>>(sql) }, options);
    });
  };
}
