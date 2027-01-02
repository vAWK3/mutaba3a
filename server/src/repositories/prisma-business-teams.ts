import { Prisma, type PrismaClient } from '@prisma/client';
import type { BusinessTeamRecord, BusinessTeamRepository, TeamDetailsCarry } from './ports.js';

/** BAR-46: the team records on Postgres. The backfill CLI uses it with a client of its own. */
export function prismaBusinessTeams(prisma: () => Pick<PrismaClient, 'businessTeam' | 'teamDetailsCarry' | '$executeRaw' | '$queryRaw'>): BusinessTeamRepository {
  return {
    get: async (organizationId) => {
      const row = await prisma().businessTeam.findUnique({ where: { organizationId } });
      return row && { ...row, source: row.source as BusinessTeamRecord['source'] };
    },
    listTeamSourced: async () =>
      (await prisma().businessTeam.findMany({ where: { source: 'TEAM' }, select: { organizationId: true }, orderBy: { organizationId: 'asc' } })).map((r) => r.organizationId),
    record: async ({ organizationId, source, mirroredMemberIds, at }) => {
      const data = { source, mirroredMemberIds: [...mirroredMemberIds], updatedAt: at };
      await prisma().businessTeam.upsert({ where: { organizationId }, create: { organizationId, ...data }, update: data });
    },
    addMirrored: async ({ organizationId, memberIds, at }) =>
      (await prisma().$executeRaw`
        UPDATE business_teams
        SET "mirroredMemberIds" = ARRAY(SELECT DISTINCT unnest("mirroredMemberIds" || ${[...memberIds]}::varchar[]) AS id ORDER BY id), "updatedAt" = ${at}
        WHERE "organizationId" = ${organizationId}::uuid AND source::text = 'MIRROR'`) > 0,
    pendingDetails: async (organizationIds) =>
      organizationIds.length === 0 ? [] : (await prisma().teamDetailsCarry.findMany({ where: { organizationId: { in: [...organizationIds] } }, select: { organizationId: true }, orderBy: { organizationId: 'asc' } })).map((r) => r.organizationId),
    claimDetails: async ({ organizationId, at, until }) => {
      const [row] = await prisma().$queryRaw<TeamDetailsCarry[]>`
        UPDATE "team_details_carries" SET "claimedUntil" = ${until}
        WHERE "organizationId" = ${organizationId}::uuid AND ("claimedUntil" IS NULL OR "claimedUntil" <= ${at})
        RETURNING "savedAs", "fields", "identityVersion", "refused", "supplied"`;
      // Null until the first save.
      return row ? { ...row, supplied: row.supplied ?? {} } : null;
    },
    noteDetails: async ({ organizationId, savedAs, fields, identityVersion, refused, supplied, at }) => {
      await prisma().teamDetailsCarry.updateMany({ where: { organizationId }, data: { savedAs, fields: { set: [...fields] }, identityVersion, refused: refused ?? Prisma.DbNull, supplied, updatedAt: at } });
    },
    releaseDetails: async (organizationId) => {
      await prisma().teamDetailsCarry.updateMany({ where: { organizationId }, data: { claimedUntil: null } });
    },
    endDetails: async (organizationId) => {
      await prisma().teamDetailsCarry.deleteMany({ where: { organizationId } });
    },
  };
}
