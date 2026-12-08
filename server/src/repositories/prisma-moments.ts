import { Prisma, type MomentEvent, type PrismaClient } from '@prisma/client';
import type { MomentClass } from '../moments/catalog.js';
import type { MomentChannel, MomentEventKind } from '../moments/budget.js';
import type { MomentAggregateRecord, MomentEventRecord, MomentsRepository, MomentSwitchRecord } from './ports.js';

/**
 * MUT-1224 (ADR-441): the moments ledger and the operator's switches on Postgres. Rows go in with createMany
 * skipDuplicates (ON CONFLICT ("userId", "clientEventId") DO NOTHING), so a retried or reconciled batch counts once.
 * First-eligible stamps live in the person's ADR-383 prompts JSON under one reserved key no policy answers to, merged
 * in one statement so existing stamps win.
 */
export const FIRST_ELIGIBLE_KEY = '_momentsFirstEligible';

function toRecord(row: MomentEvent): MomentEventRecord {
  return {
    userId: row.userId,
    profileId: row.profileId,
    momentId: row.momentId,
    class: row.class as MomentClass,
    kind: row.kind as MomentEventKind,
    channel: row.channel as MomentChannel,
    answer: row.answer,
    interrupting: row.interrupting,
    at: row.at,
    clientEventId: row.clientEventId,
    meta: row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta) ? (row.meta as Record<string, unknown>) : null,
  };
}

export function prismaMoments(db: () => PrismaClient): MomentsRepository {
  return {
    eventsOf: async (userId, since) => (await db().momentEvent.findMany({ where: { userId, at: { gt: since } }, orderBy: { at: 'asc' } })).map(toRecord),

    knownClientEventIds: async (userId, ids) => {
      if (ids.length === 0) return new Set();
      const rows = await db().momentEvent.findMany({ where: { userId, clientEventId: { in: [...ids] } }, select: { clientEventId: true } });
      return new Set(rows.map((r) => r.clientEventId));
    },

    record: async (events) => {
      if (events.length === 0) return { accepted: [], duplicates: [] };
      return db().$transaction(async (tx) => {
        const accepted: string[] = [];
        const duplicates: string[] = [];
        // One statement per row so each one's outcome is known (a batch is at most 50).
        for (const e of events) {
          const { count } = await tx.momentEvent.createMany({
            data: [
              {
                userId: e.userId,
                profileId: e.profileId,
                momentId: e.momentId,
                class: e.class,
                kind: e.kind,
                channel: e.channel,
                answer: e.answer,
                interrupting: e.interrupting,
                at: e.at,
                clientEventId: e.clientEventId,
                meta: e.meta === null ? Prisma.DbNull : (e.meta as Prisma.InputJsonValue),
              },
            ],
            skipDuplicates: true,
          });
          (count > 0 ? accepted : duplicates).push(e.clientEventId);
        }
        return { accepted, duplicates };
      });
    },

    firstEligibleOf: async (userId) => {
      const user = await db().user.findUnique({ where: { id: userId }, select: { prompts: true } });
      const prompts = user?.prompts && typeof user.prompts === 'object' && !Array.isArray(user.prompts) ? (user.prompts as Record<string, unknown>) : {};
      const stamps = prompts[FIRST_ELIGIBLE_KEY];
      const out: Record<string, Date> = {};
      if (stamps && typeof stamps === 'object' && !Array.isArray(stamps)) {
        for (const [id, value] of Object.entries(stamps as Record<string, unknown>)) {
          const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
          if (!Number.isNaN(time)) out[id] = new Date(time);
        }
      }
      return out;
    },

    markFirstEligible: async (userId, momentIds, at) => {
      if (momentIds.length === 0) return;
      const fresh = JSON.stringify(Object.fromEntries(momentIds.map((id) => [id, at.toISOString()])));
      // New stamps on the left, existing on the right: jsonb || keeps the right-hand value, so a stamp never moves.
      await db().$executeRaw`
        UPDATE "users"
        SET "prompts" = jsonb_set(
          COALESCE("prompts", '{}'::jsonb),
          ${`{${FIRST_ELIGIBLE_KEY}}`}::text[],
          ${fresh}::jsonb || COALESCE("prompts"->${FIRST_ELIGIBLE_KEY}, '{}'::jsonb)
        )
        WHERE "id" = ${userId}::uuid`;
    },

    switches: async () => (await db().momentSwitch.findMany({ orderBy: { momentId: 'asc' } })).map((s): MomentSwitchRecord => ({ momentId: s.momentId, enabled: s.enabled, updatedBy: s.updatedBy, updatedAt: s.updatedAt })),

    setSwitch: ({ momentId, enabled, by, at }) =>
      db().$transaction(async (tx) => {
        const [existing] = await tx.$queryRaw<Array<{ momentId: string; enabled: boolean; updatedBy: string; updatedAt: Date }>>`
          SELECT * FROM "moment_switches" WHERE "momentId" = ${momentId} FOR UPDATE`;
        if ((existing?.enabled ?? true) === enabled && (existing || enabled)) {
          return { switch: existing ? { ...existing } : { momentId, enabled, updatedBy: by, updatedAt: at }, changed: false };
        }
        const row = await tx.momentSwitch.upsert({ where: { momentId }, create: { momentId, enabled, updatedBy: by, updatedAt: at }, update: { enabled, updatedBy: by, updatedAt: at } });
        await tx.momentSwitchChange.create({ data: { momentId, enabled, changedBy: by, at } });
        return { switch: { momentId: row.momentId, enabled: row.enabled, updatedBy: row.updatedBy, updatedAt: row.updatedAt }, changed: true };
      }),

    switchChanges: async (limit) => (await db().momentSwitchChange.findMany({ orderBy: { at: 'desc' }, take: limit })).map((c) => ({ momentId: c.momentId, enabled: c.enabled, changedBy: c.changedBy, at: c.at })),

    countsSince: async (since) =>
      (await db().momentEvent.groupBy({ by: ['momentId', 'kind'], where: { at: { gt: since } }, _count: { _all: true } }))
        .map((r) => ({ momentId: r.momentId, kind: r.kind as MomentEventKind, count: r._count._all }))
        .sort((a, b) => a.momentId.localeCompare(b.momentId) || a.kind.localeCompare(b.kind)),

    prune: async (before) => (await db().momentEvent.deleteMany({ where: { at: { lt: before } } })).count,

    rowsSince: async (since, kinds) => (await db().momentEvent.findMany({ where: { at: { gt: since }, kind: { in: [...kinds] } }, orderBy: { at: 'asc' } })).map(toRecord),

    rowsOfUsers: async (userIds, since) => (userIds.length === 0 ? [] : (await db().momentEvent.findMany({ where: { userId: { in: [...userIds] }, at: { gt: since } }, orderBy: { at: 'asc' } })).map(toRecord)),

    // One GROUP BY over the ledger for both windows (the 30-day figures are FILTERs of the 90-day scan).
    aggregatesSince: async (since30, since90) =>
      (
        await db().$queryRaw<Array<{ momentId: string; kind: string; answer: string | null; tag: string; events30: number; people30: number; events90: number; people90: number }>>`
          SELECT "momentId", "kind", "answer",
                 COALESCE(CASE WHEN "kind" = 'goal' THEN "meta"->>'group' WHEN "kind" = 'suppressed' THEN "meta"->>'reason' END, '') AS "tag",
                 (COUNT(*) FILTER (WHERE "at" > ${since30}::timestamptz))::int AS "events30",
                 (COUNT(DISTINCT "userId") FILTER (WHERE "at" > ${since30}::timestamptz))::int AS "people30",
                 COUNT(*)::int AS "events90",
                 COUNT(DISTINCT "userId")::int AS "people90"
          FROM "moment_events"
          WHERE "at" > ${since90}::timestamptz
          GROUP BY 1, 2, 3, 4
          ORDER BY 1, 2, 3, 4`
      ).map((r): MomentAggregateRecord => ({ ...r, kind: r.kind as MomentEventKind })),
  };
}
