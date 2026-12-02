import { Prisma, type PartnerLink, type PrismaClient, type Referral } from '@prisma/client';
import type { PartnerLinkRecord, PartnerRepository, ReferralCounts, ReferralDraft, ReferralRecord, ReferralVoidReason } from './ports.js';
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
    markPaying: async (referredUserId, at) =>
      (await db().referral.updateMany({ where: { referredUserId, status: 'SIGNED_UP', expiresAt: { gt: at } }, data: { status: 'PAYING', paidAt: at, updatedAt: at } })).count > 0,
    acceptTerms: ({ userId, termsVersion, locale, textSha256, clientRelease, at }) =>
      translate(async () => {
        const rows = await db().partnerTermsAcceptance.createManyAndReturn({ data: [{ userId, termsVersion, locale, textSha256, clientRelease, acceptedAt: at }], skipDuplicates: true });
        return { created: rows.length > 0 };
      }),
    latestTerms: async (userId) => {
      const row = await db().partnerTermsAcceptance.findFirst({ where: { userId }, orderBy: { termsVersion: 'desc' } });
      return row ? { termsVersion: row.termsVersion, acceptedAt: row.acceptedAt } : null;
    },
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
