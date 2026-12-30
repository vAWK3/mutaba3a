import type { PrismaClient } from '@prisma/client';
import type { BusinessTeamRecord, BusinessTeamRepository } from './ports.js';

/** BAR-46: the team records on Postgres. The backfill CLI uses it with a client of its own. */
export function prismaBusinessTeams(prisma: () => Pick<PrismaClient, 'businessTeam' | '$executeRaw'>): BusinessTeamRepository {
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
  };
}
