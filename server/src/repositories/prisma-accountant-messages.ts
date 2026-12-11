import type { Prisma} from '@prisma/client';
import { type PrismaClient } from '@prisma/client';
import { UsageCapReached } from '../usage/cap-reached.js';
import { usageEvent } from '../usage/event.js';
import { recordUsageManyTx } from './prisma-usage.js';
import type {
  AccountantMessageBodies,
  AccountantMessageChannel,
  AccountantMessageDeliveryReason,
  AccountantMessageDeliveryStatus,
  AccountantMessageFilter,
  AccountantMessageLocale,
  AccountantMessageMuteSource,
  AccountantMessageRepository,
  AccountantMessageSendRecord,
  AccountantMessageSendStatus,
  ClaimedAccountantMessageDelivery,
  ReceivedAccountantMessage,
} from './ports.js';
import { translate } from './prisma.js';

/**
 * MUT-981 (epic MUT-977): accountant messages on Postgres.
 *
 * - A new send is checked and written under one advisory lock per accountant: the daily send cap, each client book's
 *   cadence and the monthly cap (`used + scheduled this month + n <= cap`) can't be passed by two sends at once.
 * - The dispatcher claims sends and deliveries with `FOR UPDATE SKIP LOCKED`, so two dispatchers never take the same one.
 * - Materializing a send counts its usage with the conditional counter (`count + n <= cap`, ADR-281 d6) in the same
 *   transaction as its messages; the unique (send, book, owner) and the (message, channel) key keep a retry from doubling.
 */

type Tx = Prisma.TransactionClient;

interface SendRow {
  id: string;
  accountantUserId: string;
  templateId: string | null;
  templateVersion: number | null;
  bodies: unknown;
  filter: unknown;
  status: string;
  failedReason: string | null;
  scheduledFor: Date;
  whatsapp: boolean;
  recipientProfileIds: string[];
  recipientCount: number;
  claimedAt: Date | null;
  materializedAt: Date | null;
  createdAt: Date;
  sentAt: Date | null;
  cancelledAt: Date | null;
}

const toSend = (r: SendRow): AccountantMessageSendRecord => ({
  id: r.id,
  accountantUserId: r.accountantUserId,
  templateId: r.templateId,
  templateVersion: r.templateVersion,
  bodies: (r.bodies ?? {}) as AccountantMessageBodies,
  filter: r.filter as AccountantMessageFilter,
  status: r.status as AccountantMessageSendStatus,
  failedReason: r.failedReason === 'CAPPED' ? 'CAPPED' : null,
  scheduledFor: r.scheduledFor,
  whatsapp: r.whatsapp,
  recipientProfileIds: [...(r.recipientProfileIds ?? [])],
  recipientCount: r.recipientCount,
  claimedAt: r.claimedAt,
  materializedAt: r.materializedAt,
  createdAt: r.createdAt,
  sentAt: r.sentAt,
  cancelledAt: r.cancelledAt,
});

const SEND_SELECT = {
  id: true,
  accountantUserId: true,
  templateId: true,
  templateVersion: true,
  bodies: true,
  filter: true,
  status: true,
  failedReason: true,
  scheduledFor: true,
  whatsapp: true,
  recipientProfileIds: true,
  recipientCount: true,
  claimedAt: true,
  materializedAt: true,
  createdAt: true,
  sentAt: true,
  cancelledAt: true,
} as const;

const toReceived = (m: { id: string; accountantUserId: string | null; accountantName: string; organizationId: string; body: string; createdAt: Date; readAt: Date | null }): ReceivedAccountantMessage => ({
  id: m.id,
  accountantUserId: m.accountantUserId,
  accountantName: m.accountantName,
  organizationId: m.organizationId,
  body: m.body,
  createdAt: m.createdAt,
  readAt: m.readAt,
});

async function lockAccountant(tx: Tx, accountantUserId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`accountant_messages:${accountantUserId}`}))`;
}

async function cadenceTx(tx: Tx, accountantUserId: string, organizationIds: readonly string[], w: { dayFrom: Date; dayTo: Date; weekFrom: Date; weekTo: Date }): Promise<Map<string, { day: number; week: number }>> {
  if (organizationIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<Array<{ id: string; day: bigint; week: bigint }>>`
    SELECT b.id::text AS id,
      count(*) FILTER (WHERE s."scheduledFor" >= ${w.dayFrom} AND s."scheduledFor" < ${w.dayTo}) AS day,
      count(*) FILTER (WHERE s."scheduledFor" >= ${w.weekFrom} AND s."scheduledFor" < ${w.weekTo}) AS week
    FROM unnest(${[...organizationIds]}::uuid[]) AS b(id)
    JOIN "accountant_message_sends" s ON s."accountantUserId" = ${accountantUserId}::uuid AND s."status" IN ('SCHEDULED', 'SENDING', 'SENT') AND b.id = ANY (s."recipientProfileIds")
      AND s."scheduledFor" >= LEAST(${w.dayFrom}, ${w.weekFrom}) AND s."scheduledFor" < GREATEST(${w.dayTo}, ${w.weekTo})
    GROUP BY b.id`;
  return new Map(rows.filter((r) => Number(r.day) > 0 || Number(r.week) > 0).map((r) => [r.id, { day: Number(r.day), week: Number(r.week) }]));
}

async function pendingTx(tx: Tx, accountantUserId: string, w: { monthFrom: Date; monthTo: Date; dayFrom: Date; dayTo: Date }): Promise<{ scheduledThisMonth: number; sendsToday: number }> {
  const [row] = await tx.$queryRaw<Array<{ scheduled: bigint | null; today: bigint }>>`
    SELECT
      sum("recipientCount") FILTER (WHERE "status" = 'SCHEDULED' AND "scheduledFor" >= ${w.monthFrom} AND "scheduledFor" < ${w.monthTo}) AS scheduled,
      count(*) FILTER (WHERE "createdAt" >= ${w.dayFrom} AND "createdAt" < ${w.dayTo}) AS today
    FROM "accountant_message_sends" WHERE "accountantUserId" = ${accountantUserId}::uuid`;
  return { scheduledThisMonth: Number(row?.scheduled ?? 0), sendsToday: Number(row?.today ?? 0) };
}

/** A send with nothing PENDING left, once its messages are written, is SENT. */
async function closeIfDoneTx(tx: Tx, sendId: string, at: Date): Promise<void> {
  await tx.$executeRaw`
    UPDATE "accountant_message_sends" s SET "status" = 'SENT', "sentAt" = ${at}
    WHERE s."id" = ${sendId}::uuid AND s."status" = 'SENDING' AND s."materializedAt" IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM "accountant_messages" m JOIN "accountant_message_deliveries" d ON d."legacyMessageId" = m."id"
        WHERE m."sendId" = s."id" AND d."status" = 'PENDING')`;
}

export function prismaAccountantMessages(client: () => PrismaClient): AccountantMessageRepository {
  return {
    createSend: (input, limits) =>
      translate(() =>
        client().$transaction(async (tx) => {
          await lockAccountant(tx, input.accountantUserId);
          const existing = await tx.accountantMessageSend.findUnique({ where: { idempotencyKeyDigest: input.idempotencyKeyDigest }, select: SEND_SELECT });
          if (existing) return { kind: 'duplicate' as const, send: toSend(existing) };
          const { scheduledThisMonth, sendsToday } = await pendingTx(tx, input.accountantUserId, limits);
          if (sendsToday >= limits.dailySends) return { kind: 'daily_cap' as const, sendsToday };
          const cadence = await cadenceTx(tx, input.accountantUserId, input.recipientProfileIds, limits.cadence);
          const full = input.recipientProfileIds.filter((id) => {
            const c = cadence.get(id);
            return !!c && (c.day >= limits.cadence.perDay || c.week >= limits.cadence.perWeek);
          });
          if (full.length > 0) return { kind: 'cadence' as const, profileIds: full };
          const counter = await tx.usageCounter.findUnique({ where: { subjectKey_month_meter: { subjectKey: limits.subjectKey, month: limits.month, meter: 'ACCT_MESSAGES' } }, select: { count: true } });
          const used = counter?.count ?? 0;
          const n = input.recipientProfileIds.length;
          if (limits.cap !== null && used + scheduledThisMonth + n > limits.cap) return { kind: 'over_cap' as const, used, scheduled: scheduledThisMonth, cap: limits.cap };
          const row = await tx.accountantMessageSend.create({
            data: {
              id: input.id,
              accountantUserId: input.accountantUserId,
              templateId: input.templateId,
              templateVersion: input.templateVersion,
              bodies: input.bodies as Prisma.InputJsonValue,
              filter: input.filter as unknown as Prisma.InputJsonValue,
              status: 'SCHEDULED',
              scheduledFor: input.scheduledFor,
              whatsapp: input.whatsapp,
              recipientProfileIds: [...input.recipientProfileIds],
              recipientCount: n,
              idempotencyKeyDigest: input.idempotencyKeyDigest,
              createdAt: input.at,
            },
            select: SEND_SELECT,
          });
          return { kind: 'created' as const, send: toSend(row) };
        }),
      ),

    getSend: async (accountantUserId, id) => {
      const row = await client().accountantMessageSend.findFirst({ where: { id, accountantUserId }, select: SEND_SELECT });
      return row ? toSend(row) : null;
    },

    listSends: async ({ accountantUserId, state, limit, after }) => {
      const scheduled = state === 'scheduled';
      const where: Prisma.AccountantMessageSendWhereInput = { accountantUserId, status: scheduled ? 'SCHEDULED' : { not: 'SCHEDULED' } };
      const order: Prisma.AccountantMessageSendOrderByWithRelationInput[] = scheduled ? [{ scheduledFor: 'asc' }, { id: 'asc' }] : [{ scheduledFor: 'desc' }, { id: 'desc' }];
      if (after) {
        const anchor = await client().accountantMessageSend.findFirst({ where: { id: after, accountantUserId }, select: { scheduledFor: true, id: true } });
        if (!anchor) return { items: [], nextAfter: null };
        where.OR = scheduled
          ? [{ scheduledFor: { gt: anchor.scheduledFor } }, { scheduledFor: anchor.scheduledFor, id: { gt: anchor.id } }]
          : [{ scheduledFor: { lt: anchor.scheduledFor } }, { scheduledFor: anchor.scheduledFor, id: { lt: anchor.id } }];
      }
      const rows = await client().accountantMessageSend.findMany({ where, orderBy: order, take: limit + 1, select: SEND_SELECT });
      const page = rows.slice(0, limit);
      return { items: page.map(toSend), nextAfter: rows.length > limit && page.length > 0 ? page.at(-1)!.id : null };
    },

    rowsOf: async (sendId) => {
      const rows = await client().accountantMessage.findMany({
        where: { sendId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, organizationId: true, recipientUserId: true, locale: true, missingVars: true, readAt: true },
      });
      // MUT-1711: a row's deliveries are the ones naming it as their per-owner row (they may point at its thread message).
      const deliveryRows = rows.length === 0 ? [] : await client().accountantMessageDelivery.findMany({ where: { legacyMessageId: { in: rows.map((m) => m.id) } } });
      const deliveriesOf = new Map<string, typeof deliveryRows>();
      for (const d of deliveryRows) deliveriesOf.set(d.legacyMessageId!, [...(deliveriesOf.get(d.legacyMessageId!) ?? []), d]);
      const order: Record<string, number> = { APP: 0, PUSH: 1, EMAIL: 2, WHATSAPP: 3 };
      return rows.map((m) => ({
        messageId: m.id,
        organizationId: m.organizationId,
        recipientUserId: m.recipientUserId,
        locale: m.locale as AccountantMessageLocale,
        missingVars: [...m.missingVars],
        readAt: m.readAt,
        deliveries: [...(deliveriesOf.get(m.id) ?? [])]
          .sort((a, b) => (order[a.channel] ?? 9) - (order[b.channel] ?? 9))
          .map((d) => ({ channel: d.channel as AccountantMessageChannel, status: d.status as AccountantMessageDeliveryStatus, reason: d.reason as AccountantMessageDeliveryReason | null, notBefore: d.notBefore, attempts: d.attempts, updatedAt: d.updatedAt })),
      }));
    },

    cancel: async ({ accountantUserId, id, at }) => {
      const { count } = await client().accountantMessageSend.updateMany({ where: { id, accountantUserId, status: 'SCHEDULED' }, data: { status: 'CANCELLED', cancelledAt: at } });
      if (count > 0) return 'cancelled';
      const exists = await client().accountantMessageSend.findFirst({ where: { id, accountantUserId }, select: { id: true } });
      return exists ? 'not_scheduled' : 'not_found';
    },

    cadenceOf: (accountantUserId, organizationIds, window) => client().$transaction((tx) => cadenceTx(tx, accountantUserId, organizationIds, window)),

    pendingOf: (accountantUserId, window) => client().$transaction((tx) => pendingTx(tx, accountantUserId, window)),

    claimDue: async ({ now, staleBefore, limit }) => {
      const rows = await client().$queryRaw<SendRow[]>`
        UPDATE "accountant_message_sends" SET "status" = 'SENDING', "claimedAt" = ${now}
        WHERE "id" IN (
          SELECT "id" FROM "accountant_message_sends"
          WHERE ("status" = 'SCHEDULED' AND "scheduledFor" <= ${now}) OR ("status" = 'SENDING' AND "materializedAt" IS NULL AND "claimedAt" < ${staleBefore})
          ORDER BY "scheduledFor", "id" LIMIT ${limit} FOR UPDATE SKIP LOCKED)
        RETURNING "id", "accountantUserId", "templateId", "templateVersion", "bodies", "filter", "status", "failedReason", "scheduledFor", "whatsapp",
          "recipientProfileIds"::text[] AS "recipientProfileIds", "recipientCount", "claimedAt", "materializedAt", "createdAt", "sentAt", "cancelledAt"`;
      return rows.sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime() || a.id.localeCompare(b.id)).map(toSend);
    },

    createTest: ({ accountantUserId, message: m, dailyTests, dayFrom, dayTo, at }) =>
      translate(() =>
        client().$transaction(async (tx) => {
          await lockAccountant(tx, accountantUserId);
          const testsToday = await tx.accountantMessage.count({ where: { sendId: null, accountantUserId, recipientUserId: accountantUserId, createdAt: { gte: dayFrom, lt: dayTo } } });
          if (testsToday >= dailyTests) return { kind: 'daily_cap' as const, testsToday };
          await tx.accountantMessage.create({
            data: { id: m.id, sendId: null, organizationId: m.organizationId, recipientUserId: m.recipientUserId, accountantUserId, accountantName: m.accountantName, locale: m.locale, body: m.body, missingVars: [...m.missingVars], createdAt: at },
          });
          await tx.accountantMessageDelivery.createMany({ data: m.deliveries.map((d) => ({ messageId: m.id, recipientUserId: m.recipientUserId, legacyMessageId: m.id, channel: d.channel, status: d.status, reason: d.reason, notBefore: d.notBefore, updatedAt: at })) });
          return { kind: 'created' as const };
        }),
      ),

    materialize: async ({ sendId, messages, usage, at }) => {
      try {
        return await translate(() =>
          client().$transaction(async (tx) => {
            const [send] = await tx.$queryRaw<Array<{ status: string; materializedAt: Date | null; accountantUserId: string }>>`
              SELECT "status", "materializedAt", "accountantUserId"::text AS "accountantUserId" FROM "accountant_message_sends" WHERE "id" = ${sendId}::uuid FOR UPDATE`;
            if (!send || send.status !== 'SENDING') return { kind: 'not_sending' as const };
            if (send.materializedAt !== null) return { kind: 'already' as const };
            const events = usage.organizationIds.map((organizationId) => usageEvent(usage.stamp, { kind: 'ACCOUNTANT_MESSAGE', detail: null, entityKey: `${sendId}:${organizationId}`, organizationId }, at));
            await recordUsageManyTx(tx, events, usage.cap);
            await tx.accountantMessage.createMany({
              data: messages.map((m) => ({ id: m.id, sendId, organizationId: m.organizationId, recipientUserId: m.recipientUserId, accountantUserId: send.accountantUserId, accountantName: m.accountantName, locale: m.locale, body: m.body, missingVars: [...m.missingVars], createdAt: at })),
              skipDuplicates: true,
            });
            const written = await tx.accountantMessage.findMany({ where: { sendId, id: { in: messages.map((m) => m.id) } }, select: { id: true } });
            const mine = new Set(written.map((w) => w.id));
            const deliveries = messages.filter((m) => mine.has(m.id)).flatMap((m) => m.deliveries.map((d) => ({ messageId: m.id, recipientUserId: m.recipientUserId, legacyMessageId: m.id, channel: d.channel, status: d.status, reason: d.reason, notBefore: d.notBefore, updatedAt: at })));
            await tx.accountantMessageDelivery.createMany({ data: deliveries, skipDuplicates: true });
            const pending = deliveries.filter((d) => d.status === 'PENDING').length;
            await tx.accountantMessageSend.update({ where: { id: sendId }, data: { materializedAt: at, ...(pending === 0 ? { status: 'SENT', sentAt: at } : {}) } });
            return { kind: 'materialized' as const, messages: mine.size, pending };
          }),
        );
      } catch (err) {
        if (!(err instanceof UsageCapReached)) throw err;
        // Nothing was written: the send fails as a whole (no client gets part of a send).
        await client().accountantMessageSend.updateMany({ where: { id: sendId, status: 'SENDING', materializedAt: null }, data: { status: 'FAILED', failedReason: 'CAPPED' } });
        return { kind: 'capped', used: err.used, cap: err.cap };
      }
    },

    claimDeliveries: async ({ now, leaseUntil, limit }) => {
      const rows = await client().$queryRaw<Array<{ messageId: string; recipientUserId: string; legacyMessageId: string | null; channel: string; attempts: number }>>`
        UPDATE "accountant_message_deliveries" d SET "leaseUntil" = ${leaseUntil}, "attempts" = d."attempts" + 1
        WHERE (d."messageId", d."recipientUserId", d."channel") IN (
          SELECT "messageId", "recipientUserId", "channel" FROM "accountant_message_deliveries"
          WHERE "status" = 'PENDING' AND "channel" <> 'APP' AND ("notBefore" IS NULL OR "notBefore" <= ${now}) AND ("leaseUntil" IS NULL OR "leaseUntil" < ${now})
          ORDER BY "notBefore" NULLS FIRST, "messageId", "recipientUserId", "channel" LIMIT ${limit} FOR UPDATE SKIP LOCKED)
        RETURNING d."messageId"::text AS "messageId", d."recipientUserId"::text AS "recipientUserId", d."legacyMessageId"::text AS "legacyMessageId", d."channel", d."attempts"`;
      if (rows.length === 0) return [];
      // MUT-1711: the push and the mail carry the reader's own row while it exists (byte for byte as before); a message
      // written in a thread only carries the thread message, in the reader's language.
      const legacyIds = [...new Set(rows.flatMap((r) => (r.legacyMessageId ? [r.legacyMessageId] : [])))];
      const threadIds = [...new Set(rows.filter((r) => !r.legacyMessageId).map((r) => r.messageId))];
      const movedIds = [...new Set(rows.filter((r) => r.legacyMessageId).map((r) => r.messageId))];
      const [legacy, threadMessages, readers, moved] = await Promise.all([
        legacyIds.length ? client().accountantMessage.findMany({ where: { id: { in: legacyIds } } }) : [],
        threadIds.length ? client().supportMessage.findMany({ where: { id: { in: threadIds }, thread: { kind: { not: 'support' } } }, include: { thread: true } }) : [],
        threadIds.length ? client().user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.recipientUserId))] } }, select: { id: true, locale: true } }) : [],
        // MUT-1732: a moved row's thread, for the push's `threadId` (a row written with the switch off names no thread).
        movedIds.length ? client().supportMessage.findMany({ where: { id: { in: movedIds } }, select: { id: true, threadId: true } }) : [],
      ]);
      const legacyById = new Map(legacy.map((m) => [m.id, m]));
      const threadById = new Map(threadMessages.map((m) => [m.id, m]));
      const threadOfMoved = new Map(moved.map((m) => [m.id, m.threadId]));
      const localeOf = new Map(readers.map((u) => [u.id, messageLocaleOf(u.locale)]));
      const claimed: ClaimedAccountantMessageDelivery[] = [];
      for (const r of rows) {
        const base = { messageId: r.messageId, recipientUserId: r.recipientUserId, channel: r.channel as ClaimedAccountantMessageDelivery['channel'], attempts: r.attempts, leaseUntil };
        const m = r.legacyMessageId ? legacyById.get(r.legacyMessageId) : undefined;
        if (m) {
          claimed.push({ ...base, contentId: m.id, sendId: m.sendId, organizationId: m.organizationId, accountantUserId: m.accountantUserId, accountantName: m.accountantName, locale: m.locale as AccountantMessageLocale, body: m.body, fromClient: false, threadId: threadOfMoved.get(r.messageId) ?? null });
          continue;
        }
        const t = r.legacyMessageId ? undefined : threadById.get(r.messageId);
        if (t && t.thread.organizationId) {
          claimed.push({ ...base, contentId: t.id, sendId: t.sendId, organizationId: t.thread.organizationId, accountantUserId: t.authorUserId, accountantName: t.authorName ?? '', locale: localeOf.get(r.recipientUserId) ?? 'ar', body: t.body, fromClient: t.authorKind === 'person', threadId: t.threadId });
          continue;
        }
        // Its message went (the profile or the reader's row was deleted): nothing to send, never held again.
        await client().accountantMessageDelivery.updateMany({ where: { messageId: r.messageId, recipientUserId: r.recipientUserId, channel: r.channel, status: 'PENDING' }, data: { status: 'SKIPPED', reason: 'INACTIVE', leaseUntil: null, updatedAt: now } });
      }
      return claimed;
    },

    finishDelivery: ({ messageId, recipientUserId, channel, leaseUntil, status, reason, providerRef, at }) =>
      client().$transaction(async (tx) => {
        const { count } = await tx.accountantMessageDelivery.updateMany({ where: { messageId, recipientUserId, channel, status: 'PENDING', leaseUntil }, data: { status, reason, providerRef, leaseUntil: null, updatedAt: at } });
        if (count === 0) return false;
        const row = await tx.accountantMessageDelivery.findUnique({ where: { messageId_recipientUserId_channel: { messageId, recipientUserId, channel } }, select: { legacyMessageId: true } });
        const sendId = row?.legacyMessageId
          ? (await tx.accountantMessage.findUnique({ where: { id: row.legacyMessageId }, select: { sendId: true } }))?.sendId
          : (await tx.supportMessage.findUnique({ where: { id: messageId }, select: { sendId: true } }))?.sendId;
        if (sendId) await closeIfDoneTx(tx, sendId, at);
        return true;
      }),

    retry: ({ accountantUserId, sendId, messageId, notBefore, at }) =>
      client().$transaction(async (tx) => {
        const message = await tx.accountantMessage.findFirst({ where: { id: messageId, sendId, send: { accountantUserId } }, select: { id: true } });
        if (!message) return 'not_found' as const;
        const { count } = await tx.accountantMessageDelivery.updateMany({
          where: { legacyMessageId: messageId, status: 'FAILED', OR: [{ reason: null }, { reason: { not: 'SUPPRESSED' } }] },
          data: { status: 'PENDING', reason: notBefore ? 'QUIET_HOURS_DEFERRED' : null, notBefore, leaseUntil: null, attempts: 0, updatedAt: at },
        });
        if (count === 0) return 'nothing_to_retry' as const;
        await tx.accountantMessageSend.updateMany({ where: { id: sendId, status: 'SENT' }, data: { status: 'SENDING', claimedAt: at } });
        return 'retried' as const;
      }),

    listReceived: async ({ recipientUserId, limit, before }) => {
      const rows = await client().accountantMessage.findMany({
        where: { recipientUserId, ...(before ? { OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }] } : {}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
      });
      return rows.map(toReceived);
    },

    getReceived: async (recipientUserId, id) => {
      const row = await client().accountantMessage.findFirst({ where: { id, recipientUserId } });
      return row ? toReceived(row) : null;
    },

    markRead: async ({ recipientUserId, id, at }) => {
      await client().accountantMessage.updateMany({ where: { id, recipientUserId, readAt: null }, data: { readAt: at } });
      return (await client().accountantMessage.count({ where: { id, recipientUserId } })) > 0;
    },

    unreadCount: (recipientUserId) => client().accountantMessage.count({ where: { recipientUserId, readAt: null } }),

    listMutes: async (recipientUserId) => {
      const rows = await client().accountantMessageMute.findMany({ where: { recipientUserId }, orderBy: [{ createdAt: 'asc' }, { accountantUserId: 'asc' }] });
      return rows.map((r) => ({ accountantUserId: r.accountantUserId, source: r.source as AccountantMessageMuteSource, blockedAt: r.blockedAt, createdAt: r.createdAt }));
    },

    // MUT-1711: an unmute keeps a block (the row becomes the block's alone); a mute on a block-only row makes it a mute too.
    setMute: async ({ recipientUserId, accountantUserId, muted, source, at }) => {
      if (!muted) {
        await client().accountantMessageMute.deleteMany({ where: { recipientUserId, accountantUserId, blockedAt: null } });
        await client().accountantMessageMute.updateMany({ where: { recipientUserId, accountantUserId, blockedAt: { not: null } }, data: { source: 'BLOCK' } });
        return;
      }
      await translate(() => client().accountantMessageMute.createMany({ data: [{ recipientUserId, accountantUserId, source, createdAt: at }], skipDuplicates: true }));
      await client().accountantMessageMute.updateMany({ where: { recipientUserId, accountantUserId, source: 'BLOCK' }, data: { source } });
    },

    pendingPushTimes: async (recipientUserId, { from, to }) => {
      const rows = await client().accountantMessageDelivery.findMany({
        where: { channel: 'PUSH', status: 'PENDING', notBefore: { not: null, lte: to }, recipientUserId },
        select: { notBefore: true },
        orderBy: { notBefore: 'asc' },
      });
      return rows.map((r) => new Date(Math.max(r.notBefore!.getTime(), from.getTime())));
    },

    mutedAmong: async (accountantUserId, recipientUserIds) => {
      if (recipientUserIds.length === 0) return new Set();
      const rows = await client().accountantMessageMute.findMany({ where: { accountantUserId, recipientUserId: { in: [...recipientUserIds] } }, select: { recipientUserId: true } });
      return new Set(rows.map((r) => r.recipientUserId));
    },

    prune: async (before) => {
      const deliveries = await client().accountantMessageDelivery.deleteMany({ where: { updatedAt: { lt: before }, status: { not: 'PENDING' } } });
      const sends = await client().accountantMessageSend.deleteMany({ where: { createdAt: { lt: before }, status: { notIn: ['SCHEDULED', 'SENDING'] } } });
      return { sends: sends.count, deliveries: deliveries.count };
    },

    // ---- MUT-1711 (ADR-508) ----

    toThreads: async ({ sendId }) => {
      const [row] = sendId
        ? await client().$queryRaw<Array<{ moved: number }>>`SELECT mut1711_backfill_accountant_threads(${sendId}::uuid) AS "moved"`
        : await client().$queryRaw<Array<{ moved: number }>>`SELECT mut1711_backfill_accountant_threads() AS "moved"`;
      return Number(row?.moved ?? 0);
    },

    recordDeliveries: async (rows, at) => {
      if (rows.length === 0) return;
      await client().accountantMessageDelivery.createMany({ data: rows.map((d) => ({ ...d, legacyMessageId: null, updatedAt: at })), skipDuplicates: true });
    },

    coveredNotices: async ({ threadId, recipientUserId, since }) => {
      const rows = await client().$queryRaw<Array<{ channel: string }>>`
        SELECT DISTINCT d."channel" FROM "accountant_message_deliveries" d
        JOIN "support_messages" m ON m."id" = d."messageId"
        WHERE m."threadId" = ${threadId}::uuid AND d."recipientUserId" = ${recipientUserId}::uuid AND d."legacyMessageId" IS NULL
          AND d."channel" IN ('PUSH', 'EMAIL') AND (d."status" = 'PENDING' OR (d."status" = 'SENT' AND d."updatedAt" >= ${since}))`;
      return new Set(rows.map((r) => r.channel as 'PUSH' | 'EMAIL'));
    },

    blockedAmong: async (accountantUserId, recipientUserIds) => {
      if (recipientUserIds.length === 0) return new Set();
      const rows = await client().accountantMessageMute.findMany({ where: { accountantUserId, recipientUserId: { in: [...recipientUserIds] }, blockedAt: { not: null } }, select: { recipientUserId: true } });
      return new Set(rows.map((r) => r.recipientUserId));
    },

    setBlock: async ({ recipientUserId, accountantUserId, blocked, at }) => {
      if (!blocked) {
        await client().accountantMessageMute.deleteMany({ where: { recipientUserId, accountantUserId, source: 'BLOCK' } });
        await client().accountantMessageMute.updateMany({ where: { recipientUserId, accountantUserId }, data: { blockedAt: null } });
        return;
      }
      await translate(() => client().accountantMessageMute.createMany({ data: [{ recipientUserId, accountantUserId, source: 'BLOCK', blockedAt: at, createdAt: at }], skipDuplicates: true }));
      await client().accountantMessageMute.updateMany({ where: { recipientUserId, accountantUserId, blockedAt: null }, data: { blockedAt: at } });
    },

    markReadUpTo: async ({ recipientUserId, organizationId, accountantUserId, at }) => {
      await client().accountantMessage.updateMany({ where: { recipientUserId, organizationId, accountantUserId, readAt: null, createdAt: { lte: at } }, data: { readAt: at } });
    },

    listOwnTests: async ({ accountantUserId, limit, before }) => {
      const rows = await client().accountantMessage.findMany({
        where: { sendId: null, accountantUserId, recipientUserId: accountantUserId, ...(before ? { OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }] } : {}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
      });
      return rows.map(toReceived);
    },

    threadMessageIdOf: async (recipientUserId, legacyId) => {
      const row = await client().accountantMessage.findFirst({ where: { id: legacyId, recipientUserId }, select: { id: true, sendId: true, organizationId: true } });
      if (!row) return null;
      if (!row.sendId) return row.id;
      const first = await client().accountantMessage.findFirst({ where: { sendId: row.sendId, organizationId: row.organizationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
      return first?.id ?? null;
    },
  };
}

/** MUT-1711: the language a thread message's push and mail use for a reader (their account's, as ar | en | he). */
function messageLocaleOf(locale: string): AccountantMessageLocale {
  return locale === 'en' || locale === 'he' ? locale : 'ar';
}
