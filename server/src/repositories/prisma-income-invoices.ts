import { Prisma, type IncomeInvoice as IncomeInvoiceRow, type PrismaClient } from '@prisma/client';
import { directionCountsOf } from '../income-invoices/fields.js';
import { CLIENT_NAME_SCAN_MAX } from '../income-invoices/match.js';
import { readNumberOf } from '../income-invoices/read-number.js';
import { hardCapOf } from '../usage/caps.js';
import { UsageCapReached } from '../usage/cap-reached.js';
import { usageEvent } from '../usage/event.js';
import { dueForCleanup, INCOME_INVOICE_HELD_STATUSES, INCOME_INVOICE_LIVE_STATUSES, incomeInvoiceUsageKey } from './memory-income-invoices.js';
import { recordUsageTx } from './prisma-usage.js';
import { EXTERNAL_INVOICE_DOC_TYPES } from './ports.js';
import type {
  ClaimIncomeInvoiceForApprovalInput,
  ClaimIncomeInvoiceForApprovalResult,
  ExternalInvoiceDocType,
  IncomeInvoiceDocType,
  IncomeInvoiceOutcome,
  IncomeInvoiceAiReadStatus,
  IncomeInvoiceReadStatus,
  IncomeInvoiceRecord,
  IncomeInvoiceRepository,
  IncomeInvoiceSource,
  IncomeInvoiceStatus,
  IncomeInvoiceSuggestion,
  IncomeInvoiceWriteResult,
  JsonObject,
} from './ports.js';

/**
 * MUT-507 (epic MUT-1294, ADR-448): the invoice inbox on Postgres. Every state change is one conditional UPDATE
 * (Postgres re-checks the WHERE on the locked row), so two tabs, two readers or a reader and a person never both win.
 * The Tx-level helpers at the bottom are what approval's per-item transactions (slice 5) compose.
 */

type Tx = Prisma.TransactionClient;

const LIVE = [...INCOME_INVOICE_LIVE_STATUSES];

export function toIncomeInvoice(row: IncomeInvoiceRow): IncomeInvoiceRecord {
  return {
    ...row,
    source: row.source as IncomeInvoiceSource,
    status: row.status as IncomeInvoiceStatus,
    readStatus: row.readStatus as IncomeInvoiceReadStatus,
    aiReadStatus: row.aiReadStatus as IncomeInvoiceAiReadStatus,
    docType: row.docType as IncomeInvoiceDocType | null,
    read: row.read as JsonObject | null,
    edited: row.edited as JsonObject | null,
    suggestion: row.suggestion as unknown as IncomeInvoiceSuggestion | null,
    outcome: row.outcome as unknown as IncomeInvoiceOutcome | null,
  };
}

const json = (value: object | null): Prisma.InputJsonValue | typeof Prisma.DbNull => (value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue));

/**
 * A person's write on a TO_REVIEW item: `apply` is the conditional UPDATE (it must include `status: 'TO_REVIEW'`); on
 * no match the row tells why: gone, no longer To review, or (with `stale`) another version.
 */
async function personWrite(db: Tx | PrismaClient, organizationId: string, id: string, apply: () => Promise<number>, staleWhenReviewable: boolean): Promise<IncomeInvoiceWriteResult> {
  const count = await apply();
  const row = await db.incomeInvoice.findFirst({ where: { id, organizationId } });
  if (!row) return { kind: 'not_found' };
  if (count === 1) return { kind: 'updated', record: toIncomeInvoice(row) };
  if (row.status !== 'TO_REVIEW' || !staleWhenReviewable) return { kind: 'not_reviewable', record: toIncomeInvoice(row) };
  return { kind: 'stale', record: toIncomeInvoice(row) };
}

export function prismaIncomeInvoices(client: () => PrismaClient): IncomeInvoiceRepository {
  const db = () => client();
  const byId = async (id: string) => db().incomeInvoice.findUnique({ where: { id } });

  return {
    startUploads: async (input) => {
      await db().incomeInvoice.createMany({
        data: input.files.map((f) => ({ ...f, organizationId: input.organizationId, uploadBatchId: input.uploadBatchId, source: input.source ?? 'UPLOAD', uploadedByUserId: input.uploadedByUserId, createdAt: input.at })),
      });
      const rows = await db().incomeInvoice.findMany({ where: { id: { in: input.files.map((f) => f.id) } } });
      const order = new Map(input.files.map((f, i) => [f.id, i]));
      return rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!).map(toIncomeInvoice);
    },

    complete: async ({ organizationId, id, at, generation, usage }) => {
      try {
        return await db().$transaction(async (tx) => {
          const { count } = await tx.incomeInvoice.updateMany({
            where: { id, organizationId, status: 'PENDING_UPLOAD' },
            data: { status: 'TO_REVIEW', objectGeneration: generation, readStatus: 'PENDING', readRequestedAt: at },
          });
          const row = await tx.incomeInvoice.findFirst({ where: { id, organizationId } });
          if (!row) return { kind: 'not_found' as const };
          if (count === 0) return { kind: 'already' as const, record: toIncomeInvoice(row) };
          // The scan counts with the flip; at the cap UsageCapReached rolls the flip back.
          if (usage) await recordUsageTx(tx, usageEvent(usage, { kind: 'SCAN', detail: 'INVOICE', entityKey: incomeInvoiceUsageKey(id), organizationId }, at), hardCapOf(usage.plan, 'SCANS', usage.caps, usage.limits));
          const duplicate = await tx.incomeInvoice.findFirst({
            where: { organizationId, contentSha256: row.contentSha256, id: { not: id }, status: { in: LIVE } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true },
          });
          if (!duplicate) return { kind: 'ready' as const, record: toIncomeInvoice(row), duplicateOf: null };
          // MUT-509: stored on the item, so every later read of it says so.
          const flagged = await tx.incomeInvoice.update({ where: { id }, data: { duplicateOf: duplicate.id } });
          return { kind: 'ready' as const, record: toIncomeInvoice(flagged), duplicateOf: duplicate.id };
        });
      } catch (err) {
        if (err instanceof UsageCapReached) return { kind: 'plan_limit', used: err.used, cap: err.cap };
        throw err;
      }
    },

    getById: async (organizationId, id) => {
      const row = await db().incomeInvoice.findFirst({ where: { id, organizationId } });
      return row ? toIncomeInvoice(row) : null;
    },

    list: async (organizationId, filter, page) => {
      const cursor = page.cursor;
      const rows = await db().incomeInvoice.findMany({
        where: {
          organizationId,
          status: typeof filter.status === 'string' ? filter.status : { in: [...(filter.status ?? ['TO_REVIEW'])] },
          ...(filter.unknown === undefined ? {} : { unknownAt: filter.unknown ? { not: null } : null }),
          ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
      });
      const items = rows.slice(0, page.limit).map(toIncomeInvoice);
      const last = items.at(-1);
      return { items, nextCursor: rows.length > page.limit && last ? { createdAt: last.createdAt, id: last.id } : null };
    },

    counts: async (organizationId) => {
      const [toReview, reading] = await Promise.all([
        db().incomeInvoice.count({ where: { organizationId, status: 'TO_REVIEW' } }),
        db().incomeInvoice.count({ where: { organizationId, status: 'TO_REVIEW', OR: [{ readStatus: 'PENDING' }, { aiReadStatus: 'PENDING' }] } }),
      ]);
      return { toReview, reading };
    },

    directionCounts: async (organizationId) =>
      directionCountsOf(
        (await db().incomeInvoice.findMany({ where: { organizationId, status: 'TO_REVIEW', unknownAt: null }, select: { billToYou: true, docType: true, read: true, edited: true } })).map((r) => ({ billToYou: r.billToYou, docType: r.docType as IncomeInvoiceDocType | null, read: r.read as JsonObject | null, edited: r.edited as JsonObject | null })),
      ),

    countUnknown: (organizationId) => db().incomeInvoice.count({ where: { organizationId, status: 'TO_REVIEW', unknownAt: { not: null } } }),
    setUnknown: (organizationId, id, expectedVersion, at) =>
      personWrite(db(), organizationId, id, async () => (await db().incomeInvoice.updateMany({ where: { id, organizationId, status: 'TO_REVIEW', version: expectedVersion }, data: { unknownAt: at, version: { increment: 1 } } })).count, true),

    saveEdited: (organizationId, id, expectedVersion, edited) =>
      personWrite(
        db(),
        organizationId,
        id,
        async () => (await db().incomeInvoice.updateMany({ where: { id, organizationId, status: 'TO_REVIEW', version: expectedVersion }, data: { edited: edited as Prisma.InputJsonValue, version: { increment: 1 } } })).count,
        true,
      ),

    discard: async (organizationId, id, at, purgeAfter) => {
      const row = await db().incomeInvoice.findFirst({ where: { id, organizationId } });
      if (row?.status === 'DISCARDED') return { kind: 'updated', record: toIncomeInvoice(row) };
      return personWrite(
        db(),
        organizationId,
        id,
        async () => (await db().incomeInvoice.updateMany({ where: { id, organizationId, status: 'TO_REVIEW' }, data: { status: 'DISCARDED', discardedAt: at, purgeAfter, version: { increment: 1 } } })).count,
        false,
      );
    },

    markMoved: (organizationId, id, receiptId, _at, purgeAfter) =>
      personWrite(
        db(),
        organizationId,
        id,
        async () =>
          (
            await db().incomeInvoice.updateMany({
              where: { id, organizationId, status: 'TO_REVIEW' },
              data: { status: 'MOVED', outcome: { action: 'moved', receiptId } satisfies IncomeInvoiceOutcome, purgeAfter, version: { increment: 1 } },
            })
          ).count,
        false,
      ),

    // MUT-507 review: only a To-review item is read; a discarded, moved or approved one never is (its read stays PENDING, unswept).
    claimRead: async (id, now, leaseMs) => {
      const { count } = await db().incomeInvoice.updateMany({
        where: { id, status: 'TO_REVIEW', readStatus: 'PENDING', OR: [{ readLeaseUntil: null }, { readLeaseUntil: { lt: now } }] },
        data: { readLeaseUntil: new Date(now.getTime() + leaseMs), readAttempts: { increment: 1 } },
      });
      // The give-up clock starts at the first claim; only the claimer (it holds the lease) stamps it.
      if (count === 1) await db().incomeInvoice.updateMany({ where: { id, readFirstClaimedAt: null }, data: { readFirstClaimedAt: now } });
      const row = await byId(id);
      if (count === 1 && row) return { kind: 'claimed', record: toIncomeInvoice(row) };
      return row?.status === 'TO_REVIEW' && row.readStatus === 'PENDING' ? { kind: 'busy' } : { kind: 'none' };
    },

    releaseRead: async (id) => {
      await db().incomeInvoice.updateMany({ where: { id, readStatus: 'PENDING' }, data: { readLeaseUntil: null } });
    },

    finishRead: async (id, outcome) => {
      const found = await byId(id);
      if (!found) return { kind: 'not_found' };
      const written =
        outcome.status === 'FAILED'
          ? { readStatus: 'FAILED', readFailReason: outcome.failReason.slice(0, 40) }
          : { readStatus: 'DONE', readFailReason: null, read: outcome.read as Prisma.InputJsonValue, docType: outcome.docType, billToYou: outcome.billToYou, readerVersion: outcome.readerVersion.slice(0, 40), readNumber: readNumberOf(outcome.read) };
      // A person never loses an edit to a read: `edited` and `version` are not written.
      const saved = await db().incomeInvoice.updateMany({ where: { id, readStatus: 'PENDING', status: 'TO_REVIEW' }, data: { ...written, readLeaseUntil: null } });
      if (saved.count === 1) return { kind: 'saved', record: toIncomeInvoice((await byId(id))!) };
      // No longer To review: the read ends, and nothing it found is written.
      const ended = await db().incomeInvoice.updateMany({ where: { id, readStatus: 'PENDING', status: { not: 'TO_REVIEW' } }, data: { readStatus: outcome.status, readLeaseUntil: null } });
      if (ended.count === 1) return { kind: 'skipped', record: toIncomeInvoice((await byId(id))!) };
      return { kind: 'not_pending' };
    },

    listPendingForSweep: async (now, limit) =>
      (
        await db().incomeInvoice.findMany({
          where: { readStatus: 'PENDING', status: 'TO_REVIEW', OR: [{ readLeaseUntil: null }, { readLeaseUntil: { lt: now } }] },
          orderBy: [{ readRequestedAt: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toIncomeInvoice),

    // Slice 6 (ADR-371): the AI fallback's read. Each step one conditional UPDATE; `edited` and `version` are never written.
    // An item that left To review is still claimed (unlike the OCR read): the phase ends it SKIPPED before sending anything.
    markAiPending: async (id, at) => {
      const { count } = await db().incomeInvoice.updateMany({ where: { id, status: 'TO_REVIEW', readStatus: 'DONE', aiReadStatus: 'NONE' }, data: { aiReadStatus: 'PENDING', aiReadRequestedAt: at, aiReadFailReason: null } });
      const row = count === 1 ? await byId(id) : null;
      return row ? toIncomeInvoice(row) : null;
    },

    claimAiRead: async (id, now, leaseMs) => {
      const { count } = await db().incomeInvoice.updateMany({
        where: { id, aiReadStatus: 'PENDING', OR: [{ aiReadLeaseUntil: null }, { aiReadLeaseUntil: { lt: now } }] },
        data: { aiReadLeaseUntil: new Date(now.getTime() + leaseMs), aiReadAttempts: { increment: 1 } },
      });
      const row = await byId(id);
      if (count === 1 && row) return { kind: 'claimed', record: toIncomeInvoice(row) };
      return row?.aiReadStatus === 'PENDING' ? { kind: 'busy' } : { kind: 'none' };
    },

    releaseAiRead: async (id) => {
      await db().incomeInvoice.updateMany({ where: { id, aiReadStatus: 'PENDING' }, data: { aiReadLeaseUntil: null } });
    },

    finishAiRead: async (id, outcome) => {
      const found = await byId(id);
      if (!found) return { kind: 'not_found' };
      const written =
        outcome.status === 'DONE'
          ? { aiReadStatus: 'DONE', aiReadFailReason: null, ...(outcome.read ? { read: outcome.read as Prisma.InputJsonValue, readNumber: readNumberOf(outcome.read) } : {}) }
          : { aiReadStatus: outcome.status, aiReadFailReason: outcome.failReason ? outcome.failReason.slice(0, 40) : null };
      const saved = await db().incomeInvoice.updateMany({ where: { id, aiReadStatus: 'PENDING', status: 'TO_REVIEW' }, data: { ...written, aiReadLeaseUntil: null } });
      if (saved.count === 1) return { kind: 'saved', record: toIncomeInvoice((await byId(id))!) };
      // No longer To review: the AI read ends, and nothing it found is written.
      const ended = await db().incomeInvoice.updateMany({ where: { id, aiReadStatus: 'PENDING', status: { not: 'TO_REVIEW' } }, data: { aiReadStatus: 'SKIPPED', aiReadLeaseUntil: null } });
      if (ended.count === 1) return { kind: 'skipped', record: toIncomeInvoice((await byId(id))!) };
      return { kind: 'not_pending' };
    },

    listAiPendingForSweep: async (now, limit) =>
      (
        await db().incomeInvoice.findMany({
          where: { aiReadStatus: 'PENDING', OR: [{ aiReadLeaseUntil: null }, { aiReadLeaseUntil: { lt: now } }] },
          orderBy: [{ aiReadRequestedAt: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toIncomeInvoice),

    saveSuggestion: async (id, suggestion) => (await db().incomeInvoice.updateMany({ where: { id, status: 'TO_REVIEW' }, data: { suggestion: json(suggestion) } })).count === 1,

    listForCleanup: async (bounds, limit) =>
      (
        await db().incomeInvoice.findMany({
          where: {
            OR: [
              { status: 'PENDING_UPLOAD', createdAt: { lt: bounds.pendingUploadBefore } },
              { status: { in: ['DISCARDED', 'MOVED'] }, storageKey: { not: '' }, purgeAfter: { lte: bounds.now } },
            ],
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toIncomeInvoice),

    removeForCleanup: async (id, bounds) => {
      const row = await byId(id);
      if (!row || !dueForCleanup(toIncomeInvoice(row), bounds)) return null;
      const { count } =
        row.status === 'PENDING_UPLOAD'
          ? await db().incomeInvoice.deleteMany({ where: { id, status: 'PENDING_UPLOAD', createdAt: { lt: bounds.pendingUploadBefore } } })
          : await db().incomeInvoice.updateMany({ where: { id, status: row.status, storageKey: row.storageKey, purgeAfter: { lte: bounds.now } }, data: { storageKey: '', purgeAfter: null } });
      return count === 1 ? { storageKey: row.storageKey } : null;
    },

    claimForApproval: (input) => db().$transaction((tx) => claimIncomeInvoiceForApprovalTx(tx, input)),

    // MUT-1297 (ADR-458): emailed copies' dedupe (index organizationId, contentSha256) and the read-time duplicate
    // (index organizationId, readNumber). The close is one conditional UPDATE: never a person's item or edit.
    existingContentHashes: async (organizationId, hashes, since) => {
      if (hashes.length === 0) return new Set();
      const rows = await db().incomeInvoice.findMany({
        where: { organizationId, contentSha256: { in: [...hashes] }, status: { in: [...INCOME_INVOICE_HELD_STATUSES] }, createdAt: { gte: since } },
        select: { contentSha256: true },
        distinct: ['contentSha256'],
      });
      return new Set(rows.map((r) => r.contentSha256));
    },

    sameNumber: async (organizationId, query) =>
      (
        await db().incomeInvoice.findMany({
          where: { organizationId, readNumber: query.readNumber, docType: query.docType, status: { in: LIVE }, id: { not: query.excludeId } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      ).map(toIncomeInvoice),

    closeAsDuplicate: async (id, duplicateOf, at, purgeAfter) =>
      (
        await db().incomeInvoice.updateMany({
          where: { id, status: 'TO_REVIEW', source: 'EMAIL', version: 1, edited: { equals: Prisma.DbNull } },
          data: { status: 'DISCARDED', discardReason: 'DUPLICATE', duplicateOf, discardedAt: at, purgeAfter },
        })
      ).count === 1,

    // Slice 4: four indexed reads at most (the live-number index, issued documents by entry, customers by id).
    matchFacts: async (organizationId, query) => {
      const [same, invoiced, receipted, customers] = await Promise.all([
        query.number === null
          ? null
          : db().externalInvoice.findFirst({ where: { organizationId, number: query.number, removedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
        query.receivableIds.length === 0
          ? []
          : db().issuedDocument.findMany({ where: { organizationId, receivableId: { in: [...query.receivableIds] }, docType: { notIn: ['CREDIT_NOTE', 'PAYMENT_REQUEST'] } }, select: { receivableId: true }, distinct: ['receivableId'] }),
        query.paymentIds.length === 0
          ? []
          : Promise.all([
              db().issuedDocument.findMany({ where: { organizationId, paymentId: { in: [...query.paymentIds] }, docType: { in: ['RECEIPT', 'TAX_INVOICE_RECEIPT'] } }, select: { paymentId: true }, distinct: ['paymentId'] }),
              // MUT-1481: a payment on a later line of a receipt or invoice-receipt is documented too.
              db().issuedDocumentPaymentLine.findMany({ where: { organizationId, paymentId: { in: [...query.paymentIds] } }, select: { paymentId: true } }),
            ]).then(([docs, lines]) => [...docs, ...lines]),
        query.customerIds.length === 0 ? [] : db().customer.findMany({ where: { organizationId, id: { in: [...query.customerIds] } }, select: { id: true, name: true, taxId: true } }),
      ]);
      return {
        sameNumber: same
          ? { ...same, entryKind: same.entryKind === 'RECEIVED' ? 'RECEIVED' : 'OWED', docType: (EXTERNAL_INVOICE_DOC_TYPES as readonly string[]).includes(same.docType ?? '') ? (same.docType as ExternalInvoiceDocType) : null }
          : null,
        documentedReceivableIds: invoiced.flatMap((d) => (d.receivableId ? [d.receivableId] : [])),
        documentedPaymentIds: [...new Set(receipted.flatMap((d) => (d.paymentId ? [d.paymentId] : [])))],
        customers,
      };
    },

    approvalClients: async (organizationId, query) => {
      const select = { id: true, name: true, taxId: true } as const;
      const orderBy = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
      const [withTaxId, active] = await Promise.all([
        query.taxIds.length === 0 ? [] : db().customer.findMany({ where: { organizationId, status: 'ACTIVE', taxId: { in: [...query.taxIds] } }, orderBy, select }),
        query.byName ? db().customer.findMany({ where: { organizationId, status: 'ACTIVE' }, orderBy, take: CLIENT_NAME_SCAN_MAX, select }) : [],
      ]);
      return { withTaxId, active };
    },
  };
}

// ---- Tx-level helpers for approval (MUT-507 slice 5 composes them; each item is its own transaction) ----

/**
 * Approval's claim inside the caller's transaction: TO_REVIEW → APPROVED with `outcome`, the person and the time, as
 * one conditional UPDATE. Postgres holds the row lock until the caller commits, so a second claim of the same item
 * waits, then matches nothing and answers the winner's stored outcome (`already_approved`): two tabs can't both
 * approve, and a retry after a 5xx answers `approved`. A caller that only knows the outcome after its writes claims
 * with a provisional one first and calls `setIncomeInvoiceOutcomeTx` before it commits; anything it throws rolls the
 * claim back with the rest.
 */
export async function claimIncomeInvoiceForApprovalTx(tx: Tx, input: ClaimIncomeInvoiceForApprovalInput): Promise<ClaimIncomeInvoiceForApprovalResult> {
  const pinned = input.expected ? { version: input.expected.version, readStatus: input.expected.readStatus, aiReadStatus: input.expected.aiReadStatus } : {};
  const { count } = await tx.incomeInvoice.updateMany({
    where: { id: input.id, organizationId: input.organizationId, status: 'TO_REVIEW', ...pinned },
    data: { status: 'APPROVED', outcome: input.outcome as unknown as Prisma.InputJsonValue, approvedAt: input.at, approvedByUserId: input.userId, approvedNumber: input.number ?? null, version: { increment: 1 } },
  });
  const row = await tx.incomeInvoice.findFirst({ where: { id: input.id, organizationId: input.organizationId } });
  if (!row) return { kind: 'not_found' };
  const record = toIncomeInvoice(row);
  if (count === 1) return { kind: 'claimed', record };
  if (record.status === 'APPROVED') return { kind: 'already_approved', record, outcome: record.outcome };
  if (record.status === 'TO_REVIEW') return { kind: 'stale', record };
  return { kind: 'not_reviewable', record };
}

/**
 * MUT-507 review: the oldest approved credit note of the profile with this number, and the Owed it credited. A credit
 * writes no link, so this is how a second approval of the same credit note is found (index organizationId, approvedNumber).
 * `excludeIds`: the items this approval just claimed (their claim stamped the number).
 */
export async function approvedCreditNoteTx(tx: Tx, organizationId: string, number: string, excludeIds: readonly string[]): Promise<{ receivableId: string | null } | null> {
  const row = await tx.incomeInvoice.findFirst({
    where: { organizationId, approvedNumber: number, status: 'APPROVED', id: { notIn: [...excludeIds] }, outcome: { path: ['action'], equals: 'credit' } },
    orderBy: [{ approvedAt: 'asc' }, { id: 'asc' }],
    select: { outcome: true },
  });
  return row ? { receivableId: (row.outcome as unknown as IncomeInvoiceOutcome | null)?.receivableId ?? null } : null;
}

/** The outcome of an item this transaction claimed (the entries it made are known only after its writes). */
export async function setIncomeInvoiceOutcomeTx(tx: Tx, organizationId: string, id: string, outcome: IncomeInvoiceOutcome): Promise<void> {
  await tx.incomeInvoice.updateMany({ where: { id, organizationId, status: 'APPROVED' }, data: { outcome: outcome as unknown as Prisma.InputJsonValue } });
}

/** The item's scan state, for the INVOICE attachment approval creates under the item's `attachmentId` (no second scan). */
export async function incomeInvoiceScanStateTx(tx: Tx, organizationId: string, id: string) {
  return tx.incomeInvoice.findFirst({
    where: { id, organizationId },
    select: { attachmentId: true, storageKey: true, filename: true, mimeType: true, sizeBytes: true, scanStatus: true, objectGeneration: true, scannedAt: true, scanEngine: true, scanAttempts: true, scanQueuedAt: true },
  });
}
