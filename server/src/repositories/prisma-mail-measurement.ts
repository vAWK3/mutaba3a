import type { PrismaClient } from '@prisma/client';
import { MARKETING_EMAIL_ID } from '../consent/marketing-email.js';
import type { MailCampaignRecord, MailMeasurementRepository } from './ports.js';

/** Rows written; 0 when the person (or the send) was erased in the meantime (the foreign key refuses the row). */
async function unlessGone(write: () => Promise<{ count: number }>): Promise<number> {
  try {
    return (await write()).count;
  } catch (err) {
    if ((err as { code?: string }).code === 'P2003') return 0;
    throw err;
  }
}

/** MUT-2052 (ADR-745): the campaign sends and clicks on Postgres. Every write is one conditional statement, so two of the same change a row once. */
export function prismaMailMeasurement(db: () => PrismaClient): MailMeasurementRepository {
  return {
    recordMailSend: async (send) => (await unlessGone(() => db().mailSend.createMany({ data: [send], skipDuplicates: true }))) > 0,

    sendOf: (id) => db().mailSend.findUnique({ where: { id } }),

    recordClick: async ({ sendId, linkId, at, prefetch }) => {
      if ((await unlessGone(() => db().mailClick.createMany({ data: [{ sendId, linkId, firstAt: at, prefetch }], skipDuplicates: true }))) > 0) return 'new';
      if (prefetch) return 'repeat';
      const { count } = await db().mailClick.updateMany({ where: { sendId, linkId, prefetch: true }, data: { prefetch: false, firstAt: at } });
      return count > 0 ? 'new' : 'repeat';
    },

    openConversions: ({ after, limit }) =>
      db().mailSend.findMany({ where: { feature: { not: null }, convertedAt: null, conversionClosedAt: null, ...(after ? { id: { gt: after } } : {}) }, orderBy: { id: 'asc' }, take: limit }),

    markConverted: async (id, at) => (await db().mailSend.updateMany({ where: { id, convertedAt: null, conversionClosedAt: null }, data: { convertedAt: at } })).count > 0,

    closeConversion: async (id, at) => {
      await db().mailSend.updateMany({ where: { id, convertedAt: null, conversionClosedAt: null }, data: { conversionClosedAt: at } });
    },

    markOptedOut: async ({ userId, mail, at }) => {
      const last = await db().mailSend.findFirst({ where: { userId, mail }, orderBy: [{ sentAt: 'desc' }, { id: 'desc' }], select: { id: true } });
      if (last) await db().mailSend.updateMany({ where: { id: last.id, optedOutAt: null }, data: { optedOutAt: at } });
    },

    measurement: (windowDays) =>
      db().$queryRaw<MailCampaignRecord[]>`
        SELECT s."mail", s."campaign",
          count(*)::int AS "sent",
          count(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM "email_suppressions" x WHERE x."email" = u."email" AND x."createdAt" BETWEEN s."sentAt" AND s."sentAt" + make_interval(days => ${windowDays}::int)))::int AS "bounced",
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "mail_clicks" c WHERE c."sendId" = s."id" AND NOT c."prefetch"))::int AS "clicked",
          count(s."convertedAt")::int AS "converted",
          count(*) FILTER (WHERE s."optedOutAt" <= s."sentAt" + make_interval(days => ${windowDays}::int) OR EXISTS (
            SELECT 1 FROM "consent_events" e WHERE e."userId" = s."userId" AND e."consentId" = ${MARKETING_EMAIL_ID} AND e."choice" = 'NO' AND e."source" = 'unsubscribe'
              AND e."at" BETWEEN s."sentAt" AND s."sentAt" + make_interval(days => ${windowDays}::int)))::int AS "optedOut",
          max(s."sentAt") AS "lastSentAt"
        FROM "mail_sends" s JOIN "users" u ON u."id" = s."userId"
        GROUP BY s."mail", s."campaign"
        ORDER BY "lastSentAt" DESC, s."mail" ASC, s."campaign" DESC`,

    sentFeatures: async (userId, mail) => (await db().mailSend.findMany({ where: { userId, mail, feature: { not: null } }, distinct: ['feature'], select: { feature: true }, orderBy: { feature: 'asc' } })).map((r) => r.feature!),

    prune: async (before) => (await db().mailSend.deleteMany({ where: { sentAt: { lt: before } } })).count,
  };
}
