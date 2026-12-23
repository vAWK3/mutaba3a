import { Prisma, type PrismaClient, type ProfileEntitlement } from '@prisma/client';
import { recordPartnerEvents } from './prisma-partner-events.js';
import { auditRows, lockOrganization } from './prisma.js';
import type { EntitlementRepository } from '../platform/entitlements/records.js';
import { sameTerms, type ProfileEntitlementRecord } from '../platform/entitlements/resolve.js';

const toRecord = (row: ProfileEntitlement): ProfileEntitlementRecord => ({ ...row, limits: row.limits as ProfileEntitlementRecord['limits'], source: row.source as ProfileEntitlementRecord['source'] });

/** MUT-1751: the stored entitlements and each profile's version on Postgres. */
export function prismaEntitlements(db: () => PrismaClient): EntitlementRepository {
  return {
    liveRows: async (organizationId) => (await db().profileEntitlement.findMany({ where: { organizationId, revokedAt: null }, orderBy: { createdAt: 'asc' } })).map(toRecord),
    observe: async ({ organizationId, digest, at }) => {
      const known = await db().entitlementVersion.findUnique({ where: { organizationId } });
      if (known?.digest === digest) return { version: known.version, changed: false };
      // Two readers of one change move it once: the second finds its own digest already kept.
      const moved = await db().$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<Array<{ version: number }>>`
        INSERT INTO "entitlement_versions" ("organizationId", "version", "digest", "changedAt")
        VALUES (${organizationId}::uuid, 1, ${digest}, ${at})
        ON CONFLICT ("organizationId") DO UPDATE
          SET "version" = "entitlement_versions"."version" + 1, "digest" = EXCLUDED."digest", "changedAt" = EXCLUDED."changedAt"
          WHERE "entitlement_versions"."digest" <> EXCLUDED."digest"
        RETURNING "version"`;
        // MUT-1783: the apps are told in the same transaction, or the version has not moved.
        if (row) await recordPartnerEvents(tx, { organizationId, type: 'entitlements.changed', version: Number(row.version), at });
        return row;
      });
      if (moved) return { version: Number(moved.version), changed: true };
      const kept = await db().entitlementVersion.findUniqueOrThrow({ where: { organizationId } });
      return { version: kept.version, changed: false };
    },
    // Under the profile's lock: two grants of one item at once leave one row standing.
    grant: ({ row, audit }) =>
      db().$transaction(async (tx) => {
        await lockOrganization(tx, row.organizationId);
        const standing = await tx.profileEntitlement.findFirst({ where: { organizationId: row.organizationId, key: row.key, source: row.source, sourceProvider: row.sourceProvider, revokedAt: null } });
        if (standing && sameTerms(toRecord(standing), row)) return { row: toRecord(standing), changed: false };
        if (standing) await tx.profileEntitlement.update({ where: { id: standing.id }, data: { revokedAt: row.createdAt } });
        const created = await tx.profileEntitlement.create({ data: { ...row, limits: row.limits ? { ...row.limits } : Prisma.DbNull } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], row.createdAt) });
        return { row: toRecord(created), changed: true };
      }),
    end: ({ organizationId, key, source, sourceProvider, at, audit }) =>
      db().$transaction(async (tx) => {
        await lockOrganization(tx, organizationId);
        const standing = await tx.profileEntitlement.findFirst({ where: { organizationId, key, source, sourceProvider, revokedAt: null }, select: { id: true } });
        if (!standing) return false;
        await tx.profileEntitlement.update({ where: { id: standing.id }, data: { revokedAt: at } });
        const events = audit(standing.id);
        if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
        return true;
      }),
  };
}
