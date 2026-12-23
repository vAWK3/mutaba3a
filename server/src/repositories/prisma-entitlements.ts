import type { PrismaClient, ProfileEntitlement } from '@prisma/client';
import type { EntitlementRepository } from '../platform/entitlements/records.js';
import type { ProfileEntitlementRecord } from '../platform/entitlements/resolve.js';

const toRecord = (row: ProfileEntitlement): ProfileEntitlementRecord => ({ ...row, limits: row.limits as ProfileEntitlementRecord['limits'], source: row.source as ProfileEntitlementRecord['source'] });

/** MUT-1751: the stored entitlements and each profile's version on Postgres. */
export function prismaEntitlements(db: () => PrismaClient): EntitlementRepository {
  return {
    liveRows: async (organizationId) => (await db().profileEntitlement.findMany({ where: { organizationId, revokedAt: null }, orderBy: { createdAt: 'asc' } })).map(toRecord),
    observe: async ({ organizationId, digest, at }) => {
      const known = await db().entitlementVersion.findUnique({ where: { organizationId } });
      if (known?.digest === digest) return { version: known.version, changed: false };
      // Two readers of one change move it once: the second finds its own digest already kept.
      const [moved] = await db().$queryRaw<Array<{ version: number }>>`
        INSERT INTO "entitlement_versions" ("organizationId", "version", "digest", "changedAt")
        VALUES (${organizationId}::uuid, 1, ${digest}, ${at})
        ON CONFLICT ("organizationId") DO UPDATE
          SET "version" = "entitlement_versions"."version" + 1, "digest" = EXCLUDED."digest", "changedAt" = EXCLUDED."changedAt"
          WHERE "entitlement_versions"."digest" <> EXCLUDED."digest"
        RETURNING "version"`;
      if (moved) return { version: Number(moved.version), changed: known !== null };
      const kept = await db().entitlementVersion.findUniqueOrThrow({ where: { organizationId } });
      return { version: kept.version, changed: false };
    },
  };
}
