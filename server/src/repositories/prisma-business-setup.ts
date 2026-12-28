import type { PrismaClient } from '@prisma/client';
import type { BusinessSetupRepository } from './ports.js';

/** MUT-2505: the setup's records on Postgres. */
export function prismaBusinessSetup(prisma: () => PrismaClient): BusinessSetupRepository {
  return {
    // One statement: the insert wins a free business, the update wins a lease past its time, else no row.
    takeWriteLease: async ({ organizationId, holder, at, until }) => {
      const taken = await prisma().$executeRaw`
        INSERT INTO "setup_write_leases" ("organizationId", "holder", "until")
        VALUES (${organizationId}::uuid, ${holder}, ${until})
        ON CONFLICT ("organizationId") DO UPDATE SET "holder" = EXCLUDED."holder", "until" = EXCLUDED."until"
        WHERE "setup_write_leases"."until" <= ${at}`;
      return taken > 0;
    },
    releaseWriteLease: async ({ organizationId, holder }) => {
      await prisma().setupWriteLease.deleteMany({ where: { organizationId, holder } });
    },
    listPeopleEditors: async (organizationId, provider) => (await prisma().setupPeopleEditor.findMany({ where: { organizationId, provider }, orderBy: { uid: 'asc' }, select: { uid: true } })).map((r) => r.uid),
    peopleEditorApps: async (organizationId, uid) => (await prisma().setupPeopleEditor.findMany({ where: { organizationId, uid }, select: { provider: true } })).map((r) => r.provider),
    addPeopleEditor: async ({ organizationId, provider, uid, at }) => {
      await prisma().setupPeopleEditor.createMany({ data: [{ organizationId, provider, uid, createdAt: at }], skipDuplicates: true });
    },
    removePeopleEditor: async ({ organizationId, provider, uid }) => {
      await prisma().setupPeopleEditor.deleteMany({ where: { organizationId, provider, uid } });
    },
  };
}
