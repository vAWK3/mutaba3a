import type { Prisma, PrismaClient, SecurityAlert, SecurityIncident } from '@prisma/client';
import type { JsonObject, SecurityAlertKind, SecurityAlertRecord, SecurityIncidentRecord, SecurityIncidentSeverity, SecurityRepository } from './ports.js';

/**
 * MUT-1151 (ADR-420): the attack detector's tables on Postgres. Counters and first-device checks are single statements
 * (INSERT … ON CONFLICT), so parallel sign-ins on several instances count once each and only one of them sees "new".
 */
function toAlert(row: SecurityAlert): SecurityAlertRecord {
  return {
    id: row.id,
    userId: row.userId,
    kind: row.kind as SecurityAlertKind,
    profileId: row.profileId,
    details: (row.details ?? {}) as SecurityAlertRecord['details'],
    createdAt: row.createdAt,
    mailedAt: row.mailedAt,
    seenAt: row.seenAt,
  };
}

function toIncident(row: SecurityIncident): SecurityIncidentRecord {
  return {
    id: row.id,
    kind: row.kind,
    severity: row.severity as SecurityIncidentSeverity,
    dedupeKey: row.dedupeKey,
    subjectUserId: row.subjectUserId,
    profileId: row.profileId,
    details: (row.details ?? {}) as JsonObject,
    openedAt: row.openedAt,
    closedAt: row.closedAt,
    closedNote: row.closedNote,
  };
}

export function prismaSecurity(db: () => PrismaClient): SecurityRepository {
  return {
    recordDevice: async (userId, deviceDigest, at) => {
      // One statement: the insert reports whether it created the row, and whether the person had any row before it.
      const rows = await db().$queryRaw<Array<{ inserted: boolean; others: bigint }>>`
        WITH ins AS (
          INSERT INTO "sign_in_devices" ("userId", "deviceDigest", "firstSeenAt", "lastSeenAt")
          VALUES (${userId}::uuid, ${deviceDigest}, ${at}, ${at})
          ON CONFLICT ("userId", "deviceDigest") DO UPDATE SET "lastSeenAt" = GREATEST("sign_in_devices"."lastSeenAt", EXCLUDED."lastSeenAt")
          RETURNING (xmax = 0) AS inserted
        )
        SELECT ins.inserted,
               (SELECT count(*) FROM "sign_in_devices" d WHERE d."userId" = ${userId}::uuid AND d."deviceDigest" <> ${deviceDigest}) AS others
        FROM ins`;
      const row = rows[0];
      if (!row || !row.inserted) return 'known';
      return Number(row.others) > 0 ? 'new' : 'first';
    },

    countFailure: async (scope, key, windowStart) => {
      const rows = await db().$queryRaw<Array<{ count: number }>>`
        INSERT INTO "auth_failure_windows" ("scope", "key", "windowStart", "count")
        VALUES (${scope}, ${key}, ${windowStart}, 1)
        ON CONFLICT ("scope", "key", "windowStart") DO UPDATE SET "count" = "auth_failure_windows"."count" + 1
        RETURNING "count"`;
      return rows[0]?.count ?? 0;
    },

    addAlert: async (input) =>
      toAlert(
        await db().securityAlert.create({
          data: { userId: input.userId, kind: input.kind, profileId: input.profileId, details: input.details as Prisma.InputJsonObject, createdAt: input.at },
        }),
      ),

    mailedSince: async (userId, kind, profileId, since) => (await db().securityAlert.count({ where: { userId, kind, profileId, mailedAt: { gte: since } } })) > 0,

    markMailed: async (id, at) => {
      await db().securityAlert.updateMany({ where: { id }, data: { mailedAt: at } });
    },

    unseenAlerts: async (userId, limit) =>
      (await db().securityAlert.findMany({ where: { userId, seenAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit })).map(toAlert),

    markSeen: async (userId, through, at) => (await db().securityAlert.updateMany({ where: { userId, seenAt: null, createdAt: { lte: through } }, data: { seenAt: at } })).count,

    openIncident: async (input) => {
      const created = await db().securityIncident.createMany({
        data: [
          {
            kind: input.kind,
            severity: input.severity,
            dedupeKey: input.dedupeKey,
            subjectUserId: input.subjectUserId ?? null,
            profileId: input.profileId ?? null,
            details: input.details as Prisma.InputJsonObject,
            openedAt: input.at,
          },
        ],
        skipDuplicates: true,
      });
      const row = await db().securityIncident.findUniqueOrThrow({ where: { dedupeKey: input.dedupeKey } });
      return { incident: toIncident(row), created: created.count === 1 };
    },

    listIncidents: async ({ open, limit }) =>
      (await db().securityIncident.findMany({ where: open ? { closedAt: null } : {}, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: limit })).map(toIncident),

    closeIncident: async (id, note, at) => {
      await db().securityIncident.updateMany({ where: { id, closedAt: null }, data: { closedAt: at, closedNote: note } });
      const row = await db().securityIncident.findUnique({ where: { id } });
      return row ? toIncident(row) : null;
    },

    prune: async ({ windowsBefore, seenBefore, devicesBefore }) => {
      await db().$transaction([
        db().authFailureWindow.deleteMany({ where: { windowStart: { lt: windowsBefore } } }),
        db().securityAlert.deleteMany({ where: { seenAt: { lt: seenBefore } } }),
        db().signInDevice.deleteMany({ where: { lastSeenAt: { lt: devicesBefore } } }),
      ]);
    },
  };
}
