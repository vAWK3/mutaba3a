import type { Prisma, PrismaClient } from '@prisma/client';
import { INTEGRATION_PROVIDERS } from '../platform/partner-apps.js';
import type { IntegrationProvider, PartnerEventRecord, PartnerEventRepository } from './ports.js';

/**
 * MUT-1970 (ADR-557): the business identity's version and the partner outbox on Postgres. Raw SQL on two plain tables
 * (no foreign keys), so every writer calls `businessIdentityChanged` inside its own transaction: the version moves and
 * the events are recorded, or neither.
 */
const TYPE = 'business_identity.changed';

/** Moves the profile's business identity version by one and records the change for each CONNECTED partner app. */
export async function businessIdentityChanged(tx: Prisma.TransactionClient, organizationId: string, at: Date): Promise<number> {
  const [row] = await tx.$queryRaw<Array<{ version: number }>>`
    INSERT INTO "business_identity_versions" ("organizationId", "version", "updatedAt")
    VALUES (${organizationId}::uuid, 1, ${at})
    ON CONFLICT ("organizationId") DO UPDATE SET "version" = "business_identity_versions"."version" + 1, "updatedAt" = EXCLUDED."updatedAt"
    RETURNING "version"`;
  const version = Number(row!.version);
  await tx.$executeRaw`
    INSERT INTO "partner_events" ("provider", "integrationId", "organizationId", "type", "version", "createdAt")
    SELECT "provider", "id", "organizationId", ${TYPE}, ${version}, ${at}
    FROM "integrations" WHERE "organizationId" = ${organizationId}::uuid AND "status" = 'CONNECTED'`;
  return version;
}

interface EventRow {
  seq: bigint;
  provider: IntegrationProvider;
  integrationId: string;
  organizationId: string;
  type: string;
  version: number;
  entityId: string | null;
  createdAt: Date;
  deliveredAt: Date | null;
}

const toRecord = (r: EventRow): PartnerEventRecord => ({ seq: Number(r.seq), provider: r.provider, integrationId: r.integrationId, organizationId: r.organizationId, type: r.type as PartnerEventRecord['type'], version: Number(r.version), entityId: r.entityId ?? null, createdAt: r.createdAt, deliveredAt: r.deliveredAt });

export function prismaPartnerEvents(db: () => PrismaClient): PartnerEventRepository {
  return {
    businessIdentityVersion: async (organizationId) => {
      const [row] = await db().$queryRaw<Array<{ version: number }>>`SELECT "version" FROM "business_identity_versions" WHERE "organizationId" = ${organizationId}::uuid`;
      return row ? Number(row.version) : 0;
    },

    feed: async (provider, { afterSeq, limit, at }) => {
      if (afterSeq > 0) await db().$executeRaw`UPDATE "partner_events" SET "deliveredAt" = ${at} WHERE "provider" = ${provider}::"IntegrationProvider" AND "seq" <= ${afterSeq} AND "deliveredAt" IS NULL`;
      const rows = await db().$queryRaw<EventRow[]>`
        SELECT e.* FROM "partner_events" e
        JOIN "integrations" i ON i."id" = e."integrationId" AND i."status" = 'CONNECTED'
        WHERE e."provider" = ${provider}::"IntegrationProvider" AND e."seq" > ${afterSeq}
        ORDER BY e."seq" LIMIT ${limit}`;
      return rows.map(toRecord);
    },

    laggingConnections: async (before) => {
      const rows = await db().$queryRaw<Array<{ provider: IntegrationProvider; n: bigint }>>`
        SELECT e."provider", COUNT(DISTINCT e."integrationId") AS n FROM "partner_events" e
        JOIN "integrations" i ON i."id" = e."integrationId" AND i."status" = 'CONNECTED'
        WHERE e."deliveredAt" IS NULL AND e."createdAt" < ${before}
        GROUP BY e."provider"`;
      const out = Object.fromEntries(INTEGRATION_PROVIDERS.map((p) => [p, 0])) as Record<IntegrationProvider, number>;
      for (const r of rows) out[r.provider] = Number(r.n);
      return out;
    },

    entityChanged: async (organizationId, type, entityId, version, at) => {
      await db().$executeRaw`
        INSERT INTO "partner_events" ("provider", "integrationId", "organizationId", "type", "version", "entityId", "createdAt")
        SELECT "provider", "id", "organizationId", ${type}, ${version}, ${entityId}::uuid, ${at}
        FROM "integrations" WHERE "organizationId" = ${organizationId}::uuid AND "status" = 'CONNECTED' AND "provider" = 'MALAFAT'`;
    },
  };
}
