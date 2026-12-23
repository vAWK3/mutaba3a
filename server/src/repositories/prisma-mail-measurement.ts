import type { PrismaClient } from '@prisma/client';
import { MARKETING_EMAIL_ID } from '../consent/marketing-email.js';
import type { MailCampaignRecord, MailMeasurementRepository } from './ports.js';

/** MUT-2052 (ADR-745): the campaign sends and clicks on Postgres. Every write is one statement, so two of the same change it once. */
export function prismaMailMeasurement(db: () => PrismaClient): MailMeasurementRepository {
  return {
    // From `users`, so a person erased while their mail was on its way is no error.
    recordSend: async (s) =>
      (await db().$executeRaw`
        INSERT INTO "mail_sends" ("id", "userId", "mail", "campaign", "feature", "locale", "sentAt")
        SELECT ${s.id}::uuid, "id", ${s.mail}::varchar, ${s.campaign}::varchar, ${s.feature}::varchar, ${s.locale}::varchar, ${s.sentAt}::timestamp FROM "users" WHERE "id" = ${s.userId}::uuid
        ON CONFLICT ("id") DO NOTHING`) > 0,

    sendOf: (id) => db().mailSend.findUnique({ where: { id } }),

    recordClick: async ({ sendId, linkId, at, prefetch }) => {
      const written = await db().$executeRaw`
        INSERT INTO "mail_clicks" ("sendId", "linkId", "firstAt", "prefetch")
        SELECT "id", ${linkId}::varchar, ${at}::timestamp, ${prefetch}::boolean FROM "mail_sends" WHERE "id" = ${sendId}::uuid
        ON CONFLICT ("sendId", "linkId") DO UPDATE SET "firstAt" = EXCLUDED."firstAt", "prefetch" = false
        WHERE "mail_clicks"."prefetch" AND NOT EXCLUDED."prefetch"`;
      return written > 0 ? 'new' : 'repeat';
    },

    openConversions: ({ after, limit }) =>
      db().mailSend.findMany({ where: { feature: { not: null }, convertedAt: null, conversionClosedAt: null, ...(after ? { id: { gt: after } } : {}) }, orderBy: { id: 'asc' }, take: limit }),

    markConverted: async (id, at) => (await db().mailSend.updateMany({ where: { id, convertedAt: null, conversionClosedAt: null }, data: { convertedAt: at } })).count > 0,

    closeConversion: async (id, at) => {
      await db().mailSend.updateMany({ where: { id, convertedAt: null, conversionClosedAt: null }, data: { conversionClosedAt: at } });
    },

    measurement: (windowDays) =>
      db().$queryRaw<MailCampaignRecord[]>`
        SELECT s."mail", s."campaign",
          count(*)::int AS "sent",
          count(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM "email_suppressions" x WHERE x."email" = u."email" AND x."createdAt" BETWEEN s."sentAt" AND s."sentAt" + make_interval(days => ${windowDays}::int)))::int AS "bounced",
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "mail_clicks" c WHERE c."sendId" = s."id" AND NOT c."prefetch"))::int AS "clicked",
          count(s."convertedAt")::int AS "converted",
          count(*) FILTER (WHERE EXISTS (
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
