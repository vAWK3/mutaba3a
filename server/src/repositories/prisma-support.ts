import { Prisma, type PrismaClient, type SupportCall, type SupportMessage, type SupportSavedReply, type SupportSettings, type SupportThread } from '@prisma/client';
import { DEFAULT_CALL_ALLOWANCE, defaultSupportSettings, type SUPPORT_CALL_PLANS, type SupportCallAllowance, type SupportReplyName, type SupportSettingsRecord } from '../support/settings.js';
import type { SupportCallRecord, SupportMessageRecord, SupportRepository, SupportSavedReplyRecord, SupportThreadPatch, SupportThreadRecord } from '../support/records.js';
import type { JsonObject, UserLocale } from './ports.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470): the support desk on Postgres. A message and its thread's patch are one
 * transaction; the hour's audited read is one conditional upsert (two tabs never both claim it).
 */
const SETTINGS_ID = 1;

function toThread(row: SupportThread): SupportThreadRecord {
  return {
    id: row.id,
    userId: row.userId,
    organizationId: row.organizationId,
    requesterEmail: row.requesterEmail,
    locale: row.locale as UserLocale,
    category: row.category,
    priority: row.priority,
    status: row.status,
    outcome: row.outcome,
    ownerId: row.ownerId,
    channel: row.channel,
    context: (row.context as JsonObject | null) ?? null,
    replyBy: row.replyBy,
    firstReplyAt: row.firstReplyAt,
    lastMessageAt: row.lastMessageAt,
    personSeenAt: row.personSeenAt,
    nudgedAt: row.nudgedAt,
    lateNudgedAt: row.lateNudgedAt,
    incidentLink: row.incidentLink,
    replyTokenHash: row.replyTokenHash,
    unverifiedSender: row.unverifiedSender,
    closedAt: row.closedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const toMessage = (row: SupportMessage): SupportMessageRecord => ({
  id: row.id,
  threadId: row.threadId,
  authorKind: row.authorKind,
  authorUserId: row.authorUserId,
  kind: row.kind,
  body: row.body,
  draftUsed: row.draftUsed,
  externalId: row.externalId,
  createdAt: row.createdAt,
});

const toReply = (row: SupportSavedReply): SupportSavedReplyRecord => ({ id: row.id, title: row.title, body: (row.body ?? {}) as SupportSavedReplyRecord['body'], createdAt: row.createdAt, updatedAt: row.updatedAt });

const toSettings = (row: SupportSettings): SupportSettingsRecord => ({
  timezone: row.timezone,
  workingDays: [...row.workingDays],
  startMinute: row.startMinute,
  endMinute: row.endMinute,
  holidays: [...row.holidays],
  replyName: row.replyName as SupportReplyName,
  retentionMonths: row.retentionMonths,
  screenshotRetentionMonths: row.screenshotRetentionMonths,
  hourlyCostMinor: row.hourlyCostMinor,
  callAllowance: allowanceOf(row.callAllowance),
  updatedAt: row.updatedAt,
});

/** MUT-1245: the stored jsonb, read defensively: a missing or malformed plan is the default's value. */
function allowanceOf(value: Prisma.JsonValue): SupportCallAllowance {
  const stored = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const pick = (plan: (typeof SUPPORT_CALL_PLANS)[number]) => {
    const v = stored[plan];
    return v === null ? null : typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : DEFAULT_CALL_ALLOWANCE[plan];
  };
  return { starter: pick('starter'), solo: pick('solo'), business: pick('business'), firm: pick('firm') };
}

const toCall = (row: SupportCall): SupportCallRecord => ({
  id: row.id,
  threadId: row.threadId,
  messageId: row.messageId,
  kind: row.kind,
  status: row.status,
  link: row.link,
  slots: [...row.slots].sort((a, b) => a.getTime() - b.getTime()),
  pickedAt: row.pickedAt,
  slotAt: row.slotAt,
  phone: row.phone,
  quoteMinor: row.quoteMinor,
  quoteCurrency: row.quoteCurrency,
  outcomeNote: row.outcomeNote,
  exception: row.exception,
  offeredByUserId: row.offeredByUserId,
  remindedAt: row.remindedAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

/** The patch as Prisma data: absent keys stay out, so they stay unchanged. */
function patchData(patch: SupportThreadPatch, at: Date): Prisma.SupportThreadUncheckedUpdateInput {
  const data: Prisma.SupportThreadUncheckedUpdateInput = { updatedAt: at };
  for (const [key, value] of Object.entries(patch)) if (value !== undefined) (data as Record<string, unknown>)[key] = value;
  return data;
}

export function prismaSupport(db: () => PrismaClient): SupportRepository {
  return {
    createThread: async ({ thread, message }) => {
      const row = await db().supportThread.create({
        data: { ...thread, context: thread.context ?? Prisma.DbNull, updatedAt: thread.createdAt, messages: { create: [{ ...message }] } },
        include: { messages: true },
      });
      return { thread: toThread(row), message: toMessage(row.messages[0]!) };
    },

    getThread: async (id) => {
      const row = await db().supportThread.findUnique({ where: { id } });
      return row ? toThread(row) : null;
    },

    listMine: async ({ userId, limit, after }) =>
      (
        await db().supportThread.findMany({
          where: { userId, ...(after ? { OR: [{ lastMessageAt: { lt: after.lastMessageAt } }, { lastMessageAt: after.lastMessageAt, id: { lt: after.id } }] } : {}) },
          orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
          take: limit,
        })
      ).map(toThread),

    // MUT-1464 (ADR-479): one EXISTS, threads by the person (support_threads_userId_lastMessageAt_idx) then each thread's messages (support_messages_threadId_createdAt_idx).
    hasUnreadReply: async (userId) => {
      const [row] = await db().$queryRaw<Array<{ unread: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM "support_threads" t
          WHERE t."userId" = ${userId}::uuid
            AND EXISTS (
              SELECT 1 FROM "support_messages" m
              WHERE m."threadId" = t."id" AND m."authorKind" = 'staff' AND m."kind" = 'reply'
                AND (t."personSeenAt" IS NULL OR m."createdAt" > t."personSeenAt")
            )
        ) AS "unread"`;
      return row?.unread ?? false;
    },

    queue: async ({ ownerId, unassigned, priority, statuses, limit, after }) =>
      (
        await db().supportThread.findMany({
          where: {
            status: { in: [...statuses] },
            ...(ownerId !== undefined ? { ownerId } : unassigned ? { ownerId: null } : {}),
            ...(priority ? { priority } : {}),
            ...(after ? { OR: [{ replyBy: { gt: after.replyBy } }, { replyBy: after.replyBy, id: { gt: after.id } }] } : {}),
          },
          orderBy: [{ replyBy: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toThread),

    messages: async (threadId, { includeNotes }) =>
      (await db().supportMessage.findMany({ where: { threadId, ...(includeNotes ? {} : { kind: { not: 'note' } }) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toMessage),

    appendMessage: async ({ threadId, message, patch }) =>
      db().$transaction(async (tx) => {
        const exists = await tx.supportThread.findUnique({ where: { id: threadId }, select: { id: true } });
        if (!exists) return null;
        const created = await tx.supportMessage.create({ data: { ...message, threadId } });
        const thread = await tx.supportThread.update({ where: { id: threadId }, data: patchData(patch, message.createdAt) });
        return { thread: toThread(thread), message: toMessage(created) };
      }),

    byReplyTokenHash: async (hash) => {
      const row = await db().supportThread.findUnique({ where: { replyTokenHash: hash } });
      return row ? toThread(row) : null;
    },

    externalIdSeen: async (externalId) => (await db().supportMessage.count({ where: { externalId } })) > 0,

    updateThread: async (id, patch, at) => {
      const { count } = await db().supportThread.updateMany({ where: { id }, data: patchData(patch, at) as Prisma.SupportThreadUncheckedUpdateManyInput });
      if (count === 0) return null;
      const row = await db().supportThread.findUnique({ where: { id } });
      return row ? toThread(row) : null;
    },

    claimView: async ({ threadId, operatorUserId, at, since }) => {
      // Inserts the first read, or moves an older-than-the-hour one forward; a read inside the hour changes nothing.
      const changed = await db().$executeRaw`
        INSERT INTO "support_thread_views" ("threadId", "operatorUserId", "viewedAt") VALUES (${threadId}::uuid, ${operatorUserId}::uuid, ${at})
        ON CONFLICT ("threadId", "operatorUserId") DO UPDATE SET "viewedAt" = EXCLUDED."viewedAt" WHERE "support_thread_views"."viewedAt" <= ${since}`;
      return changed > 0;
    },

    settings: async () => {
      const row = await db().supportSettings.findUnique({ where: { id: SETTINGS_ID } });
      return row ? toSettings(row) : defaultSupportSettings();
    },

    saveSettings: async (input, at) => {
      const data = { ...input, workingDays: [...input.workingDays], holidays: [...input.holidays], callAllowance: { ...input.callAllowance }, updatedAt: at };
      return toSettings(await db().supportSettings.upsert({ where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID, ...data }, update: data }));
    },

    savedReplies: async () => (await db().supportSavedReply.findMany({ orderBy: [{ title: 'asc' }, { id: 'asc' }] })).map(toReply),

    createSavedReply: async ({ title, body, at }) => toReply(await db().supportSavedReply.create({ data: { title, body, createdAt: at, updatedAt: at } })),

    deleteSavedReply: async (id) => (await db().supportSavedReply.deleteMany({ where: { id } })).count > 0,

    staffNames: async (userIds) =>
      (await db().user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, supportName: true, displayName: true, email: true } })).map((u) => ({
        userId: u.id,
        supportName: u.supportName,
        displayName: u.displayName,
        email: u.email,
      })),

    setSupportName: async (userId, name) => {
      await db().user.updateMany({ where: { id: userId }, data: { supportName: name } });
    },

    operators: async () =>
      (await db().user.findMany({ where: { operatorAt: { not: null }, status: 'ACTIVE' }, select: { id: true, email: true, locale: true }, orderBy: { email: 'asc' } })).map((u) => ({ userId: u.id, email: u.email, locale: u.locale as UserLocale })),

    nudgeCandidates: async () => (await db().supportThread.findMany({ where: { status: 'open', OR: [{ nudgedAt: null }, { lateNudgedAt: null }] }, orderBy: [{ replyBy: 'asc' }, { id: 'asc' }] })).map(toThread),

    claimNudge: async ({ threadId, stage, at }) => {
      if (stage === 'due_soon') return (await db().supportThread.updateMany({ where: { id: threadId, status: 'open', nudgedAt: null }, data: { nudgedAt: at } })).count > 0;
      const claimed = (await db().supportThread.updateMany({ where: { id: threadId, status: 'open', lateNudgedAt: null }, data: { lateNudgedAt: at } })).count > 0;
      if (claimed) await db().supportThread.updateMany({ where: { id: threadId, nudgedAt: null }, data: { nudgedAt: at } });
      return claimed;
    },

    metricRows: async ({ from, to }) => {
      const range = { gte: from, lt: to };
      const [opened, closed, staffReplies] = await Promise.all([
        db().supportThread.findMany({ where: { createdAt: range }, select: { createdAt: true, channel: true, category: true, priority: true, replyBy: true, firstReplyAt: true } }),
        db().supportThread.findMany({ where: { status: 'closed', closedAt: range, outcome: { not: null } }, select: { outcome: true } }),
        db().supportMessage.count({ where: { kind: 'reply', authorKind: 'staff', createdAt: range } }),
      ]);
      return { opened, closedOutcomes: closed.flatMap((t) => (t.outcome ? [t.outcome] : [])), staffReplies };
    },

    purgeBefore: async (cutoff) => (await db().supportThread.deleteMany({ where: { lastMessageAt: { lt: cutoff } } })).count,

    // MUT-1245 (ADR-500): calls. The offer's message, the thread's patch and the call are one transaction.
    offerCall: async ({ threadId, message, patch, call }) =>
      db().$transaction(async (tx) => {
        const exists = await tx.supportThread.findUnique({ where: { id: threadId }, select: { id: true } });
        if (!exists) return null;
        const created = await tx.supportMessage.create({ data: { ...message, threadId } });
        const thread = await tx.supportThread.update({ where: { id: threadId }, data: patchData(patch, message.createdAt) });
        const row = await tx.supportCall.create({ data: { ...call, slots: [...call.slots].sort((a, b) => a.getTime() - b.getTime()), threadId, messageId: created.id, updatedAt: call.createdAt } });
        return { thread: toThread(thread), message: toMessage(created), call: toCall(row) };
      }),

    getCall: async (id) => {
      const row = await db().supportCall.findUnique({ where: { id } });
      return row ? toCall(row) : null;
    },

    callsOf: async (threadId) => (await db().supportCall.findMany({ where: { threadId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toCall),

    // One conditional update: of two picks of the same offer, only the first finds it `offered`.
    updateCall: async (id, patch, { at, from }) => {
      const data: Prisma.SupportCallUncheckedUpdateManyInput = { updatedAt: at };
      for (const [key, value] of Object.entries(patch)) if (value !== undefined) (data as Record<string, unknown>)[key] = value;
      const { count } = await db().supportCall.updateMany({ where: { id, status: { in: [...from] } }, data });
      if (count === 0) return null;
      const row = await db().supportCall.findUnique({ where: { id } });
      return row ? toCall(row) : null;
    },

    countCallsOffered: async ({ userId, from, to }) =>
      db().supportCall.count({ where: { kind: { in: ['online', 'callback'] }, status: { not: 'cancelled' }, exception: false, createdAt: { gte: from, lt: to }, thread: { userId } } }),

    callReminderCandidates: async ({ from, to }) =>
      (await db().supportCall.findMany({ where: { status: 'booked', remindedAt: null, slotAt: { gte: from, lte: to } }, orderBy: [{ slotAt: 'asc' }, { id: 'asc' }] })).map(toCall),

    claimCallReminder: async ({ callId, at }) => (await db().supportCall.updateMany({ where: { id: callId, status: 'booked', remindedAt: null }, data: { remindedAt: at } })).count > 0,
  };
}