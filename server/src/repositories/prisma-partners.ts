import { Prisma, type PartnerLink, type PartnerTermsStatusChange, type PrismaClient, type Referral } from '@prisma/client';
import type { CurrencyAmount, PartnerLinkRecord, PartnerReferralFact, PartnerRepository, PartnerTermsState, PartnerTermsStatusRecord, PaymentFacts, ReferralCounts, ReferralDraft, ReferralFact, ReferralRecord, ReferralSource, ReferralStatus, ReferralVoidReason } from './ports.js';
import { REFERRAL_STATUSES } from './ports.js';
import { auditRows, translate } from './prisma.js';

/**
 * MUT-580 (ADR-374): partner links and referrals on Postgres. `insertReferralTx` is what the account-creating
 * transactions (the SIGNUP redeem, provisioning) call, so the referral commits or rolls back with the account.
 */

type Tx = Prisma.TransactionClient;

export function toPartnerLink(row: PartnerLink): PartnerLinkRecord {
  return { id: row.id, partnerUserId: row.partnerUserId, code: row.code, createdAt: row.createdAt, rotatedAt: row.rotatedAt };
}

export function toReferral(row: Referral): ReferralRecord {
  return {
    id: row.id,
    referredUserId: row.referredUserId,
    partnerUserId: row.partnerUserId,
    partnerKey: row.partnerKey,
    partnerLinkId: row.partnerLinkId,
    source: row.source,
    status: row.status,
    voidReason: row.voidReason as ReferralVoidReason | null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    expiresAt: row.expiresAt,
    paidAt: row.paidAt,
  };
}

function toTermsStatus(row: PartnerTermsStatusChange): PartnerTermsStatusRecord {
  return { id: row.id, termsVersion: row.termsVersion, state: row.state as PartnerTermsState, textSha256: row.textSha256 as Record<string, string>, createdBy: row.createdBy, createdAt: row.createdAt };
}

/** MUT-1065: one lock per partner terms version, taken by every accept that needs FINAL and every status change, so a Back to draft never lands beside an acceptance. */
async function lockTermsVersion(tx: Tx, termsVersion: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner_terms:${termsVersion}`}))`;
}

const latestStatusOf = (client: Tx | PrismaClient, termsVersion: string) =>
  client.partnerTermsStatusChange.findFirst({ where: { termsVersion }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });

function referralData(draft: ReferralDraft, at: Date) {
  return {
    partnerUserId: draft.partnerUserId,
    partnerKey: draft.partnerKey,
    partnerLinkId: draft.partnerLinkId,
    source: draft.source,
    status: draft.status,
    voidReason: draft.voidReason,
    expiresAt: draft.expiresAt,
    paidAt: draft.paidAt ?? null,
    updatedAt: at,
  };
}

/** The person's referral, unless they already have one (the first referrer wins: the unique index decides a race). */
export async function insertReferralTx(tx: Tx, referredUserId: string, draft: ReferralDraft, at: Date): Promise<{ created: boolean; referral: ReferralRecord }> {
  const rows = await tx.referral.createManyAndReturn({ data: [{ referredUserId, ...referralData(draft, at), createdAt: at }], skipDuplicates: true });
  if (rows[0]) return { created: true, referral: toReferral(rows[0]) };
  return { created: false, referral: toReferral(await tx.referral.findUniqueOrThrow({ where: { referredUserId } })) };
}

/**
 * MUT-581 (ADR-375): the payment facts of the people `people` selects (`"userId"`, `"startedAt"`, plus any columns the
 * caller passes through as `p.*`), in one statement: their paid invoices (net of tax and of refunds' net share, per
 * currency) and their own subscriptions' states. `memory.ts partnerReportFacts` is the same in TypeScript.
 */
function factsSql(people: Prisma.Sql, extraColumns: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    WITH p AS (${people}),
    paid AS (
      SELECT i."userId", i."paidAt", i."currency", i."refundedAmount",
             GREATEST(0, i."amountNet" - ROUND(i."refundedAmount"::numeric * i."amountNet" / NULLIF(i."amountNet" + i."tax", 0)))::bigint AS net,
             ROW_NUMBER() OVER (PARTITION BY i."userId" ORDER BY i."paidAt", i."id") AS n
      FROM "billing_invoices" i
      WHERE i."amountNet" > 0 AND i."userId" IN (SELECT "userId" FROM p)
    ),
    pay AS (
      SELECT "userId", MIN("paidAt") FILTER (WHERE n = 1) AS "firstPaidAt", MIN("paidAt") FILTER (WHERE n = 2) AS "secondPaidAt",
             COUNT(*)::int AS payments, bool_or("refundedAmount" > 0) AS refunded
      FROM paid GROUP BY "userId"
    ),
    rev AS (
      SELECT "userId", json_agg(json_build_object('currency', "currency", 'amount', total) ORDER BY "currency") AS revenue
      FROM (SELECT "userId", "currency", SUM(net)::bigint AS total FROM paid GROUP BY "userId", "currency") t
      GROUP BY "userId"
    ),
    sub AS (
      SELECT a."userId", bool_or(s."status" = 'active') AS active, bool_or(s."status" = 'trialing') AS trialing, MAX(s."endedAt") AS "lastEndedAt"
      FROM "billing_accounts" a JOIN "billing_subscriptions" s ON s."billingAccountId" = a."id"
      WHERE a."userId" IN (SELECT "userId" FROM p)
      GROUP BY a."userId"
    )
    SELECT p."userId"::text AS "userId", p."startedAt", pay."firstPaidAt", pay."secondPaidAt", COALESCE(pay.payments, 0) AS payments,
           COALESCE(rev.revenue, '[]'::json) AS revenue, COALESCE(pay.refunded, false) AS refunded,
           COALESCE(sub.active, false) AS "activeSubscription", COALESCE(sub.trialing, false) AS trialing, sub."lastEndedAt"
           ${extraColumns}
    FROM p
    LEFT JOIN pay ON pay."userId" = p."userId"
    LEFT JOIN rev ON rev."userId" = p."userId"
    LEFT JOIN sub ON sub."userId" = p."userId"
    ORDER BY p."startedAt", p."userId"`;
}

interface FactsRow {
  userId: string;
  startedAt: Date;
  firstPaidAt: Date | null;
  secondPaidAt: Date | null;
  payments: number;
  revenue: Array<{ currency: string; amount: number | string }>;
  refunded: boolean;
  activeSubscription: boolean;
  trialing: boolean;
  lastEndedAt: Date | null;
}

function toFacts(row: FactsRow): PaymentFacts {
  const revenue: CurrencyAmount[] = row.revenue.map((r) => ({ currency: r.currency, amount: Number(r.amount) }));
  return {
    userId: row.userId,
    startedAt: row.startedAt,
    firstPaidAt: row.firstPaidAt,
    secondPaidAt: row.secondPaidAt,
    payments: Number(row.payments),
    revenue,
    refunded: row.refunded,
    activeSubscription: row.activeSubscription,
    trialing: row.trialing,
    lastEndedAt: row.lastEndedAt,
  };
}

async function reportFactsOf(db: PrismaClient, range: { from: Date; to: Date }): Promise<{ referrals: ReferralFact[]; organic: PaymentFacts[] }> {
  const referred = Prisma.sql`
    SELECT r."referredUserId" AS "userId", r."createdAt" AS "startedAt", r."id" AS "referralId", r."partnerUserId", r."partnerKey", r."source", r."status", r."voidReason"
    FROM "referrals" r WHERE r."createdAt" >= ${range.from} AND r."createdAt" < ${range.to}`;
  const flags = Prisma.sql`,
    p."referralId"::text AS "referralId", p."partnerUserId"::text AS "partnerUserId", p."partnerKey", p."source"::text AS "source", p."status"::text AS "status", p."voidReason",
    COALESCE(EXISTS (
      SELECT 1 FROM "billing_invoices" x JOIN "billing_invoices" y ON y."cardFingerprint" = x."cardFingerprint"
      WHERE x."userId" = p."userId" AND y."userId" = p."partnerUserId" AND x."cardFingerprint" IS NOT NULL), false) AS "sameCard",
    COALESCE(EXISTS (
      SELECT 1 FROM "memberships" m JOIN "organizations" o ON o."id" = m."organizationId"
      WHERE m."userId" = p."userId" AND (o."ownerUserId" = p."partnerUserId" OR o."personalOwnerUserId" = p."partnerUserId")), false) AS "memberOverlap",
    (SELECT COUNT(*) FROM "referrals" o WHERE o."partnerKey" = p."partnerKey" AND date_trunc('month', o."createdAt") = date_trunc('month', p."startedAt")) > 10 AS "burst",
    COALESCE(EXISTS (
      SELECT 1 FROM "billing_invoices" i JOIN "billing_subscriptions" s ON s."stripeSubscriptionId" = i."subscriptionId" JOIN "organizations" o ON o."id" = s."organizationId"
      WHERE i."userId" = p."partnerUserId" AND o."ownerUserId" = p."userId"), false) AS "partnerPays"`;
  const organicPeople = Prisma.sql`
    SELECT u."id" AS "userId", u."createdAt" AS "startedAt" FROM "users" u
    WHERE u."createdAt" >= ${range.from} AND u."createdAt" < ${range.to} AND NOT EXISTS (SELECT 1 FROM "referrals" r WHERE r."referredUserId" = u."id")`;
  type ReferralRow = FactsRow & { referralId: string; partnerUserId: string | null; partnerKey: string; source: string; status: string; voidReason: string | null; sameCard: boolean; memberOverlap: boolean; burst: boolean; partnerPays: boolean };
  const [referralRows, organicRows] = await Promise.all([db.$queryRaw<ReferralRow[]>(factsSql(referred, flags)), db.$queryRaw<FactsRow[]>(factsSql(organicPeople, Prisma.empty))]);
  return {
    referrals: referralRows.map((row) => ({
      ...toFacts(row),
      referralId: row.referralId,
      partnerUserId: row.partnerUserId,
      partnerKey: row.partnerKey,
      source: row.source as ReferralSource,
      status: row.status as ReferralStatus,
      voidReason: row.voidReason as ReferralVoidReason | null,
      flags: { sameCard: row.sameCard, memberOverlap: row.memberOverlap, burst: row.burst, partnerPays: row.partnerPays },
    })),
    organic: organicRows.map(toFacts),
  };
}

/** MUT-583: one partner's referrals (VOID too) with their payment facts, in one statement (factsSql). */
async function factsForPartner(db: PrismaClient, partnerUserId: string): Promise<PartnerReferralFact[]> {
  const referred = Prisma.sql`
    SELECT r."referredUserId" AS "userId", r."createdAt" AS "startedAt", r."id" AS "referralId", r."source", r."status"
    FROM "referrals" r WHERE r."partnerUserId" = ${partnerUserId}::uuid`;
  const extra = Prisma.sql`, p."referralId"::text AS "referralId", p."source"::text AS "source", p."status"::text AS "status"`;
  type Row = FactsRow & { referralId: string; source: string; status: string };
  const rows = await db.$queryRaw<Row[]>(factsSql(referred, extra));
  return rows.map((row) => ({ ...toFacts(row), referralId: row.referralId, source: row.source as ReferralSource, status: row.status as ReferralStatus }));
}

export function prismaPartners(db: () => PrismaClient): PartnerRepository {
  const activeOf = (client: Tx | PrismaClient, partnerUserId: string) => client.partnerLink.findFirst({ where: { partnerUserId, rotatedAt: null } });

  return {
    activeLink: async ({ partnerUserId, code, at }) => {
      const existing = await activeOf(db(), partnerUserId);
      if (existing) return toPartnerLink(existing);
      try {
        return toPartnerLink(await translate(() => db().partnerLink.create({ data: { partnerUserId, code, createdAt: at } })));
      } catch (err) {
        // Two first reads at once: the one-active index let one in; the other reads it. A taken code is the caller's.
        const winner = await activeOf(db(), partnerUserId);
        if (winner) return toPartnerLink(winner);
        throw err;
      }
    },
    activeLinkOf: async (partnerUserId) => {
      const row = await activeOf(db(), partnerUserId);
      return row ? toPartnerLink(row) : null;
    },
    findActiveByCode: async (code) => {
      const row = await db().partnerLink.findUnique({ where: { code } });
      return row && row.rotatedAt === null ? toPartnerLink(row) : null;
    },
    getLink: async (id) => {
      const row = await db().partnerLink.findUnique({ where: { id } });
      return row ? toPartnerLink(row) : null;
    },
    rotate: ({ partnerUserId, code, at, audit }) =>
      translate(() =>
        db().$transaction(async (tx) => {
          const active = await activeOf(tx, partnerUserId);
          if (active) await tx.partnerLink.update({ where: { id: active.id }, data: { rotatedAt: at } });
          const link = await tx.partnerLink.create({ data: { partnerUserId, code, createdAt: at } });
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return { link: toPartnerLink(link), retired: active ? toPartnerLink({ ...active, rotatedAt: at }) : null };
        }),
      ),
    referralOf: async (referredUserId) => {
      const row = await db().referral.findUnique({ where: { referredUserId } });
      return row ? toReferral(row) : null;
    },
    record: ({ referredUserId, at, ...draft }) => translate(() => db().$transaction((tx) => insertReferralTx(tx, referredUserId, draft, at))),
    override: ({ referredUserId, draft, at, audit }) =>
      translate(() =>
        db().$transaction(async (tx) => {
          let row: Referral | null;
          if (draft === null) {
            const { count } = await tx.referral.updateMany({ where: { referredUserId }, data: { status: 'VOID', voidReason: 'OPERATOR', updatedAt: at } });
            if (count === 0) return null;
            row = await tx.referral.findUniqueOrThrow({ where: { referredUserId } });
          } else {
            row = await tx.referral.upsert({ where: { referredUserId }, create: { referredUserId, ...referralData(draft, at), createdAt: at }, update: referralData(draft, at) });
          }
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return toReferral(row);
        }),
      ),
    countsFor: async (partnerUserId) => {
      const groups = await db().referral.groupBy({ by: ['status'], where: { partnerUserId }, _count: { _all: true } });
      const counts = Object.fromEntries(REFERRAL_STATUSES.map((s) => [s, 0])) as ReferralCounts;
      for (const g of groups) counts[g.status] = g._count._all;
      return counts;
    },
    factsFor: (partnerUserId) => factsForPartner(db(), partnerUserId),
    referralsOf: async (referredUserIds) => {
      if (referredUserIds.length === 0) return [];
      return (await db().referral.findMany({ where: { referredUserId: { in: [...new Set(referredUserIds)] } } })).map(toReferral);
    },
    markPaying: async (referredUserId, at) =>
      (await db().referral.updateMany({ where: { referredUserId, status: 'SIGNED_UP', expiresAt: { gt: at } }, data: { status: 'PAYING', paidAt: at, updatedAt: at } })).count > 0,
    acceptTerms: ({ userId, termsVersion, locale, textSha256, clientRelease, at, requireFinal }) =>
      translate(async () => {
        const data = [{ userId, termsVersion, locale, textSha256, clientRelease, acceptedAt: at }];
        if (!requireFinal) return { created: (await db().partnerTermsAcceptance.createManyAndReturn({ data, skipDuplicates: true })).length > 0 };
        return db().$transaction(async (tx): Promise<{ created: boolean; notFinal?: true }> => {
          await lockTermsVersion(tx, termsVersion);
          if ((await latestStatusOf(tx, termsVersion))?.state !== 'FINAL') return { created: false, notFinal: true };
          return { created: (await tx.partnerTermsAcceptance.createManyAndReturn({ data, skipDuplicates: true })).length > 0 };
        });
      }),
    termsStatus: async (termsVersion) => {
      const row = await latestStatusOf(db(), termsVersion);
      return row ? toTermsStatus(row) : null;
    },
    termsStatusHistory: async (termsVersion) =>
      (await db().partnerTermsStatusChange.findMany({ where: { termsVersion }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toTermsStatus),
    termsAcceptances: (termsVersion) => db().partnerTermsAcceptance.count({ where: { termsVersion } }),
    setTermsStatus: ({ termsVersion, state, textSha256, createdBy, at, audit }) =>
      translate(() =>
        db().$transaction(async (tx) => {
          await lockTermsVersion(tx, termsVersion);
          if (state === 'DRAFT' && (await tx.partnerTermsAcceptance.count({ where: { termsVersion } })) > 0) return { refused: 'ACCEPTED' as const };
          const row = await tx.partnerTermsStatusChange.create({ data: { termsVersion, state, textSha256, createdBy, createdAt: at } });
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return { status: toTermsStatus(row) };
        }),
      ),
    latestTerms: async (userId) => {
      const row = await db().partnerTermsAcceptance.findFirst({ where: { userId }, orderBy: { termsVersion: 'desc' } });
      return row ? { termsVersion: row.termsVersion, acceptedAt: row.acceptedAt } : null;
    },
    reportFacts: (range) => reportFactsOf(db(), range),
    expireDue: async (at, limit) =>
      db().$executeRaw`
        UPDATE "referrals" SET "status" = 'EXPIRED', "updatedAt" = ${at}
        WHERE "id" IN (
          SELECT "id" FROM "referrals"
          WHERE "status" = 'SIGNED_UP' AND "paidAt" IS NULL AND "expiresAt" < ${at}
          ORDER BY "expiresAt" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )`,
  };
}
