import type { Prisma, PrismaClient } from '@prisma/client';
import { EVENT_PROVIDERS, eventAudience } from '../platform/partner-apps.js';
import type { DueWebhook } from '../platform/webhooks/records.js';
import type { IntegrationProvider, PartnerEventRecord, PartnerEventRepository, PartnerEventType, PushedEventRecord } from './ports.js';
import { auditRows } from './prisma.js';

/**
 * MUT-1970 (ADR-557): the business identity's version and the partner outbox on Postgres. Raw SQL on plain tables (no
 * foreign keys), so every writer records its events inside its own transaction: the change and the events, or neither.
 * MUT-1783: an event of a connection with a registered address is also queued for sending (`nextAttemptAt`).
 */

/** Records one event per CONNECTED app of the profile the type is for (eventAudience), or for the one app named. */
export async function recordPartnerEvents(tx: Pick<Prisma.TransactionClient, '$executeRaw'>, event: { organizationId: string; type: PartnerEventType; version: number; entityId?: string | null; provider?: IntegrationProvider; at: Date }): Promise<void> {
  const only = event.provider ?? null;
  await tx.$executeRaw`
    INSERT INTO "partner_events" ("provider", "integrationId", "organizationId", "type", "version", "entityId", "createdAt", "queuedAt", "nextAttemptAt")
    SELECT "provider", "id", "organizationId", ${event.type}, ${event.version}, ${event.entityId ?? null}::uuid, ${event.at},
      CASE WHEN "webhookUrl" IS NULL THEN NULL ELSE ${event.at}::timestamp END, CASE WHEN "webhookUrl" IS NULL THEN NULL ELSE ${event.at}::timestamp END
    FROM "integrations"
    WHERE "organizationId" = ${event.organizationId}::uuid AND "status" = 'CONNECTED' AND "provider"::text = ANY(${[...eventAudience(event.type)]}::text[]) AND (${only}::text IS NULL OR "provider"::text = ${only}::text)`;
}

/** Moves the profile's business identity version by one and records the change for each CONNECTED partner app. */
export async function businessIdentityChanged(tx: Prisma.TransactionClient, organizationId: string, at: Date): Promise<number> {
  const [row] = await tx.$queryRaw<Array<{ version: number }>>`
    INSERT INTO "business_identity_versions" ("organizationId", "version", "updatedAt")
    VALUES (${organizationId}::uuid, 1, ${at})
    ON CONFLICT ("organizationId") DO UPDATE SET "version" = "business_identity_versions"."version" + 1, "updatedAt" = EXCLUDED."updatedAt"
    RETURNING "version"`;
  const version = Number(row!.version);
  await recordPartnerEvents(tx, { organizationId, type: 'business_identity.changed', version, at });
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
  attempts: number;
  queuedAt: Date | null;
  nextAttemptAt: Date | null;
  deadAt: Date | null;
  lastStatus: number | null;
  lastError: string | null;
}

const toRecord = (r: EventRow): PartnerEventRecord => ({ seq: Number(r.seq), provider: r.provider, integrationId: r.integrationId, organizationId: r.organizationId, type: r.type as PartnerEventRecord['type'], version: Number(r.version), entityId: r.entityId ?? null, createdAt: r.createdAt, deliveredAt: r.deliveredAt });
const toPushed = (r: EventRow): PushedEventRecord => ({ ...toRecord(r), attempts: Number(r.attempts), queuedAt: r.queuedAt, nextAttemptAt: r.nextAttemptAt, deadAt: r.deadAt, lastStatus: r.lastStatus, lastError: r.lastError });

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
        WHERE e."deliveredAt" IS NULL AND e."createdAt" < ${before} AND e."type" NOT LIKE 'employee.%'
        GROUP BY e."provider"`;
      const out = Object.fromEntries(EVENT_PROVIDERS.map((p) => [p, 0])) as Record<IntegrationProvider, number>;
      for (const r of rows) out[r.provider] = Number(r.n);
      return out;
    },

    entityChanged: (organizationId, type, entityId, version, at) => recordPartnerEvents(db(), { organizationId, type, version, entityId, provider: 'MALAFAT', at }),
    moneySetupChanged: (organizationId, at) => recordPartnerEvents(db(), { organizationId, type: 'money_setup.changed', version: Math.floor(at.getTime() / 1000), at }),

    connectedProfiles: async () => (await db().integration.findMany({ where: { status: 'CONNECTED' }, distinct: ['organizationId'], select: { organizationId: true }, orderBy: { organizationId: 'asc' } })).map((r) => r.organizationId),

    registerWebhook: ({ integrationId, url, secret, previousUntil, at, audit }) =>
      db().$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ organizationId: string; status: string; webhookSecret: string | null }>>`SELECT "organizationId", "status"::text AS "status", "webhookSecret" FROM "integrations" WHERE "id" = ${integrationId}::uuid FOR UPDATE`;
        if (!locked) return { kind: 'not_found' as const };
        if (locked.status !== 'CONNECTED') return { kind: 'not_connected' as const };
        await tx.integration.update({ where: { id: integrationId }, data: { webhookUrl: url, webhookSecret: secret, webhookPreviousSecret: locked.webhookSecret, webhookPreviousUntil: locked.webhookSecret ? previousUntil : null } });
        await tx.auditEvent.createMany({ data: auditRows(audit.map((e) => ({ ...e, organizationId: locked.organizationId })), at) });
        return { kind: 'registered' as const, replaced: locked.webhookSecret !== null };
      }),

    removeWebhook: ({ integrationId, at, audit }) =>
      db().$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ organizationId: string; webhookUrl: string | null }>>`SELECT "organizationId", "webhookUrl" FROM "integrations" WHERE "id" = ${integrationId}::uuid FOR UPDATE`;
        if (!locked) return false;
        if (locked.webhookUrl === null) return true;
        await tx.integration.update({ where: { id: integrationId }, data: { webhookUrl: null, webhookSecret: null, webhookPreviousSecret: null, webhookPreviousUntil: null } });
        await tx.$executeRaw`UPDATE "partner_events" SET "nextAttemptAt" = NULL WHERE "integrationId" = ${integrationId}::uuid AND "nextAttemptAt" IS NOT NULL`;
        await tx.auditEvent.createMany({ data: auditRows(audit.map((e) => ({ ...e, organizationId: locked.organizationId })), at) });
        return true;
      }),

    claimDue: async ({ at, leaseUntil, limit, organizationId = null }) => {
      // An ended connection hears nothing more; what was waiting for it is kept, given up.
      await db().$executeRaw`
        UPDATE "partner_events" e SET "deadAt" = ${at}, "nextAttemptAt" = NULL, "lastError" = 'disconnected'
        WHERE e."nextAttemptAt" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "integrations" i WHERE i."id" = e."integrationId" AND i."status" = 'CONNECTED')`;
      // Leased, not held: the sending happens outside any transaction. SKIP LOCKED: two runs take different events.
      const rows = await db().$queryRaw<Array<EventRow & Pick<DueWebhook, 'webhookUrl' | 'webhookSecret' | 'webhookPreviousSecret' | 'webhookPreviousUntil'>>>`
        UPDATE "partner_events" e SET "attempts" = e."attempts" + 1, "nextAttemptAt" = ${leaseUntil}
        FROM "integrations" i
        WHERE i."id" = e."integrationId" AND e."seq" IN (
          SELECT d."seq" FROM "partner_events" d JOIN "integrations" j ON j."id" = d."integrationId" AND j."webhookUrl" IS NOT NULL AND j."webhookSecret" IS NOT NULL
          WHERE d."nextAttemptAt" <= ${at} AND d."deliveredAt" IS NULL AND (${organizationId}::text IS NULL OR d."organizationId"::text = ${organizationId}::text)
          ORDER BY d."seq" LIMIT ${limit} FOR UPDATE OF d SKIP LOCKED)
        RETURNING e.*, i."webhookUrl", i."webhookSecret", i."webhookPreviousSecret", i."webhookPreviousUntil"`;
      return rows
        .map((r) => ({ ...toPushed(r), queuedAt: r.queuedAt ?? r.createdAt, webhookUrl: r.webhookUrl, webhookSecret: r.webhookSecret, webhookPreviousSecret: r.webhookPreviousSecret, webhookPreviousUntil: r.webhookPreviousUntil }))
        .sort((a, b) => a.seq - b.seq);
    },

    pushed: async ({ seq, at, status }) => {
      await db().$executeRaw`UPDATE "partner_events" SET "deliveredAt" = COALESCE("deliveredAt", ${at}), "nextAttemptAt" = NULL, "lastStatus" = ${status}, "lastError" = NULL WHERE "seq" = ${seq}`;
    },

    pushFailed: async ({ seq, at, status, error, nextAttemptAt }) => {
      // Read through the feed or unregistered meanwhile: nothing is queued again.
      await db().$executeRaw`
        UPDATE "partner_events" SET "lastStatus" = ${status}::int, "lastError" = ${error.slice(0, 200)}, "nextAttemptAt" = ${nextAttemptAt}::timestamp, "deadAt" = CASE WHEN ${nextAttemptAt}::timestamp IS NULL THEN ${at}::timestamp ELSE NULL END
        WHERE "seq" = ${seq} AND "deliveredAt" IS NULL AND "nextAttemptAt" IS NOT NULL`;
    },

    pushList: async (integrationId, state, limit) => {
      const rows =
        state === 'dead'
          ? await db().$queryRaw<EventRow[]>`SELECT * FROM "partner_events" WHERE "integrationId" = ${integrationId}::uuid AND "deadAt" IS NOT NULL AND "deliveredAt" IS NULL ORDER BY "seq" DESC LIMIT ${limit}`
          : await db().$queryRaw<EventRow[]>`SELECT * FROM "partner_events" WHERE "integrationId" = ${integrationId}::uuid AND "nextAttemptAt" IS NOT NULL AND "deliveredAt" IS NULL ORDER BY "seq" DESC LIMIT ${limit}`;
      return rows.map(toPushed);
    },

    pushAgain: async ({ integrationId, seq, at }) => {
      const [row] = await db().$queryRaw<Array<{ deliveredAt: Date | null; webhookUrl: string | null }>>`
        SELECT e."deliveredAt", i."webhookUrl" FROM "partner_events" e JOIN "integrations" i ON i."id" = e."integrationId" WHERE e."seq" = ${seq} AND e."integrationId" = ${integrationId}::uuid`;
      if (!row) return 'not_found';
      if (row.deliveredAt) return 'delivered';
      if (!row.webhookUrl) return 'no_webhook';
      await db().$executeRaw`UPDATE "partner_events" SET "attempts" = 0, "queuedAt" = ${at}, "nextAttemptAt" = ${at}, "deadAt" = NULL WHERE "seq" = ${seq} AND "deliveredAt" IS NULL`;
      return 'queued';
    },
  };
}
