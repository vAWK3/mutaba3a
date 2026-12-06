import { Prisma, type InboundEmail, type PrismaClient } from '@prisma/client';
import { UsageCapReached } from '../usage/cap-reached.js';
import { usageEvent } from '../usage/event.js';
import type { FileInboundEmailResult, InboundEmailMode, InboundEmailOutcome, InboundEmailRecord, InboundEmailRepository } from './ports.js';
import { toExpenseReceipt, translate } from './prisma.js';
import { recordUsageTx } from './prisma-usage.js';

/**
 * MUT-1073 (epic MUT-1067, ADR-390): inbound emails on Postgres. `file` is the one transaction that turns an email into
 * receipts: the row is locked (FOR UPDATE) and must still be in a `from` outcome, so a retried task and a racing
 * release can't both file it; each receipt's EMAIL_RECEIPT goes through `recordUsageTx` with the cap, so two emails at
 * cap − 1 file exactly one (the counter's conditional upsert) and a cap reached mid-way rolls the whole email back.
 */

type Tx = Prisma.TransactionClient;

function toRecord(row: InboundEmail): InboundEmailRecord {
  return {
    id: row.id,
    userId: row.userId,
    organizationId: row.organizationId,
    senderId: row.senderId,
    messageIdHash: row.messageIdHash,
    dedupeKey: row.dedupeKey,
    subjectKey: row.subjectKey,
    outcome: row.outcome as InboundEmailOutcome,
    mode: row.mode as InboundEmailMode,
    subject: row.subject,
    originalDate: row.originalDate,
    receiptCount: row.receiptCount,
    ignoredCount: row.ignoredCount,
    rawStorageKey: row.rawStorageKey,
    heldUntil: row.heldUntil,
    filedAt: row.filedAt,
    shop: row.shop,
    orderRefHash: row.orderRefHash,
    receivedAt: row.receivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

const OLDEST = [{ receivedAt: 'asc' as const }, { id: 'asc' as const }];

async function lockRow(tx: Tx, id: string): Promise<InboundEmail | null> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "inbound_emails" WHERE "id" = ${id}::uuid FOR UPDATE`;
  if (locked.length === 0) return null;
  return tx.inboundEmail.findUnique({ where: { id } });
}

export function prismaInboundEmails(prisma: () => PrismaClient): InboundEmailRepository {
  return {
    start: async (input, at) => {
      const dedupeKey = input.dedupe ? input.messageIdHash : null;
      try {
        const row = await prisma().inboundEmail.create({
          data: {
            id: input.id,
            userId: input.userId,
            organizationId: input.organizationId,
            senderId: input.senderId,
            messageIdHash: input.messageIdHash,
            dedupeKey,
            subjectKey: input.subjectKey,
            outcome: input.outcome,
            mode: input.mode,
            subject: input.subject,
            originalDate: input.originalDate,
            ignoredCount: input.ignoredCount,
            rawStorageKey: input.rawStorageKey,
            shop: input.shop ?? null,
            orderRefHash: input.orderRefHash ?? null,
            receivedAt: input.receivedAt,
            createdAt: at,
            updatedAt: at,
          },
        });
        return { kind: 'created', email: toRecord(row) };
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        // The primary key (our own retry) or the (organizationId, dedupeKey) index (the same Message-ID again).
        const held =
          (await prisma().inboundEmail.findUnique({ where: { id: input.id } })) ??
          (dedupeKey ? await prisma().inboundEmail.findFirst({ where: { organizationId: input.organizationId, dedupeKey } }) : null);
        if (!held) throw err;
        return { kind: 'exists', email: toRecord(held) };
      }
    },

    orderSeen: async (organizationId, shop, orderRefHash, exceptId) =>
      (await prisma().inboundEmail.count({ where: { organizationId, shop, orderRefHash, id: { not: exceptId }, outcome: { in: ['RECEIVED', 'FILED', 'OVER_CAP'] } } })) > 0,

    getById: async (id) => {
      const row = await prisma().inboundEmail.findUnique({ where: { id } });
      return row ? toRecord(row) : null;
    },

    keptOriginal: async (organizationId, id) => {
      const row = await prisma().inboundEmail.findFirst({ where: { id, organizationId }, select: { id: true, rawStorageKey: true } });
      return row?.rawStorageKey ? { id: row.id, rawStorageKey: row.rawStorageKey } : null;
    },

    file: async (input, at): Promise<FileInboundEmailResult> => {
      try {
        return await translate(() =>
          prisma().$transaction(async (tx): Promise<FileInboundEmailResult> => {
            const row = await lockRow(tx, input.inboundEmailId);
            if (!row || !(input.from as readonly string[]).includes(row.outcome)) return { kind: 'not_open', email: row ? toRecord(row) : null };
            const receipts = [];
            for (const r of input.receipts) {
              const created = await tx.expenseReceipt.create({
                data: {
                  id: r.id,
                  organizationId: input.organizationId,
                  expenseId: null,
                  filename: r.filename,
                  mimeType: r.mimeType,
                  sizeBytes: r.sizeBytes,
                  status: 'READY',
                  filingStatus: 'TO_REVIEW',
                  receivedOn: input.receivedOn,
                  storageKey: r.storageKey,
                  uploadedByUserId: input.uploadedByUserId,
                  requestId: input.requestId,
                  suggested: Prisma.DbNull,
                  createdAt: at,
                  completedAt: at,
                  contentSha256: r.contentSha256,
                  objectGeneration: r.objectGeneration,
                  source: 'EMAIL',
                  inboundEmailId: input.inboundEmailId,
                  ...(input.read ? { readStatus: input.read, ...(input.read === 'PENDING' ? { readRequestedAt: at } : {}) } : {}),
                },
              });
              // At the cap UsageCapReached rolls every receipt of this email back (all or none).
              await recordUsageTx(tx, usageEvent(input.usage, { kind: 'EMAIL_RECEIPT', detail: input.usageDetail, entityKey: created.id, organizationId: input.organizationId }, at), input.cap);
              receipts.push(toExpenseReceipt(created));
            }
            const filed = await tx.inboundEmail.update({ where: { id: row.id }, data: { outcome: 'FILED', receiptCount: receipts.length, filedAt: at, heldUntil: null, updatedAt: at } });
            return { kind: 'filed', email: toRecord(filed), receipts };
          }),
        );
      } catch (err) {
        if (err instanceof UsageCapReached) return { kind: 'cap_reached', used: err.used, cap: err.cap };
        throw err;
      }
    },

    settle: async (id, change, at) =>
      prisma().$transaction(async (tx) => {
        const row = await lockRow(tx, id);
        if (!row || !(change.from as readonly string[]).includes(row.outcome)) return null;
        const updated = await tx.inboundEmail.update({
          where: { id },
          data: {
            outcome: change.outcome,
            ...(change.receiptCount !== undefined ? { receiptCount: change.receiptCount } : {}),
            ...(change.ignoredCount !== undefined ? { ignoredCount: change.ignoredCount } : {}),
            ...(change.rawStorageKey !== undefined ? { rawStorageKey: change.rawStorageKey } : {}),
            heldUntil: change.outcome === 'OVER_CAP' ? (change.heldUntil ?? row.heldUntil) : null,
            ...(change.outcome === 'DUPLICATE' ? { dedupeKey: null } : {}),
            updatedAt: at,
          },
        });
        return toRecord(updated);
      }),

    listForUser: async (userId, limit) =>
      (await prisma().inboundEmail.findMany({ where: { userId, outcome: { not: 'GMAIL_CONFIRMATION' } }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], take: limit })).map(toRecord),

    listHeld: async (scope, now, limit) =>
      (
        await prisma().inboundEmail.findMany({
          where: { outcome: 'OVER_CAP', heldUntil: { gt: now }, ...(scope.subjectKey ? { subjectKey: scope.subjectKey } : {}) },
          orderBy: OLDEST,
          take: limit,
        })
      ).map(toRecord),

    listHeldExpired: async (now, limit) => (await prisma().inboundEmail.findMany({ where: { outcome: 'OVER_CAP', heldUntil: { lte: now } }, orderBy: OLDEST, take: limit })).map(toRecord),

    listStuck: async (before, limit) => (await prisma().inboundEmail.findMany({ where: { outcome: 'RECEIVED', createdAt: { lt: before } }, orderBy: OLDEST, take: limit })).map(toRecord),

    deleteOutcomeRowsBefore: async (before) => {
      const { count } = await prisma().inboundEmail.deleteMany({
        where: { receivedAt: { lt: before }, outcome: { notIn: ['RECEIVED', 'OVER_CAP'] }, receipts: { none: {} } },
      });
      return count;
    },

    saveGmailConfirmation: async (input, at) => {
      try {
        await prisma().inboundEmail.create({
          data: {
            id: input.id,
            userId: input.userId,
            organizationId: input.organizationId,
            senderId: input.senderId,
            messageIdHash: input.messageIdHash,
            dedupeKey: input.messageIdHash,
            subjectKey: input.subjectKey,
            outcome: 'GMAIL_CONFIRMATION',
            mode: 'MANUAL',
            gmailConfirmUrlEnc: input.sealed,
            expiresAt: input.expiresAt,
            receivedAt: input.receivedAt,
            createdAt: at,
            updatedAt: at,
          },
        });
        return 'created';
      } catch (err) {
        // Our own retry (the id) or the same Message-ID again in this profile: kept once, noticed once.
        if (isUniqueViolation(err)) return 'exists';
        throw err;
      }
    },

    listGmailConfirmations: async (userId, now) =>
      (
        await prisma().inboundEmail.findMany({
          where: { userId, outcome: 'GMAIL_CONFIRMATION', expiresAt: { gt: now }, gmailConfirmUrlEnc: { not: null } },
          orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, userId: true, senderId: true, gmailConfirmUrlEnc: true, expiresAt: true, receivedAt: true },
        })
      ).map((r) => ({ id: r.id, userId: r.userId, senderId: r.senderId, sealed: r.gmailConfirmUrlEnc!, expiresAt: r.expiresAt!, receivedAt: r.receivedAt })),

    dismissGmailConfirmation: async (userId, id) => (await prisma().inboundEmail.deleteMany({ where: { id, userId, outcome: 'GMAIL_CONFIRMATION' } })).count > 0,

    deleteExpiredGmailConfirmations: async (now) => (await prisma().inboundEmail.deleteMany({ where: { outcome: 'GMAIL_CONFIRMATION', expiresAt: { lte: now } } })).count,

    receiptIdsOf: async (ids) => {
      const out = new Map<string, string[]>();
      if (ids.length === 0) return out;
      const rows = await prisma().expenseReceipt.findMany({
        where: { inboundEmailId: { in: [...ids] }, deletedAt: null },
        select: { id: true, inboundEmailId: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      for (const r of rows) if (r.inboundEmailId) out.set(r.inboundEmailId, [...(out.get(r.inboundEmailId) ?? []), r.id]);
      return out;
    },
  };
}
