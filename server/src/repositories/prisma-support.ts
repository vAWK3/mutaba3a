import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient, type SupportCall, type SupportMessageFile, type SupportMessage, type SupportSavedReply, type SupportSettings, type SupportThread } from '@prisma/client';
import { DEFAULT_CALL_ALLOWANCE, defaultSupportSettings, type SUPPORT_CALL_PLANS, type SupportCallAllowance, type SupportReplyName, type SupportSettingsRecord } from '../support/settings.js';
import { InquiryClosed, ThreadFileUnavailable, type InquiryAnswer, type InquiryLabel, type InquiryReason, type ConversationKind, type ConversationThreadRecord, type SupportCallRecord, type SupportMessageFileRecord, type SupportMessageRecord, type SupportRepository, type SupportSavedReplyRecord, type SupportThreadPatch, type SupportThreadRecord } from '../support/records.js';
import { usageEvent } from '../usage/event.js';
import type { JsonObject, UserLocale } from './ports.js';
import { lockAccountant, pendingTx } from './prisma-accountant-messages.js';
import { recordUsageTx, UsageCapReached } from './prisma-usage.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470): the support desk on Postgres. A message and its thread's patch are one
 * transaction; the hour's audited read is one conditional upsert (two tabs never both claim it).
 */
const SETTINGS_ID = 1;

/**
 * MUT-1711 (ADR-508): every desk query reads `kind = support` only. Accountant conversations, document inquiries and
 * access requests share the table and are never in the queue, the person's Help list, the nudges, the numbers, the
 * purge or an operator's read (support-desk-isolation.test.ts).
 */
export const deskWhere = { kind: 'support' } as const satisfies Prisma.SupportThreadWhereInput;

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
    // The CHECK support_threads_reply_by_kind_check: a support thread (the only kind read here) always has one.
    replyBy: row.replyBy!,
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
  authorName: row.authorName,
  sendId: row.sendId,
  reasons: row.reasons as InquiryReason[],
  answerCode: row.answerCode as InquiryAnswer | null,
  filedReceiptId: row.filedReceiptId,
  createdAt: row.createdAt,
});

const toFile = (row: SupportMessageFile): SupportMessageFileRecord => ({
  id: row.id,
  threadId: row.threadId,
  organizationId: row.organizationId,
  messageId: row.messageId,
  uploadedByUserId: row.uploadedByUserId,
  filename: row.filename,
  mimeType: row.mimeType,
  sizeBytes: row.sizeBytes,
  storageKey: row.storageKey,
  status: row.status,
  scanStatus: row.scanStatus,
  objectGeneration: row.objectGeneration,
  scanAttempts: row.scanAttempts,
  scanLeaseUntil: row.scanLeaseUntil,
  scanQueuedAt: row.scanQueuedAt,
  scannedAt: row.scannedAt,
  scanEngine: row.scanEngine,
  createdAt: row.createdAt,
  completedAt: row.completedAt,
});

const toConversation = (row: SupportThread): ConversationThreadRecord => ({
  id: row.id,
  kind: row.kind as ConversationKind,
  organizationId: row.organizationId!,
  counterpartyUserId: row.counterpartyUserId,
  subjectType: row.subjectType,
  subjectId: row.subjectId,
  parentThreadId: row.parentThreadId,
  closedAt: row.closedAt,
  closedByUserId: row.closedByUserId,
  reasons: row.reasons as InquiryReason[],
  subjectLabel: row.subjectLabel as unknown as InquiryLabel | null,
  locale: row.locale as UserLocale,
  channel: row.channel,
  lastMessageAt: row.lastMessageAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});
/** MUT-2257: a profile's conversations only: never the desk's `support` threads, never the review desk's `review` ones (no profile). */
const conversationWhere = { kind: { notIn: ['support', 'review'] } } as const satisfies Prisma.SupportThreadWhereInput;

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
      const row = await db().supportThread.findFirst({ where: { id, ...deskWhere } });
      return row ? toThread(row) : null;
    },

    listMine: async ({ userId, limit, after }) =>
      (
        await db().supportThread.findMany({
          where: { userId, ...deskWhere, ...(after ? { OR: [{ lastMessageAt: { lt: after.lastMessageAt } }, { lastMessageAt: after.lastMessageAt, id: { lt: after.id } }] } : {}) },
          orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
          take: limit,
        })
      ).map(toThread),

    // MUT-1464 (ADR-479): one EXISTS, threads by the person (support_threads_userId_lastMessageAt_idx) then each thread's messages (support_messages_threadId_createdAt_idx).
    hasUnreadReply: async (userId) => {
      const [row] = await db().$queryRaw<Array<{ unread: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM "support_threads" t
          WHERE t."userId" = ${userId}::uuid AND t."kind" = 'support'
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
            ...deskWhere,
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
      const row = await db().supportThread.findFirst({ where: { replyTokenHash: hash, ...deskWhere } });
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

    nudgeCandidates: async () => (await db().supportThread.findMany({ where: { ...deskWhere, status: 'open', OR: [{ nudgedAt: null }, { lateNudgedAt: null }] }, orderBy: [{ replyBy: 'asc' }, { id: 'asc' }] })).map(toThread),

    claimNudge: async ({ threadId, stage, at }) => {
      if (stage === 'due_soon') return (await db().supportThread.updateMany({ where: { id: threadId, status: 'open', nudgedAt: null }, data: { nudgedAt: at } })).count > 0;
      const claimed = (await db().supportThread.updateMany({ where: { id: threadId, status: 'open', lateNudgedAt: null }, data: { lateNudgedAt: at } })).count > 0;
      if (claimed) await db().supportThread.updateMany({ where: { id: threadId, nudgedAt: null }, data: { nudgedAt: at } });
      return claimed;
    },

    metricRows: async ({ from, to }) => {
      const range = { gte: from, lt: to };
      const [opened, closed, staffReplies] = await Promise.all([
        db().supportThread.findMany({ where: { ...deskWhere, createdAt: range }, select: { createdAt: true, channel: true, category: true, priority: true, replyBy: true, firstReplyAt: true } }),
        db().supportThread.findMany({ where: { ...deskWhere, status: 'closed', closedAt: range, outcome: { not: null } }, select: { outcome: true } }),
        db().supportMessage.count({ where: { kind: 'reply', authorKind: 'staff', createdAt: range, thread: deskWhere } }),
      ]);
      // The desk's threads always carry a promise (`replyBy`); only a profile's conversations leave it null.
      return { opened: opened.map((t) => ({ ...t, replyBy: t.replyBy! })), closedOutcomes: closed.flatMap((t) => (t.outcome ? [t.outcome] : [])), staffReplies };
    },

    // MUT-1711: the desk's 24-month retention is the desk's; a conversation stays while its profile does (cascade).
    purgeBefore: async (cutoff) => (await db().supportThread.deleteMany({ where: { ...deskWhere, lastMessageAt: { lt: cutoff } } })).count,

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
      db().supportCall.count({ where: { kind: { in: ['online', 'callback'] }, status: { not: 'cancelled' }, exception: false, createdAt: { gte: from, lt: to }, thread: { userId, ...deskWhere } } }),

    callReminderCandidates: async ({ from, to }) =>
      (await db().supportCall.findMany({ where: { status: 'booked', remindedAt: null, slotAt: { gte: from, lte: to } }, orderBy: [{ slotAt: 'asc' }, { id: 'asc' }] })).map(toCall),

    claimCallReminder: async ({ callId, at }) => (await db().supportCall.updateMany({ where: { id: callId, status: 'booked', remindedAt: null }, data: { remindedAt: at } })).count > 0,

    // ---- MUT-1711 (ADR-508): conversations ----

    createConversation: async (input) =>
      toConversation(
        await db().supportThread.create({
          data: {
            kind: input.kind,
            organizationId: input.organizationId,
            counterpartyUserId: input.counterpartyUserId,
            subjectType: input.subjectType ?? null,
            subjectId: input.subjectId ?? null,
            parentThreadId: input.parentThreadId ?? null,
            locale: input.locale,
            category: 'other',
            priority: 'P3',
            channel: input.channel,
            replyBy: null,
            lastMessageAt: input.at,
            createdAt: input.at,
            updatedAt: input.at,
          },
        }),
      ),

    openInquiry: async (input) => {
      const open = { kind: 'document_inquiry' as const, organizationId: input.organizationId, subjectType: input.subject.type, subjectId: input.subject.id, closedAt: null };
      try {
        return await db().$transaction(async (tx) => {
          // The accountant's sends take the same lock, so the two never both take the month's last message.
          await lockAccountant(tx, input.accountantUserId);
          const found = await tx.supportThread.findFirst({ where: open });
          if (found) return { kind: 'exists' as const, thread: toConversation(found) };
          const threadId = randomUUID();
          const { stamp, cap } = input.usage;
          const scheduled = cap === null ? 0 : (await pendingTx(tx, input.accountantUserId, { monthFrom: input.usage.monthFrom, monthTo: input.usage.monthTo, dayFrom: input.at, dayTo: input.at })).scheduledThisMonth;
          await recordUsageTx(tx, usageEvent(stamp, { kind: 'ACCOUNTANT_MESSAGE', detail: null, entityKey: `inquiry:${threadId}`, organizationId: input.organizationId }, input.at), cap === null ? null : cap - scheduled);
          const thread = await tx.supportThread.create({
            data: { ...open, id: threadId, counterpartyUserId: input.accountantUserId, reasons: [...input.reasons], subjectLabel: { ...input.label }, locale: input.locale, category: 'other', priority: 'P3', channel: input.channel, replyBy: null, lastMessageAt: input.at, createdAt: input.at, updatedAt: input.at },
          });
          const message = await tx.supportMessage.create({ data: { threadId, authorKind: 'accountant', authorUserId: input.accountantUserId, authorName: input.accountantName, kind: 'message', body: input.body, reasons: [...input.reasons], createdAt: input.at } });
          await markReadTx(tx, threadId, input.accountantUserId, input.at);
          return { kind: 'opened' as const, thread: toConversation(thread), message: toMessage(message) };
        });
      } catch (err) {
        // The scheduled sends hold part of the month: they are counted as used in what the person is told.
        if (err instanceof UsageCapReached) return { kind: 'over_cap', used: err.used + (input.usage.cap ?? 0) - err.cap, cap: input.usage.cap ?? 0 };
        // Another accountant asked about the same record at once: the partial unique index kept theirs.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { kind: 'exists', thread: toConversation(await db().supportThread.findFirstOrThrow({ where: open })) };
        throw err;
      }
    },

    addInquiryReasons: async (threadId, reasons) => {
      if (reasons.length === 0) return;
      await db().$executeRaw`
        UPDATE "support_threads" SET "reasons" = "reasons" || ARRAY(SELECT r FROM unnest(${[...reasons]}::text[]) AS r WHERE r <> ALL ("reasons"))
        WHERE "id" = ${threadId}::uuid AND "kind" = 'document_inquiry'`;
    },

    closeInquiry: async ({ threadId, userId, at }) => {
      const { count } = await db().supportThread.updateMany({ where: { id: threadId, kind: 'document_inquiry', closedAt: null }, data: { closedAt: at, closedByUserId: userId, updatedAt: at } });
      return count === 0 ? null : toConversation(await db().supportThread.findUniqueOrThrow({ where: { id: threadId } }));
    },

    inquiriesOf: async (organizationId, subject) =>
      (await db().supportThread.findMany({ where: { kind: 'document_inquiry', organizationId, subjectType: subject.type, subjectId: subject.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })).map(toConversation),

    openInquiriesFor: async (organizationId, subjects) => {
      if (subjects.length === 0) return new Map();
      const rows = await db().$queryRaw<Array<{ id: string; type: string; subjectId: string; last: string | null }>>`
        SELECT t."id"::text AS "id", t."subjectType" AS "type", t."subjectId"::text AS "subjectId", (
          SELECT m."authorKind"::text FROM "support_messages" m WHERE m."threadId" = t."id" AND m."authorKind" <> 'system' ORDER BY m."createdAt" DESC, m."id" DESC LIMIT 1
        ) AS "last"
        FROM "support_threads" t
        JOIN unnest(${subjects.map((s) => s.type)}::text[], ${subjects.map((s) => s.id)}::uuid[]) AS s(type, id) ON s.type = t."subjectType" AND s.id = t."subjectId"
        WHERE t."kind" = 'document_inquiry' AND t."closedAt" IS NULL AND t."organizationId" = ${organizationId}::uuid`;
      return new Map(rows.map((r) => [`${r.type}:${r.subjectId}`, { threadId: r.id, state: r.last === 'person' ? ('answered' as const) : ('open' as const) }]));
    },

    pairThread: async ({ organizationId, counterpartyUserId, locale, channel, at }) => {
      const where = { kind: 'accountant' as const, organizationId, counterpartyUserId };
      const found = await db().supportThread.findFirst({ where });
      if (found) return { thread: toConversation(found), created: false };
      // The partial unique index (one per pair) settles a race: the loser inserts nothing and reads the winner's.
      const inserted = await db().$executeRaw`
        INSERT INTO "support_threads" ("id", "kind", "organizationId", "counterpartyUserId", "locale", "category", "priority", "status", "channel", "lastMessageAt", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), 'accountant', ${organizationId}::uuid, ${counterpartyUserId}::uuid, ${locale}, 'other', 'P3', 'open', ${channel}::"SupportChannel", ${at}, ${at}, ${at})
        ON CONFLICT ("organizationId", "counterpartyUserId") WHERE "kind" = 'accountant' DO NOTHING`;
      const row = await db().supportThread.findFirstOrThrow({ where });
      return { thread: toConversation(row), created: inserted > 0 };
    },

    getConversation: async (id) => {
      const row = await db().supportThread.findFirst({ where: { id, ...conversationWhere } });
      return row ? toConversation(row) : null;
    },

    listForProfile: async ({ organizationId, kinds, limit, after }) =>
      (
        await db().supportThread.findMany({
          where: { organizationId, ...(kinds ? { kind: { in: [...kinds] } } : conversationWhere), ...(after ? { OR: [{ lastMessageAt: { lt: after.lastMessageAt } }, { lastMessageAt: after.lastMessageAt, id: { lt: after.id } }] } : {}) },
          orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
          take: limit,
        })
      ).map(toConversation),

    // One query: the accountant's pair threads on the readable profiles, each with whether the client side wrote after
    // their read (support_threads_counterpartyUserId_kind_lastMessageAt_idx, then support_messages_threadId_createdAt_idx),
    // MUT-1732: the profile's name and the last message's author in the same query; then the page's threads in one more.
    listForAccountant: async ({ accountantUserId, organizationIds, kinds = ['accountant'], limit, after }) => {
      if (organizationIds.length === 0) return [];
      const rows = await db().$queryRaw<Array<{ id: string; unread: boolean; profileName: string | null; lastAuthor: string | null }>>`
        SELECT x."id"::text AS "id", x."unread", x."profileName", x."lastAuthor" FROM (
          SELECT t."id", t."lastMessageAt", o."name" AS "profileName", EXISTS (
            SELECT 1 FROM "support_messages" m
            LEFT JOIN "support_thread_reads" r ON r."threadId" = t."id" AND r."userId" = ${accountantUserId}::uuid
            WHERE m."threadId" = t."id" AND m."authorKind" = 'person' AND (r."seenAt" IS NULL OR m."createdAt" > r."seenAt")
          ) AS "unread", (
            SELECT l."authorKind"::text FROM "support_messages" l
            WHERE l."threadId" = t."id" AND l."kind" = 'message'
            ORDER BY l."createdAt" DESC, l."id" DESC LIMIT 1
          ) AS "lastAuthor"
          FROM "support_threads" t
          LEFT JOIN "organizations" o ON o."id" = t."organizationId"
          WHERE t."counterpartyUserId" = ${accountantUserId}::uuid AND t."kind"::text = ANY (${[...kinds]}::text[]) AND t."organizationId" = ANY (${[...organizationIds]}::uuid[])
        ) x
        WHERE ${after === null} OR (x."unread"::int, x."lastMessageAt", x."id") < (${after ? (after.unread ? 1 : 0) : 0}::int, ${after?.lastMessageAt ?? new Date(0)}, ${after?.id ?? '00000000-0000-0000-0000-000000000000'}::uuid)
        ORDER BY x."unread" DESC, x."lastMessageAt" DESC, x."id" DESC
        LIMIT ${limit}`;
      if (rows.length === 0) return [];
      const threads = await db().supportThread.findMany({ where: { id: { in: rows.map((r) => r.id) } } });
      const byId = new Map(threads.map((t) => [t.id, toConversation(t)]));
      return rows.flatMap((r) => (byId.has(r.id) ? [{ thread: byId.get(r.id)!, unread: r.unread, profileName: r.profileName ?? '', lastFrom: r.lastAuthor === 'accountant' ? ('accountant' as const) : ('client' as const) }] : []));
    },

    appendConversationMessage: async ({ threadId, message, writerUserId, fileId }) =>
      db().$transaction(async (tx) => {
        const exists = await tx.supportThread.findFirst({ where: { id: threadId, ...conversationWhere }, select: { id: true, kind: true } });
        if (!exists) return null;
        // MUT-1563: held until commit, so a close racing this message lands wholly before or after it.
        if (exists.kind === 'document_inquiry') {
          const [held] = await tx.$queryRaw<Array<{ closedAt: Date | null }>>`SELECT "closedAt" FROM "support_threads" WHERE "id" = ${threadId}::uuid FOR UPDATE`;
          if (held?.closedAt) throw new InquiryClosed();
        }
        const created = await tx.supportMessage.create({ data: { ...message, threadId } });
        // MUT-1714: the file joins the message in this transaction; one that is not this person's READY, unsent file of this thread rolls it all back.
        if (fileId) {
          const { count } = await tx.supportMessageFile.updateMany({ where: { id: fileId, threadId, messageId: null, status: 'READY', uploadedByUserId: writerUserId }, data: { messageId: created.id } });
          if (count !== 1) throw new ThreadFileUnavailable();
        }
        const thread = await tx.supportThread.update({ where: { id: threadId }, data: { lastMessageAt: message.createdAt, updatedAt: message.createdAt } });
        if (writerUserId) await markReadTx(tx, threadId, writerUserId, message.createdAt);
        return { thread: toConversation(thread), message: toMessage(created) };
      }),

    markRead: async ({ threadId, userId, at }) => {
      await markReadTx(db(), threadId, userId, at);
    },

    startThreadFile: async ({ at, copied, ...input }) =>
      toFile(
        await db().supportMessageFile.create({
          data: { ...input, createdAt: at, ...(copied ? { status: 'READY', scanStatus: 'CLEAN', objectGeneration: copied.generation, scannedAt: copied.scannedAt ?? at, scanEngine: copied.scanEngine, completedAt: at } : {}) },
        }),
      ),

    getThreadFile: async (id) => {
      const row = await db().supportMessageFile.findUnique({ where: { id } });
      return row ? toFile(row) : null;
    },

    completeThreadFile: async ({ threadId, id, generation, at }) => {
      // Only a PENDING_UPLOAD file flips (a repeat reads it as it is), and starts the scan clock.
      await db().supportMessageFile.updateMany({ where: { id, threadId, status: 'PENDING_UPLOAD' }, data: { status: 'READY', objectGeneration: generation, scanQueuedAt: at, completedAt: at } });
      const row = await db().supportMessageFile.findFirst({ where: { id, threadId } });
      return row ? toFile(row) : null;
    },

    threadFilesOf: async (threadId) => new Map((await db().supportMessageFile.findMany({ where: { threadId, messageId: { not: null } } })).map((r) => [r.messageId!, toFile(r)] as const)),

    unsentThreadFilesBefore: async (before, limit) => (await db().supportMessageFile.findMany({ where: { messageId: null, createdAt: { lt: before } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: limit })).map(toFile),

    deleteUnsentThreadFile: async (id) => (await db().supportMessageFile.deleteMany({ where: { id, messageId: null } })).count === 1,

    readsOf: async (userId, threadIds) => {
      if (threadIds.length === 0) return new Map();
      const rows = await db().supportThreadRead.findMany({ where: { userId, threadId: { in: [...threadIds] } } });
      return new Map(rows.map((r) => [r.threadId, r.seenAt]));
    },

    unreadByProfile: async ({ userId, organizationIds, authorKinds }) => {
      if (organizationIds.length === 0 || authorKinds.length === 0) return [];
      const rows = await db().$queryRaw<Array<{ organizationId: string; n: bigint }>>`
        SELECT t."organizationId"::text AS "organizationId", count(m."id") AS n
        FROM "support_threads" t
        JOIN "support_messages" m ON m."threadId" = t."id" AND m."authorKind"::text = ANY (${[...authorKinds]}::text[])
        LEFT JOIN "support_thread_reads" r ON r."threadId" = t."id" AND r."userId" = ${userId}::uuid
        WHERE t."kind" = 'accountant' AND t."organizationId" = ANY (${[...organizationIds]}::uuid[]) AND (r."seenAt" IS NULL OR m."createdAt" > r."seenAt")
        GROUP BY t."organizationId"`;
      return rows.filter((r) => r.n > 0n).map((r) => ({ organizationId: r.organizationId, count: Number(r.n) }));
    },

    unreadThreadsOf: async ({ userId, organizationId, kinds, authorKinds }) => {
      if (kinds.length === 0 || authorKinds.length === 0) return [];
      // MUT-2043: one query; DISTINCT ON keeps each thread's newest unread message (its author's name, never its text).
      const rows = await db().$queryRaw<Array<{ threadId: string; kind: string; n: bigint; latestAt: Date; latestAuthorName: string | null }>>`
        SELECT x."threadId", x."kind", x.n, x."latestAt", x."latestAuthorName" FROM (
          SELECT DISTINCT ON (t."id") t."id"::text AS "threadId", t."kind"::text AS "kind",
            count(m."id") OVER (PARTITION BY t."id") AS n, m."createdAt" AS "latestAt", m."authorName" AS "latestAuthorName", m."id" AS "messageId"
          FROM "support_threads" t
          JOIN "support_messages" m ON m."threadId" = t."id" AND m."authorKind"::text = ANY (${[...authorKinds]}::text[])
          LEFT JOIN "support_thread_reads" r ON r."threadId" = t."id" AND r."userId" = ${userId}::uuid
          WHERE t."organizationId" = ${organizationId}::uuid AND t."kind"::text = ANY (${[...kinds]}::text[]) AND (r."seenAt" IS NULL OR m."createdAt" > r."seenAt")
          ORDER BY t."id", m."createdAt" DESC, m."id" DESC
        ) x
        ORDER BY x."latestAt" DESC, x."threadId" DESC`;
      return rows.map((r) => ({ threadId: r.threadId, kind: r.kind as ConversationKind, unread: Number(r.n), latestAt: r.latestAt, latestAuthorName: r.latestAuthorName }));
    },

    accountantMessagesOf: async ({ organizationIds, limit, before }) => {
      if (organizationIds.length === 0) return [];
      const rows = await db().supportMessage.findMany({
        where: {
          authorKind: 'accountant',
          thread: { kind: 'accountant', organizationId: { in: [...organizationIds] } },
          ...(before ? { OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }] } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        include: { thread: true },
      });
      return rows.map(({ thread, ...m }) => ({ message: toMessage(m), thread: toConversation(thread) }));
    },

    getConversationMessage: async (id) => {
      const row = await db().supportMessage.findFirst({ where: { id, thread: conversationWhere }, include: { thread: true } });
      if (!row) return null;
      const { thread, ...m } = row;
      return { message: toMessage(m), thread: toConversation(thread) };
    },

    accountantConversationLog: async ({ accountantUserId, since }) => {
      const rows = await db().$queryRaw<Array<{ threadId: string; organizationId: string; authorKind: string; sendId: string | null; createdAt: Date }>>`
        SELECT m."threadId"::text AS "threadId", t."organizationId"::text AS "organizationId", m."authorKind"::text AS "authorKind", m."sendId"::text AS "sendId", m."createdAt"
        FROM "support_threads" t
        JOIN LATERAL (
          (SELECT * FROM "support_messages" WHERE "threadId" = t."id" AND "createdAt" < ${since} ORDER BY "createdAt" DESC, "id" DESC LIMIT 1)
          UNION ALL
          (SELECT * FROM "support_messages" WHERE "threadId" = t."id" AND "createdAt" >= ${since})
        ) m ON true
        WHERE t."counterpartyUserId" = ${accountantUserId}::uuid AND t."kind" = 'accountant' AND t."lastMessageAt" >= ${since}
        ORDER BY m."createdAt", m."id"`;
      return rows.map((r) => ({ threadId: r.threadId, organizationId: r.organizationId, authorKind: r.authorKind as SupportMessageRecord['authorKind'], sendId: r.sendId, createdAt: r.createdAt }));
    },
  };
}

/** MUT-1711: a person's read of a non-support thread only moves forward (two tabs, two devices). */
async function markReadTx(tx: Pick<PrismaClient, '$executeRaw'>, threadId: string, userId: string, at: Date): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO "support_thread_reads" ("threadId", "userId", "seenAt") VALUES (${threadId}::uuid, ${userId}::uuid, ${at})
    ON CONFLICT ("threadId", "userId") DO UPDATE SET "seenAt" = EXCLUDED."seenAt" WHERE "support_thread_reads"."seenAt" < EXCLUDED."seenAt"`;
}