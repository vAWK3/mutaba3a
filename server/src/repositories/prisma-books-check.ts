import type { BooksCheckFinding, BooksCheckRun, Prisma, PrismaClient } from '@prisma/client';
import type { Confidence, Finding, FindingAction, FindingRefs, FindingStatus, Rule, RunCounts, RunStatus, RunTrigger } from '../books-check/types.js';
import type { IsoDate } from '../dates.js';
import type { BooksCheckFindingRecord, BooksCheckRepository, BooksCheckRunRecord } from './ports.js';
import { toExpenseReceipt } from './prisma.js';

/**
 * MUT-1060 (ADR-422): the books check on Postgres. A run starts under the profile's advisory lock (one at a time per
 * profile); its findings, the earlier runs' STALE marks and its DONE land in one transaction.
 */
export function toBooksCheckRun(row: BooksCheckRun): BooksCheckRunRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    trigger: row.trigger as RunTrigger,
    uploadBatchId: row.uploadBatchId,
    status: row.status as RunStatus,
    engineVersion: row.engineVersion,
    counts: row.counts as unknown as RunCounts | null,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    requestedByUserId: row.requestedByUserId,
  };
}

export function toBooksCheckFinding(row: BooksCheckFinding): BooksCheckFindingRecord {
  return {
    id: row.id,
    runId: row.runId,
    organizationId: row.organizationId,
    rule: row.rule as Rule,
    confidence: row.confidence as Confidence,
    subjectKey: row.subjectKey,
    dataFingerprint: row.dataFingerprint,
    subjectOn: row.subjectOn as IsoDate | null,
    refs: row.refs as unknown as FindingRefs,
    action: row.action as FindingAction,
    actionArgs: row.actionArgs as unknown as Finding['actionArgs'],
    status: row.status as FindingStatus,
    appliedAt: row.appliedAt,
    appliedByUserId: row.appliedByUserId,
    fixAllId: row.fixAllId,
  };
}

const lockKey = (organizationId: string) => `books_check:${organizationId}`;

export function prismaBooksCheck(db: () => PrismaClient): BooksCheckRepository {
  const newestDone = (tx: Prisma.TransactionClient | PrismaClient, organizationId: string) =>
    tx.booksCheckRun.findFirst({ where: { organizationId, status: 'DONE' }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }] });

  return {
    snapshot: async (organizationId, bounds) => {
      const prisma = db();
      const [receipts, expenses, conversions, vendors] = await Promise.all([
        prisma.expenseReceipt.findMany({
          where: {
            organizationId,
            deletedAt: null,
            status: 'READY',
            OR: [{ filingStatus: 'TO_REVIEW' }, { createdAt: { gte: bounds.receiptsCreatedSince } }, { expense: { is: { occurredOn: { gte: bounds.expensesFrom } } } }],
          },
        }),
        prisma.expense.findMany({ where: { organizationId, deletedAt: null, occurredOn: { gte: bounds.expensesFrom } } }),
        prisma.conversion.findMany({ where: { organizationId, deletedAt: null, occurredOn: { gte: bounds.conversionsFrom } } }),
        prisma.vendor.findMany({ where: { organizationId }, select: { id: true, registrationKey: true, lastCategoryId: true, names: { select: { nameKey: true } } } }),
      ]);
      return {
        receipts: receipts.map(toExpenseReceipt),
        expenses,
        conversions,
        vendors: vendors.map((v) => ({ id: v.id, registrationKey: v.registrationKey, lastCategoryId: v.lastCategoryId, nameKeys: v.names.map((n) => n.nameKey).sort() })),
      };
    },

    dismissals: async (organizationId) => db().booksCheckDismissal.findMany({ where: { organizationId }, select: { subjectKey: true, dataFingerprint: true } }),

    startRun: (input, staleBefore) =>
      db().$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey(input.organizationId)}))`;
        if (input.uploadBatchId) {
          const batch = await tx.booksCheckRun.findFirst({ where: { organizationId: input.organizationId, uploadBatchId: input.uploadBatchId } });
          if (batch) return { run: toBooksCheckRun(batch), created: false };
        }
        const running = await tx.booksCheckRun.findFirst({ where: { organizationId: input.organizationId, status: 'RUNNING', startedAt: { gte: staleBefore } }, orderBy: { startedAt: 'desc' } });
        if (running) return { run: toBooksCheckRun(running), created: false };
        // A RUNNING run older than that died with its process.
        await tx.booksCheckRun.updateMany({ where: { organizationId: input.organizationId, status: 'RUNNING' }, data: { status: 'FAILED', finishedAt: input.startedAt } });
        const run = await tx.booksCheckRun.create({
          data: { organizationId: input.organizationId, trigger: input.trigger, uploadBatchId: input.uploadBatchId, status: 'RUNNING', engineVersion: input.engineVersion, startedAt: input.startedAt, requestedByUserId: input.requestedByUserId },
        });
        return { run: toBooksCheckRun(run), created: true };
      }),

    finishRun: (runId, findings, counts, finishedAt) =>
      db().$transaction(async (tx) => {
        const run = await tx.booksCheckRun.findUnique({ where: { id: runId } });
        if (!run) return null;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey(run.organizationId)}))`;
        const { count } = await tx.booksCheckRun.updateMany({ where: { id: runId, status: 'RUNNING' }, data: { status: 'DONE', counts: counts as unknown as Prisma.InputJsonValue, finishedAt } });
        if (count !== 1) return null;
        await tx.booksCheckFinding.updateMany({ where: { organizationId: run.organizationId, status: 'OPEN', runId: { not: runId } }, data: { status: 'STALE' } });
        if (findings.length > 0) {
          await tx.booksCheckFinding.createMany({
            data: findings.map((f) => ({
              runId,
              organizationId: run.organizationId,
              rule: f.rule,
              confidence: f.confidence,
              subjectKey: f.subjectKey,
              dataFingerprint: f.dataFingerprint,
              subjectOn: f.subjectOn,
              refs: f.refs as unknown as Prisma.InputJsonValue,
              action: f.action,
              actionArgs: f.actionArgs as unknown as Prisma.InputJsonValue,
              status: 'OPEN',
            })),
          });
        }
        return toBooksCheckRun((await tx.booksCheckRun.findUnique({ where: { id: runId } }))!);
      }),

    failRun: async (runId, finishedAt) => {
      await db().booksCheckRun.updateMany({ where: { id: runId, status: 'RUNNING' }, data: { status: 'FAILED', finishedAt } });
    },

    latest: async (organizationId) => {
      const run = await newestDone(db(), organizationId);
      if (!run) return null;
      const rows = await db().booksCheckFinding.findMany({ where: { organizationId, runId: run.id, status: 'OPEN' }, orderBy: [{ rule: 'asc' }, { subjectKey: 'asc' }] });
      return { run: toBooksCheckRun(run), findings: rows.map(toBooksCheckFinding) };
    },

    newestRun: async (organizationId) => {
      const run = await db().booksCheckRun.findFirst({ where: { organizationId }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }] });
      return run ? toBooksCheckRun(run) : null;
    },

    openFindingsForReceipts: async (organizationId, receiptIds) => {
      if (receiptIds.length === 0) return [];
      const run = await newestDone(db(), organizationId);
      if (!run) return [];
      // `?|`: the finding's refs name any of the receipts (a JSONB array of ids).
      const ids = await db().$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "books_check_findings"
        WHERE "organizationId" = ${organizationId}::uuid AND "runId" = ${run.id}::uuid AND "status" = 'OPEN'
          AND ("refs"->'receiptIds') ?| ${[...receiptIds]}::text[]`;
      if (ids.length === 0) return [];
      const rows = await db().booksCheckFinding.findMany({ where: { id: { in: ids.map((r) => r.id) } }, orderBy: [{ rule: 'asc' }, { subjectKey: 'asc' }] });
      return rows.map(toBooksCheckFinding);
    },
  };
}
