import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { LimitsTable } from '../billing/plan-limits.js';
import { PLAN_LIMITS } from '../billing/plans.js';
import { capOf, NEAR_SHARE } from '../usage/caps.js';
import { UsageCapReached } from '../usage/cap-reached.js';
import { meterOf, UNMETERED_DOC_DETAILS, USAGE_METERS, USAGE_PLANS, type UsageKind, type UsageMeter, type UsagePlan } from '../usage/kinds.js';
import { BUCKET_COUNT, type StatusClass } from '../usage/route-buckets.js';
import { usageWeekOf } from '../usage/week.js';
import type {
  RouteUsageTotal,
  UsageCounterRecord,
  UsageEventInput,
  UsagePeoplePage,
  UsagePeopleQuery,
  UsagePlanStanding,
  UsageRecordResult,
  UsageRepository,
} from './ports.js';
import { REVIEWERS_PROFILE_ID } from '../reviewers.js';

/**
 * MUT-735 (ADR-281): the usage ledger on Postgres. `recordUsageTx` is what the issue and receipt transactions call, so
 * the event and its counter commit (or roll back) with the action itself.
 */

type Tx = Prisma.TransactionClient;

/** Thrown inside a transaction when the meter is at its cap, so everything the transaction wrote rolls back. */
export { UsageCapReached };

/**
 * The event, then (for a metered kind) the conditional increment. A duplicate (kind, entityKey) answers `duplicate`
 * having written nothing. At the cap it throws UsageCapReached (the caller's transaction rolls the event back).
 * MUT-1647: with a `weekCap`, the week's counter (usage/week.ts) moves in the same transaction by a second conditional
 * upsert, taken before the month's so every writer locks the rows in the same order; the week refusing says `week`.
 */
export async function recordUsageTx(tx: Tx, event: UsageEventInput, cap: number | null, weekCap: number | null = null): Promise<Exclude<UsageRecordResult, { kind: 'cap_reached' }>> {
  const inserted = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO "usage_events" ("id", "occurredAt", "month", "subjectKey", "actorUserId", "organizationId", "kind", "detail", "plan", "door", "entityKey")
    VALUES (${randomUUID()}::uuid, ${event.occurredAt}, ${event.month}, ${event.subjectKey}, ${event.actorUserId}::uuid, ${event.organizationId}::uuid,
            ${event.kind}, ${event.detail}, ${event.plan}, ${event.door}, ${event.entityKey})
    ON CONFLICT ("kind", "entityKey") DO NOTHING
    RETURNING "id"`;
  if (inserted.length === 0) return { kind: 'duplicate' };
  const meter = meterOf(event.kind, event.detail);
  if (!meter) return { kind: 'recorded', count: null };
  // A cap of 0 (or less) admits nothing, not even the first row, which the INSERT below would write unchecked.
  if (weekCap !== null && weekCap <= 0) throw new UsageCapReached(0, weekCap, 'week');
  if (cap !== null && cap <= 0) throw new UsageCapReached(0, cap);
  if (weekCap !== null) {
    const week = usageWeekOf(event.occurredAt);
    const weekCounted = await tx.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "usage_week_counters" ("subjectKey", "week", "meter", "count", "plan", "updatedAt")
      VALUES (${event.subjectKey}, ${week}, ${meter}, 1, ${event.plan}, ${event.occurredAt})
      ON CONFLICT ("subjectKey", "week", "meter") DO UPDATE
        SET "count" = "usage_week_counters"."count" + 1, "plan" = EXCLUDED."plan", "updatedAt" = EXCLUDED."updatedAt"
        WHERE "usage_week_counters"."count" < ${weekCap}::int
      RETURNING "count"`;
    if (weekCounted.length === 0) {
      const [current] = await tx.$queryRaw<Array<{ count: number }>>`SELECT "count" FROM "usage_week_counters" WHERE "subjectKey" = ${event.subjectKey} AND "week" = ${week} AND "meter" = ${meter}`;
      throw new UsageCapReached(current?.count ?? 0, weekCap, 'week');
    }
  }
  // Postgres re-checks the WHERE on the conflicting row after locking it: two writers at cap − 1 can't both pass.
  const counted = await tx.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "usage_counters" ("subjectKey", "month", "meter", "count", "plan", "updatedAt")
    VALUES (${event.subjectKey}, ${event.month}, ${meter}, 1, ${event.plan}, ${event.occurredAt})
    ON CONFLICT ("subjectKey", "month", "meter") DO UPDATE
      SET "count" = "usage_counters"."count" + 1, "plan" = EXCLUDED."plan", "updatedAt" = EXCLUDED."updatedAt"
      WHERE ${cap}::int IS NULL OR "usage_counters"."count" < ${cap}::int
    RETURNING "count"`;
  const [row] = counted;
  if (!row) {
    const [current] = await tx.$queryRaw<Array<{ count: number }>>`SELECT "count" FROM "usage_counters" WHERE "subjectKey" = ${event.subjectKey} AND "month" = ${event.month} AND "meter" = ${meter}`;
    throw new UsageCapReached(current?.count ?? 0, cap ?? 0);
  }
  return { kind: 'recorded', count: Number(row.count) };
}

/**
 * MUT-981: several events of one metered kind in the caller's transaction, all or none. The events not recorded before
 * are inserted; the counter then moves by their number in one conditional upsert, `count + n <= cap` (Postgres re-checks
 * it on the locked row, so two sends racing near the cap can't both pass). At the cap it throws UsageCapReached and the
 * caller's transaction rolls the events back. The events share one subject, month and kind.
 */
export async function recordUsageManyTx(tx: Tx, events: readonly UsageEventInput[], cap: number | null): Promise<{ added: number; count: number | null }> {
  let added = 0;
  for (const event of events) {
    const inserted = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "usage_events" ("id", "occurredAt", "month", "subjectKey", "actorUserId", "organizationId", "kind", "detail", "plan", "door", "entityKey")
      VALUES (${randomUUID()}::uuid, ${event.occurredAt}, ${event.month}, ${event.subjectKey}, ${event.actorUserId}::uuid, ${event.organizationId}::uuid,
              ${event.kind}, ${event.detail}, ${event.plan}, ${event.door}, ${event.entityKey})
      ON CONFLICT ("kind", "entityKey") DO NOTHING
      RETURNING "id"`;
    added += inserted.length;
  }
  const first = events[0];
  const meter = first ? meterOf(first.kind, first.detail) : null;
  if (!first || !meter || added === 0) return { added, count: null };
  if (cap !== null && added > cap) throw new UsageCapReached(0, cap);
  const counted = await tx.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "usage_counters" ("subjectKey", "month", "meter", "count", "plan", "updatedAt")
    VALUES (${first.subjectKey}, ${first.month}, ${meter}, ${added}, ${first.plan}, ${first.occurredAt})
    ON CONFLICT ("subjectKey", "month", "meter") DO UPDATE
      SET "count" = "usage_counters"."count" + ${added}::int, "plan" = EXCLUDED."plan", "updatedAt" = EXCLUDED."updatedAt"
      WHERE ${cap}::int IS NULL OR "usage_counters"."count" + ${added}::int <= ${cap}::int
    RETURNING "count"`;
  const [row] = counted;
  if (!row) {
    const [current] = await tx.$queryRaw<Array<{ count: number }>>`SELECT "count" FROM "usage_counters" WHERE "subjectKey" = ${first.subjectKey} AND "month" = ${first.month} AND "meter" = ${meter}`;
    throw new UsageCapReached(current?.count ?? 0, cap ?? 0);
  }
  return { added, count: Number(row.count) };
}

const asPlan = (plan: string): UsagePlan => ((USAGE_PLANS as readonly string[]).includes(plan) ? (plan as UsagePlan) : 'none');

const toCounter = (r: { subjectKey: string; month: string; meter: string; count: number; plan: string }): UsageCounterRecord => ({
  subjectKey: r.subjectKey,
  month: r.month,
  meter: r.meter as UsageMeter,
  count: Number(r.count),
  plan: asPlan(r.plan),
});

/** The thresholds of every capped (plan, meter), as a VALUES list the people and standing reads join. */
function capRows(table: LimitsTable): Prisma.Sql {
  const rows = USAGE_PLANS.flatMap((plan) => USAGE_METERS.flatMap((meter) => {
    const cap = capOf(plan, meter, table);
    return cap === null ? [] : [Prisma.sql`(${plan}::text, ${meter}::text, ${cap}::int)`];
  }));
  return Prisma.join(rows);
}

function filterSql(filter: UsagePeopleQuery['filter']): Prisma.Sql {
  switch (filter) {
    case 'near':
      return Prisma.sql`c."count" >= caps.cap * ${NEAR_SHARE}::float AND c."count" < caps.cap`;
    case 'capped':
      return Prisma.sql`c."count" = caps.cap`;
    case 'over':
      return Prisma.sql`c."count" > caps.cap`;
    default:
      return Prisma.sql`TRUE`;
  }
}

/** `limits` (MUT-950): the limits in force, for the operator's near-cap lists. Default: the code values. */
export function prismaUsage(prisma: () => PrismaClient, limits: () => Promise<LimitsTable> = async () => PLAN_LIMITS): UsageRepository {
  return {
    record: async (event, cap, weekCap = null) => {
      try {
        return await prisma().$transaction((tx) => recordUsageTx(tx, event, cap, weekCap));
      } catch (err) {
        if (err instanceof UsageCapReached) return { kind: 'cap_reached', used: err.used, cap: err.cap, window: err.window };
        throw err;
      }
    },
    weekCountOf: async (subjectKey, week, meter) => (await prisma().usageWeekCounter.findUnique({ where: { subjectKey_week_meter: { subjectKey, week, meter } } }))?.count ?? 0,
    countersFor: async (subjectKey, months) => {
      const rows = await prisma().usageCounter.findMany({ where: { subjectKey, month: { in: [...months] } } });
      const found = new Map(rows.map((r) => [`${r.month}:${r.meter}`, toCounter(r)]));
      return months.flatMap((month) => USAGE_METERS.map((meter) => found.get(`${month}:${meter}`) ?? { subjectKey, month, meter, count: 0, plan: 'none' as const }));
    },
    rollup: async (month) => {
      const rows = await prisma().$queryRaw<Array<{ plan: string; kind: string; events: bigint; subjects: bigint }>>`
        SELECT "plan", "kind", count(*) AS events, count(DISTINCT "subjectKey") AS subjects
        FROM "usage_events" WHERE "month" = ${month} AND "organizationId" IS DISTINCT FROM ${REVIEWERS_PROFILE_ID}::uuid
        GROUP BY "plan", "kind" ORDER BY "plan", "kind"`;
      return rows.map((r) => ({ plan: asPlan(r.plan), kind: r.kind as UsageKind, events: Number(r.events), subjects: Number(r.subjects) }));
    },
    standing: async (month) => {
      const table = await limits();
      const rows = await prisma().$queryRaw<Array<{ plan: string; payers: bigint; near: bigint; capped: bigint; over: bigint }>>`
        WITH caps(plan, meter, cap) AS (VALUES ${capRows(table)}),
        per AS (
          SELECT c."subjectKey", max(c."plan") AS plan,
            bool_or(caps.cap IS NOT NULL AND c."count" >= caps.cap * ${NEAR_SHARE}::float AND c."count" < caps.cap) AS near,
            bool_or(caps.cap IS NOT NULL AND c."count" = caps.cap) AS capped,
            bool_or(caps.cap IS NOT NULL AND c."count" > caps.cap) AS over
          FROM "usage_counters" c LEFT JOIN caps ON caps.plan = c."plan" AND caps.meter = c."meter"
          WHERE c."month" = ${month}
            -- MUT-2860: not the store reviewers, whether counted under their business or under them.
            AND c."subjectKey" NOT IN (
              SELECT 'org:' || ${REVIEWERS_PROFILE_ID}::text
              UNION ALL SELECT 'user:' || o."ownerUserId"::text FROM "organizations" o WHERE o."id" = ${REVIEWERS_PROFILE_ID}::uuid AND o."ownerUserId" IS NOT NULL
              UNION ALL SELECT 'user:' || u."id"::text FROM "users" u WHERE lower(u."email") ~ '^demo-(owner|supervisor|employee|spare)@brmajiyat[.]com$'
            )
          GROUP BY c."subjectKey"
        )
        SELECT plan, count(*) AS payers, count(*) FILTER (WHERE near) AS near, count(*) FILTER (WHERE capped) AS capped, count(*) FILTER (WHERE over) AS over
        FROM per GROUP BY plan ORDER BY plan`;
      return rows.map((r): UsagePlanStanding => ({ plan: asPlan(r.plan), payers: Number(r.payers), near: Number(r.near), capped: Number(r.capped), over: Number(r.over) }));
    },
    people: async (query): Promise<UsagePeoplePage> => {
      const table = await limits();
      const plan = query.plan ? Prisma.sql`AND c."plan" = ${query.plan}` : Prisma.empty;
      const after = query.after ? Prisma.sql`AND c."subjectKey" COLLATE "C" > ${query.after}` : Prisma.empty;
      const filtered = query.filter
        ? Prisma.sql`JOIN (VALUES ${capRows(table)}) AS caps(plan, meter, cap) ON caps.plan = c."plan" AND caps.meter = c."meter" AND ${filterSql(query.filter)}`
        : Prisma.empty;
      const keys = await prisma().$queryRaw<Array<{ subjectKey: string }>>`
        SELECT c."subjectKey" FROM "usage_counters" c ${filtered}
        WHERE c."month" = ${query.month} ${plan} ${after}
        GROUP BY c."subjectKey"
        ORDER BY c."subjectKey" COLLATE "C" LIMIT ${query.limit + 1}`;
      const page = keys.slice(0, query.limit).map((k) => k.subjectKey);
      const counters = page.length === 0 ? [] : await prisma().usageCounter.findMany({ where: { month: query.month, subjectKey: { in: page } }, orderBy: [{ meter: 'asc' }] });
      const items = page.map((subjectKey) => {
        const own = counters.filter((c) => c.subjectKey === subjectKey).map(toCounter);
        return { subjectKey, plan: own[0]?.plan ?? ('none' as const), counters: own };
      });
      return { items, nextAfter: keys.length > query.limit ? (page.at(-1) ?? null) : null };
    },
    byProfile: async (subjectKey, months) => {
      const rows = await prisma().usageEvent.groupBy({ by: ['organizationId', 'month', 'kind'], where: { subjectKey, month: { in: [...months] }, NOT: { kind: 'DOCUMENT_ISSUED', detail: { in: [...UNMETERED_DOC_DETAILS] } } }, _count: { _all: true }, orderBy: [{ month: 'asc' }, { kind: 'asc' }] });
      return rows.map((r) => ({ organizationId: r.organizationId, month: r.month, kind: r.kind as UsageKind, events: r._count._all }));
    },
    firstEventsOf: async (subjectKeys, kinds) => {
      if (subjectKeys.length === 0 || kinds.length === 0) return [];
      // One grouped read over the (subjectKey, month, kind) index.
      const rows = await prisma().usageEvent.groupBy({ by: ['subjectKey', 'kind'], where: { subjectKey: { in: [...subjectKeys] }, kind: { in: [...kinds] } }, _min: { occurredAt: true } });
      return rows.flatMap((r) => (r._min.occurredAt ? [{ subjectKey: r.subjectKey, kind: r.kind as UsageKind, firstAt: r._min.occurredAt }] : []));
    },
    addRouteUsage: async (deltas) => {
      if (deltas.length === 0) return;
      const values = deltas.map((d) => {
        const b = Array.from({ length: BUCKET_COUNT }, (_, i) => d.buckets[i] ?? 0);
        return Prisma.sql`(${d.day}, ${d.routeKey}, ${d.plan}, ${d.statusClass}, ${d.count}::int, ${BigInt(Math.round(d.durationMsSum))}::bigint, ${Prisma.join(b.map((n) => Prisma.sql`${n}::int`))})`;
      });
      const bucketCols = Array.from({ length: BUCKET_COUNT }, (_, i) => `"b${i}"`).join(', ');
      const bucketSets = Array.from({ length: BUCKET_COUNT }, (_, i) => `"b${i}" = "route_usage_daily"."b${i}" + EXCLUDED."b${i}"`).join(', ');
      await prisma().$executeRaw`
        INSERT INTO "route_usage_daily" ("day", "routeKey", "plan", "statusClass", "count", "durationMsSum", ${Prisma.raw(bucketCols)})
        VALUES ${Prisma.join(values)}
        ON CONFLICT ("day", "routeKey", "plan", "statusClass") DO UPDATE SET
          "count" = "route_usage_daily"."count" + EXCLUDED."count",
          "durationMsSum" = "route_usage_daily"."durationMsSum" + EXCLUDED."durationMsSum",
          ${Prisma.raw(bucketSets)}`;
    },
    routeTotals: async (from, to) => {
      const sums = Array.from({ length: BUCKET_COUNT }, (_, i) => `sum("b${i}")::bigint AS "b${i}"`).join(', ');
      const rows = await prisma().$queryRaw<Array<Record<string, bigint | string>>>`
        SELECT "routeKey", "statusClass", sum("count")::bigint AS "count", sum("durationMsSum")::bigint AS "durationMsSum", ${Prisma.raw(sums)}
        FROM "route_usage_daily" WHERE "day" >= ${from} AND "day" <= ${to}
        GROUP BY "routeKey", "statusClass"`;
      return rows.map(
        (r): RouteUsageTotal => ({
          routeKey: String(r.routeKey),
          statusClass: r.statusClass as StatusClass,
          count: Number(r.count),
          durationMsSum: Number(r.durationMsSum),
          buckets: Array.from({ length: BUCKET_COUNT }, (_, i) => Number(r[`b${i}`])),
        }),
      );
    },
    prune: async (before) => {
      const [events, counters, routes, weeks] = await prisma().$transaction([
        prisma().usageEvent.deleteMany({ where: { month: { lt: before.eventsMonth } } }),
        prisma().usageCounter.deleteMany({ where: { month: { lt: before.countersMonth } } }),
        prisma().routeUsageDaily.deleteMany({ where: { day: { lt: before.routesDay } } }),
        prisma().usageWeekCounter.deleteMany({ where: { week: { lt: before.weeksBefore } } }),
      ]);
      return { events: events.count, counters: counters.count, routes: routes.count, weeks: weeks.count };
    },
    purgeSubject: async (subjectKey) => {
      const [events, counters] = await prisma().$transaction([prisma().usageEvent.deleteMany({ where: { subjectKey } }), prisma().usageCounter.deleteMany({ where: { subjectKey } }), prisma().usageWeekCounter.deleteMany({ where: { subjectKey } })]);
      return { events: events.count, counters: counters.count };
    },
  };
}
