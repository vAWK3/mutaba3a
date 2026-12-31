import type { BooksCheckFinding, BooksCheckFixAll, BooksCheckRun, Prisma, PrismaClient } from '@prisma/client';
import type { Confidence, Finding, FindingAction, FindingRefs, FindingStatus, Rule, RunCounts, RunStatus, RunTrigger } from '../books-check/types.js';
import type { IsoDate } from '../dates.js';
import { allocationCheckColumns, clearsAllocationCheck } from './allocation-check-columns.js';
import { beforeOf, type ResolutionStep } from './books-check-resolution.js';
import type { ApprovedReceiptFields, BooksCheckFindingRecord, BooksCheckFixAllRecord, BooksCheckRepository, BooksCheckResolutionInput, BooksCheckResolutionResult, CreateExpenseInput, ExpenseRecord, BooksCheckRunRecord, BooksCheckUndoStep, ReceiptDocumentKind, ReceiptSuggestion } from './ports.js';
import { toExpenseReceipt } from './prisma.js';

/**
 * MUT-1060 (ADR-432): the books check on Postgres. A run starts under the profile's advisory lock (one at a time per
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

function toFixAll(row: BooksCheckFixAll): BooksCheckFixAllRecord {
  return { id: row.id, runId: row.runId, organizationId: row.organizationId, appliedByUserId: row.appliedByUserId, appliedAt: row.appliedAt, undoneAt: row.undoneAt, findingIds: row.findingIds as unknown as string[] };
}

const lockKey = (organizationId: string) => `books_check:${organizationId}`;

type Tx = Prisma.TransactionClient;

/** What the resolution's transaction borrows from the ledger store. */
export interface BooksCheckWrites {
  lockOpenPeriod(tx: Tx, organizationId: string, dates: ReadonlyArray<string | null | undefined>): Promise<void>;
  createExpense(tx: Tx, input: CreateExpenseInput, at: Date): Promise<ExpenseRecord>;
  asLockConflict(err: unknown): unknown;
}

/** Rolls the resolution back with its outcome. */
class Refused extends Error {
  constructor(readonly result: Exclude<BooksCheckResolutionResult, { kind: 'done' }>) {
    super(result.kind);
  }
}

async function commitTx(tx: Tx, writes: BooksCheckWrites, input: BooksCheckResolutionInput): Promise<BooksCheckResolutionResult> {
  const { organizationId, at } = input;
  const refuse = (kind: 'stale' | 'gone' | 'not_open' | 'posted' | 'too_many_receipts') => new Refused({ kind });
  // The org row, then expenses, then receipts, each in id order: the order the other expense writes lock in.
  const planned = [...input.expenses].sort((a, b) => a.id.localeCompare(b.id));
  const dated = await tx.expense.findMany({ where: { organizationId, id: { in: planned.map((e) => e.id) } }, select: { occurredOn: true } });
  await writes.lockOpenPeriod(tx, organizationId, [...dated.map((e) => e.occurredOn), ...planned.map((e) => e.patch?.occurredOn), input.create?.occurredOn]);

  const expenses = new Map<string, ExpenseRecord>();
  for (const change of planned) {
    await tx.$queryRaw`SELECT "id" FROM "expenses" WHERE "id" = ${change.id}::uuid AND "organizationId" = ${organizationId}::uuid FOR NO KEY UPDATE`;
    const row = await tx.expense.findFirst({ where: { id: change.id, organizationId } });
    if (!row || (row.deletedAt !== null) !== Boolean(change.restore) || row.version !== change.version) throw refuse('stale');
    if (row.billPaymentId && (change.patch || change.remove)) throw refuse('posted');
    expenses.set(change.id, row as ExpenseRecord);
  }
  const receipts = new Map<string, { expenseId: string | null; status: string; deletedAt: Date | null; purgeAfter: Date | null; version: number }>();
  for (const change of [...input.receipts].sort((a, b) => a.id.localeCompare(b.id))) {
    await tx.$queryRaw`SELECT "id" FROM "expense_receipts" WHERE "id" = ${change.id}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
    const row = await tx.expenseReceipt.findFirst({ where: { id: change.id, organizationId }, select: { expenseId: true, status: true, deletedAt: true, purgeAfter: true, version: true } });
    if (!row) throw refuse('stale');
    if (change.restore && (!row.purgeAfter || row.purgeAfter <= at)) throw refuse('gone');
    if ((row.deletedAt !== null) !== Boolean(change.restore) || row.version !== change.version || row.status !== 'READY') throw refuse('stale');
    receipts.set(change.id, row);
  }
  for (const change of input.expenses) {
    if (!change.remove) continue;
    // A receipt filed on it since it was read is not in the plan: it would be left on a deleted expense.
    const unlisted = await tx.expenseReceipt.count({ where: { organizationId, expenseId: change.id, status: 'READY', deletedAt: null, id: { notIn: input.receipts.map((r) => r.id) } } });
    if (unlisted > 0) throw refuse('stale');
  }

  const created = input.create ? await writes.createExpense(tx, input.create, at) : null;
  const undo: ResolutionStep = { op: 'resolution', expenses: [], receipts: [], ...(input.remember ? { forget: input.remember.subjectKey } : {}) };
  if (created) undo.expenses.push({ id: created.id, version: created.version, remove: true });
  for (const change of input.expenses) {
    const was = expenses.get(change.id)!;
    if (!change.patch && !change.remove && !change.restore) {
      undo.expenses.push({ id: change.id, version: was.version });
      continue;
    }
    const data: Prisma.ExpenseUncheckedUpdateInput = { version: { increment: 1 }, updatedAt: at };
    for (const [k, v] of Object.entries(change.patch ?? {})) if (v !== undefined) (data as Record<string, unknown>)[k] = v;
    if (change.patch && clearsAllocationCheck(change.patch)) Object.assign(data, allocationCheckColumns(null));
    if (change.remove) data.deletedAt = at;
    if (change.restore) data.deletedAt = null;
    await tx.expense.update({ where: { id: change.id }, data });
    undo.expenses.push({ id: change.id, version: was.version + 1, ...(change.patch ? { before: beforeOf(was, change.patch) } : {}), ...(change.remove ? { restore: true } : {}), ...(change.restore ? { remove: true } : {}) });
  }

  const receiving = new Set<string>();
  for (const change of input.receipts) {
    const was = receipts.get(change.id)!;
    const target = change.expenseId === 'new' ? created!.id : change.expenseId;
    const moves = target !== undefined && target !== was.expenseId;
    if (!moves && !change.remove && !change.restore) {
      undo.receipts.push({ id: change.id, version: was.version });
      continue;
    }
    if (target && moves) {
      const live = await tx.expense.count({ where: { id: target, organizationId, deletedAt: null } });
      if (!live) throw refuse('stale');
      receiving.add(target);
    }
    await tx.expenseReceipt.update({
      where: { id: change.id },
      data: {
        version: { increment: 1 },
        ...(moves ? { expenseId: target, filingStatus: target ? 'FILED' : 'TO_REVIEW', ...(target ? {} : { unknownAt: null }) } : {}),
        ...(change.approved ? { approved: change.approved as unknown as Prisma.InputJsonValue, approvedAt: at, approvedByUserId: input.userId } : {}),
        ...(change.remove ? { deletedAt: at, purgeAfter: input.purgeAfter } : {}),
        ...(change.restore ? { deletedAt: null, purgeAfter: null } : {}),
      },
    });
    undo.receipts.push({ id: change.id, version: was.version + 1, ...(moves ? { expenseId: was.expenseId } : {}), ...(change.remove ? { restore: true } : {}), ...(change.restore ? { remove: true } : {}) });
  }
  for (const id of receiving) {
    if ((await tx.expenseReceipt.count({ where: { organizationId, expenseId: id, status: 'READY', deletedAt: null } })) > input.maxReceipts) throw refuse('too_many_receipts');
  }

  if (input.remember) {
    const { subjectKey, dataFingerprint } = input.remember;
    await tx.booksCheckDismissal.upsert({
      where: { organizationId_subjectKey: { organizationId, subjectKey } },
      create: { organizationId, subjectKey, dataFingerprint, dismissedByUserId: input.userId, dismissedAt: at },
      update: { dataFingerprint, dismissedByUserId: input.userId, dismissedAt: at },
    });
  }
  if (input.forget) await tx.booksCheckDismissal.deleteMany({ where: { organizationId, subjectKey: input.forget } });

  const { count } = await tx.booksCheckFinding.updateMany({
    where: { id: input.finding.id, organizationId, status: input.finding.from },
    data: input.finding.from === 'OPEN' ? { status: 'APPLIED', appliedAt: at, appliedByUserId: input.userId, inverse: [undo] as unknown as Prisma.InputJsonValue, fixAllId: null } : { status: 'UNDONE' },
  });
  if (count !== 1) throw refuse('not_open');
  return { kind: 'done', createdExpenseId: created?.id ?? null };
}

export function prismaBooksCheck(db: () => PrismaClient, writes: BooksCheckWrites): BooksCheckRepository {
  const newestDone = (tx: Prisma.TransactionClient | PrismaClient, organizationId: string) =>
    tx.booksCheckRun.findFirst({ where: { organizationId, status: 'DONE' }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }] });

  return {
    snapshot: async (organizationId, bounds) => {
      const prisma = db();
      const [receipts, expenses, conversions, vendors, bills, writtenOff] = await Promise.all([
        prisma.expenseReceipt.findMany({
          where: {
            organizationId,
            deletedAt: null,
            status: 'READY',
            // MUT-2236: a receipt on an agent's expense waiting To review is not in the books yet.
            NOT: { expense: { is: { approval: 'TO_REVIEW' } } },
            OR: [{ filingStatus: 'TO_REVIEW' }, { createdAt: { gte: bounds.receiptsCreatedSince } }, { expense: { is: { occurredOn: { gte: bounds.expensesFrom } } } }],
          },
        }),
        prisma.expense.findMany({ where: { organizationId, deletedAt: null, approval: { not: 'TO_REVIEW' }, occurredOn: { gte: bounds.expensesFrom } } }),
        prisma.conversion.findMany({ where: { organizationId, deletedAt: null, occurredOn: { gte: bounds.conversionsFrom } } }),
        prisma.vendor.findMany({ where: { organizationId }, select: { id: true, registrationKey: true, lastCategoryId: true, names: { select: { nameKey: true } } } }),
        // MUT-1422: every OPEN bill, and every SETTLED one a posted payment paid inside the window (indexes: (organizationId, status, dueDate), (organizationId, billId)).
        prisma.bill.findMany({
          where: { organizationId, deletedAt: null, OR: [{ status: 'OPEN' }, { allocations: { some: { billPayment: { status: 'POSTED', paidOn: { gte: bounds.expensesFrom } } } } }] },
          select: { id: true, vendor: true, currency: true, grossMinor: true, dueDate: true, status: true, allocations: { select: { billPayment: { select: { paidOn: true, status: true } } } } },
        }),
        // MUT-1662 (R14): written-off owed items in the window, each with the number of the tax invoice issued for it (index: (organizationId, receivableId) on issued documents).
        bounds.withWrittenOff
          ? prisma.receivable.findMany({
              where: { organizationId, deletedAt: null, writtenOffMinor: { gt: 0n }, writtenOffOn: { gte: bounds.expensesFrom } },
              select: { id: true, version: true, currency: true, writtenOffMinor: true, writtenOffOn: true, customerId: true },
              orderBy: { id: 'asc' },
            })
          : [],
      ]);
      const invoices = writtenOff.length
        ? await prisma.issuedDocument.findMany({
            where: { organizationId, receivableId: { in: writtenOff.map((w) => w.id) }, docType: { notIn: ['CREDIT_NOTE', 'PAYMENT_REQUEST'] } },
            select: { receivableId: true, number: true },
            orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
          })
        : [];
      const customers = invoices.length ? await prisma.customer.findMany({ where: { organizationId, id: { in: writtenOff.map((w) => w.customerId) } }, select: { id: true, name: true } }) : [];
      const nameOf = new Map(customers.map((c) => [c.id, c.name]));
      const invoiceOf = new Map<string, number>();
      for (const d of invoices) if (d.receivableId && !invoiceOf.has(d.receivableId)) invoiceOf.set(d.receivableId, d.number);
      return {
        receipts: receipts.map(toExpenseReceipt),
        expenses,
        conversions,
        vendors: vendors.map((v) => ({ id: v.id, registrationKey: v.registrationKey, lastCategoryId: v.lastCategoryId, nameKeys: v.names.map((n) => n.nameKey).sort() })),
        bills: bills.map((b) => ({
          id: b.id,
          vendor: b.vendor,
          currency: b.currency,
          grossMinor: b.grossMinor,
          dueDate: b.dueDate as IsoDate,
          status: b.status,
          lastPaidOn: (b.allocations.map((a) => (a.billPayment.status === 'POSTED' ? a.billPayment.paidOn : '')).sort().at(-1) || null) as IsoDate | null,
        })),
        writtenOff: writtenOff.flatMap((w) => (invoiceOf.has(w.id) && w.writtenOffOn ? [{ id: w.id, version: w.version, currency: w.currency, writtenOffMinor: w.writtenOffMinor, writtenOffOn: w.writtenOffOn as IsoDate, taxInvoiceNumber: invoiceOf.get(w.id)!, customerName: nameOf.get(w.customerId) ?? null }] : [])),
      };
    },

    siblingRows: async (organizationIds, filter) => {
      if (organizationIds.length === 0) return [];
      const prisma = db();
      const orgs = { in: [...organizationIds] };
      // Indexes: (organizationId, contentSha256) for the files, (organizationId, occurredOn) for the expenses.
      const [receipts, expenses] = await Promise.all([
        filter.hashes.length
          ? prisma.expenseReceipt.findMany({
              where: {
                organizationId: orgs,
                contentSha256: { in: [...filter.hashes] },
                deletedAt: null,
                status: 'READY',
                NOT: { expense: { is: { approval: 'TO_REVIEW' } } },
                OR: [{ filingStatus: 'TO_REVIEW' }, { createdAt: { gte: filter.bounds.receiptsCreatedSince } }, { expense: { is: { occurredOn: { gte: filter.bounds.expensesFrom } } } }],
              },
            })
          : [],
        filter.amounts.length || filter.expenseIds?.length
          ? prisma.expense.findMany({ where: { organizationId: orgs, deletedAt: null, approval: { not: 'TO_REVIEW' }, occurredOn: { gte: filter.bounds.expensesFrom }, OR: [{ amountMinor: { in: [...filter.amounts] } }, { id: { in: [...(filter.expenseIds ?? [])] } }] } })
          : [],
      ]);
      const onExpenses = expenses.length
        ? await prisma.expenseReceipt.findMany({ where: { expenseId: { in: expenses.map((e) => e.id) }, deletedAt: null, status: 'READY' }, select: { id: true, expenseId: true, organizationId: true } })
        : [];
      return organizationIds.map((organizationId) => ({
        organizationId,
        receipts: receipts.filter((r) => r.organizationId === organizationId).map(toExpenseReceipt),
        expenses: expenses.filter((e) => e.organizationId === organizationId),
        receiptsOnExpenses: onExpenses.flatMap((r) => (r.organizationId === organizationId && r.expenseId ? [{ id: r.id, expenseId: r.expenseId }] : [])),
      }));
    },

    dismissals: async (organizationId) => db().booksCheckDismissal.findMany({ where: { organizationId }, select: { subjectKey: true, dataFingerprint: true } }),

    startRun: (input, staleBefore) =>
      db().$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey(input.organizationId)}))`;
        if (input.uploadBatchId) {
          const batch = await tx.booksCheckRun.findFirst({ where: { organizationId: input.organizationId, uploadBatchId: input.uploadBatchId } });
          if (batch) return { run: toBooksCheckRun(batch), created: false };
        }
        // MUT-1061: a batch's run never waits for another: its receipts must be checked once they are read.
        if (!input.uploadBatchId) {
          const running = await tx.booksCheckRun.findFirst({ where: { organizationId: input.organizationId, status: 'RUNNING', startedAt: { gte: staleBefore } }, orderBy: { startedAt: 'desc' } });
          if (running) return { run: toBooksCheckRun(running), created: false };
        }
        // A RUNNING run older than that died with its process.
        await tx.booksCheckRun.updateMany({ where: { organizationId: input.organizationId, status: 'RUNNING', startedAt: { lt: staleBefore } }, data: { status: 'FAILED', finishedAt: input.startedAt } });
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

    getRun: async (runId) => {
      const run = await db().booksCheckRun.findUnique({ where: { id: runId } });
      return run ? toBooksCheckRun(run) : null;
    },

    findingsOfRun: async (organizationId, runId) =>
      (await db().booksCheckFinding.findMany({ where: { organizationId, runId }, orderBy: [{ rule: 'asc' }, { subjectKey: 'asc' }] })).map(toBooksCheckFinding),

    runForBatch: async (organizationId, uploadBatchId) => {
      const run = await db().booksCheckRun.findFirst({ where: { organizationId, uploadBatchId } });
      return run ? toBooksCheckRun(run) : null;
    },

    batchReceipts: async (organizationId, uploadBatchId) => {
      const rows = await db().expenseReceipt.findMany({ where: { organizationId, uploadBatchId, deletedAt: null, status: 'READY' }, select: { id: true, readStatus: true, aiReadStatus: true }, orderBy: { id: 'asc' } });
      return {
        receiptIds: rows.map((r) => r.id),
        pending: rows.filter((r) => r.readStatus === 'PENDING' || r.aiReadStatus === 'PENDING').length,
        failed: rows.filter((r) => r.readStatus === 'FAILED').length,
      };
    },

    settledBatchesWithoutRun: async (since, minSize, limit) =>
      db().$queryRaw<Array<{ organizationId: string; uploadBatchId: string }>>`
        SELECT r."organizationId"::text AS "organizationId", r."uploadBatchId"::text AS "uploadBatchId"
        FROM "expense_receipts" r
        WHERE r."uploadBatchId" IS NOT NULL AND r."deletedAt" IS NULL AND r."status" = 'READY'
          AND NOT EXISTS (SELECT 1 FROM "books_check_runs" b WHERE b."organizationId" = r."organizationId" AND b."uploadBatchId" = r."uploadBatchId")
        GROUP BY r."organizationId", r."uploadBatchId"
        HAVING COUNT(*) >= ${minSize}
          AND COUNT(*) FILTER (WHERE r."readStatus" = 'PENDING' OR r."aiReadStatus" = 'PENDING') = 0
          AND MAX(r."createdAt") >= ${since}
        ORDER BY MAX(r."createdAt") ASC, r."organizationId", r."uploadBatchId"
        LIMIT ${limit}`,

    getFinding: async (organizationId, id) => {
      const row = await db().booksCheckFinding.findFirst({ where: { id, organizationId } });
      return row ? toBooksCheckFinding(row) : null;
    },

    versionsOf: async (organizationId, receiptIds, expenseIds) => {
      const [receipts, expenses] = await Promise.all([
        receiptIds.length ? db().expenseReceipt.findMany({ where: { organizationId, id: { in: [...receiptIds] }, deletedAt: null }, select: { id: true, version: true } }) : [],
        expenseIds.length ? db().expense.findMany({ where: { organizationId, id: { in: [...expenseIds] }, deletedAt: null }, select: { id: true, version: true } }) : [],
      ]);
      return [...receipts, ...expenses];
    },

    markApplied: async (id, change) => {
      const { count } = await db().booksCheckFinding.updateMany({
        where: { id, status: 'OPEN' },
        data: { status: 'APPLIED', appliedAt: change.at, appliedByUserId: change.userId, inverse: change.inverse as unknown as Prisma.InputJsonValue, fixAllId: change.fixAllId ?? null },
      });
      return count === 1;
    },

    setFindingStatus: async (id, from, to) => (await db().booksCheckFinding.updateMany({ where: { id, status: from }, data: { status: to } })).count === 1,

    dismiss: async (organizationId, subjectKey, dataFingerprint, userId, at) => {
      await db().booksCheckDismissal.upsert({
        where: { organizationId_subjectKey: { organizationId, subjectKey } },
        create: { organizationId, subjectKey, dataFingerprint, dismissedByUserId: userId, dismissedAt: at },
        update: { dataFingerprint, dismissedByUserId: userId, dismissedAt: at },
      });
    },

    undismiss: async (organizationId, subjectKey) => {
      await db().booksCheckDismissal.deleteMany({ where: { organizationId, subjectKey } });
    },

    dismissedFindings: async (organizationId) => {
      const held = new Map((await db().booksCheckDismissal.findMany({ where: { organizationId }, select: { subjectKey: true, dataFingerprint: true } })).map((d) => [d.subjectKey, d.dataFingerprint]));
      if (held.size === 0) return [];
      const rows = await db().booksCheckFinding.findMany({
        where: { organizationId, status: 'DISMISSED', subjectKey: { in: [...held.keys()] } },
        orderBy: [{ run: { startedAt: 'desc' } }, { id: 'desc' }],
      });
      const seen = new Set<string>();
      return rows
        .filter((r) => held.get(r.subjectKey) === r.dataFingerprint && !seen.has(r.subjectKey) && seen.add(r.subjectKey))
        .sort((a, b) => a.rule.localeCompare(b.rule) || a.subjectKey.localeCompare(b.subjectKey))
        .map(toBooksCheckFinding);
    },

    inverseOf: async (id) => ((await db().booksCheckFinding.findUnique({ where: { id }, select: { inverse: true } }))?.inverse ?? null) as unknown as BooksCheckUndoStep[] | null,

    createFixAll: (input) =>
      db().$transaction(async (tx) => {
        const row = await tx.booksCheckFixAll.create({ data: { runId: input.runId, organizationId: input.organizationId, appliedByUserId: input.userId, appliedAt: input.at, findingIds: input.findingIds } });
        if (input.findingIds.length > 0) await tx.booksCheckFinding.updateMany({ where: { id: { in: input.findingIds }, organizationId: input.organizationId }, data: { fixAllId: row.id } });
        return toFixAll(row);
      }),

    getFixAll: async (organizationId, id) => {
      const row = await db().booksCheckFixAll.findFirst({ where: { id, organizationId } });
      return row ? toFixAll(row) : null;
    },

    markFixAllUndone: async (id, at) => (await db().booksCheckFixAll.updateMany({ where: { id, undoneAt: null }, data: { undoneAt: at } })).count === 1,

    deleteReceipt: async (organizationId, receiptId, expectedVersion, at, purgeAfter) => {
      const { count } = await db().expenseReceipt.updateMany({ where: { id: receiptId, organizationId, deletedAt: null, version: expectedVersion }, data: { deletedAt: at, purgeAfter, version: { increment: 1 } } });
      if (count === 1) return { kind: 'done', version: expectedVersion + 1 };
      return (await db().expenseReceipt.count({ where: { id: receiptId, organizationId, deletedAt: null } })) ? { kind: 'stale' } : { kind: 'not_found' };
    },

    restoreReceipt: async (organizationId, receiptId, expectedVersion, at) => {
      const row = await db().expenseReceipt.findFirst({ where: { id: receiptId, organizationId, deletedAt: { not: null } }, select: { purgeAfter: true, version: true } });
      if (!row) return { kind: 'not_found' };
      if (!row.purgeAfter || row.purgeAfter <= at) return { kind: 'gone' };
      const { count } = await db().expenseReceipt.updateMany({
        where: { id: receiptId, organizationId, deletedAt: { not: null }, version: expectedVersion, purgeAfter: { gt: at } },
        data: { deletedAt: null, purgeAfter: null, version: { increment: 1 } },
      });
      return count === 1 ? { kind: 'done', version: expectedVersion + 1 } : { kind: 'stale' };
    },

    unfileReceipt: async (organizationId, receiptId, expenseId, expectedVersion) => {
      const { count } = await db().expenseReceipt.updateMany({
        where: { id: receiptId, organizationId, deletedAt: null, filingStatus: 'FILED', expenseId, version: expectedVersion },
        data: { expenseId: null, filingStatus: 'TO_REVIEW', unknownAt: null, version: { increment: 1 } },
      });
      if (count === 1) return { kind: 'done', version: expectedVersion + 1 };
      return (await db().expenseReceipt.count({ where: { id: receiptId, organizationId, deletedAt: null, filingStatus: 'FILED', expenseId } })) ? { kind: 'stale' } : { kind: 'not_found' };
    },

    deleteExpense: (organizationId, expenseId, expectedVersion, at) =>
      db().$transaction(async (tx) => {
        // The expense, then its receipts: the order expenses.softDelete locks them in.
        const [row] = await tx.$queryRaw<Array<{ version: number; billPaymentId: string | null }>>`
          SELECT "version", "billPaymentId"::text AS "billPaymentId" FROM "expenses" WHERE "id" = ${expenseId}::uuid AND "organizationId" = ${organizationId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
        if (!row) return { kind: 'not_found' as const };
        if (row.billPaymentId) return { kind: 'posted' as const };
        if (row.version !== expectedVersion) return { kind: 'stale' as const };
        await tx.expense.update({ where: { id: expenseId }, data: { deletedAt: at, version: { increment: 1 }, updatedAt: at } });
        const linked = await tx.expenseReceipt.findMany({ where: { organizationId, expenseId, deletedAt: null, status: 'READY' }, select: { id: true, version: true }, orderBy: { id: 'asc' } });
        if (linked.length > 0) await tx.expenseReceipt.updateMany({ where: { id: { in: linked.map((r) => r.id) } }, data: { expenseId: null, filingStatus: 'TO_REVIEW', unknownAt: null, version: { increment: 1 } } });
        return { kind: 'done' as const, version: expectedVersion + 1, receipts: linked.map((r) => ({ id: r.id, version: r.version + 1 })) };
      }),

    restoreExpense: (organizationId, expenseId, expectedVersion, receipts, at) =>
      db().$transaction(async (tx) => {
        const { count } = await tx.expense.updateMany({ where: { id: expenseId, organizationId, deletedAt: { not: null }, version: expectedVersion }, data: { deletedAt: null, version: { increment: 1 }, updatedAt: at } });
        if (count !== 1) return (await tx.expense.count({ where: { id: expenseId, organizationId, deletedAt: { not: null } } })) ? { kind: 'stale' as const } : { kind: 'not_found' as const };
        for (const r of receipts) {
          await tx.expenseReceipt.updateMany({ where: { id: r.id, organizationId, deletedAt: null, filingStatus: 'TO_REVIEW', version: r.version }, data: { expenseId, filingStatus: 'FILED', version: { increment: 1 } } });
        }
        return { kind: 'done' as const, version: expectedVersion + 1 };
      }),

    commit: async (input) => {
      try {
        return await db().$transaction((tx) => commitTx(tx, writes, input), { maxWait: 10_000, timeout: 20_000 });
      } catch (err) {
        if (err instanceof Refused) return err.result;
        throw writes.asLockConflict(err);
      }
    },

    receiptsDuePurge: async (now, limit) =>
      db().expenseReceipt.findMany({ where: { deletedAt: { not: null }, purgeAfter: { lte: now } }, select: { id: true, storageKey: true }, orderBy: { purgeAfter: 'asc' }, take: limit }),

    markReceiptPurged: async (id) => {
      await db().expenseReceipt.updateMany({ where: { id }, data: { purgeAfter: null } });
    },

    subjects: async (organizationId, receiptIds, expenseIds, options) => {
      const prisma = db();
      const readyOnExpense = { where: { status: 'READY' as const, deletedAt: null } };
      const [receipts, expenses] = await Promise.all([
        receiptIds.length
          ? prisma.expenseReceipt.findMany({
              where: { organizationId, id: { in: [...new Set(receiptIds)] }, deletedAt: null },
              select: { id: true, filename: true, mimeType: true, status: true, scanStatus: true, filingStatus: true, expenseId: true, suggested: true, approved: true, documentKind: true },
            })
          : [],
        expenseIds.length
          ? prisma.expense.findMany({
              where: { organizationId, id: { in: [...new Set(expenseIds)] }, deletedAt: null, ...(options?.expensesWithReceipt ? { receipts: { some: readyOnExpense.where } } : {}) },
              select: { id: true, vendor: true, amountMinor: true, currency: true, occurredOn: true, occurredTime: true, categoryId: true, billId: true, billPaymentId: true, notes: true, vatMinor: true, statementConfirmId: true, statementLinkConfirmId: true, receipts: { where: readyOnExpense.where, select: { id: true, mimeType: true, status: true, scanStatus: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
            })
          : [],
      ]);
      return {
        receipts: receipts.map((r) => ({ ...r, documentKind: r.documentKind as ReceiptDocumentKind | null, suggested: r.suggested as unknown as ReceiptSuggestion | null, approved: r.approved as unknown as ApprovedReceiptFields | null })),
        expenses: expenses.map(({ receipts: filed, ...e }) => ({ ...e, readyReceipts: filed.length, pictures: filed })),
      };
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
