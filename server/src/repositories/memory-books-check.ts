import { randomUUID } from 'node:crypto';
import type { Finding, RunCounts } from '../books-check/types.js';
import { backToReview } from '../receipts/unknown.js';
import { allocationCheckColumns, clearsAllocationCheck } from './allocation-check-columns.js';
import { beforeOf, type ResolutionStep } from './books-check-resolution.js';
import { registrationKey } from '../vendors/keys.js';
import type { IsoDate } from '../dates.js';
import type {
  BillAllocationRecord,
  BillPaymentRecord,
  BillRecord,
  BooksCheckFindingRecord,
  BooksCheckFixAllRecord,
  BooksCheckRepository,
  BooksCheckUndoStep,
  BooksCheckRunRecord,
  ConversionRecord,
  CreateExpenseInput,
  CustomerRecord,
  ExpenseReceiptRecord,
  ExpenseRecord,
  IssuedDocumentRecord,
  ReceivableRecord,
  VendorNameRecord,
  VendorRecord,
} from './ports.js';

/** The ledger maps the books check reads, lent by MemoryLedgerStore. */
export interface MemoryBooksCheckSources {
  expenses: () => Iterable<ExpenseRecord>;
  receipts: () => Iterable<ExpenseReceiptRecord>;
  conversions: () => Iterable<ConversionRecord>;
  vendors: () => Iterable<VendorRecord>;
  vendorNames: () => Iterable<VendorNameRecord>;
  /** MUT-1422: the bills, their payments and the payments' allocations. */
  bills: () => Iterable<BillRecord>;
  billPayments: () => Iterable<BillPaymentRecord>;
  billAllocations: () => Iterable<BillAllocationRecord>;
  /** MUT-1662 (R14): the owed items and the issued documents that can stand for them. */
  receivables: () => Iterable<ReceivableRecord>;
  issuedDocuments: () => Iterable<IssuedDocumentRecord>;
  customers: () => Iterable<CustomerRecord>;
  /** MUT-2819: the resolution writes. */
  assertOpenMonths: (organizationId: string, dates: ReadonlyArray<string | null | undefined>) => void;
  createExpense: (input: CreateExpenseInput, at: Date) => Promise<ExpenseRecord>;
}

const byRuleThenKey = (a: BooksCheckFindingRecord, b: BooksCheckFindingRecord) => a.rule.localeCompare(b.rule) || a.subjectKey.localeCompare(b.subjectKey);

/** MUT-1060 (ADR-432): the books check in memory, one definition with the Postgres one (store-contract-books-check.ts). */
export class MemoryBooksCheck implements BooksCheckRepository {
  readonly #runs = new Map<string, BooksCheckRunRecord>();
  readonly #findings = new Map<string, BooksCheckFindingRecord>();
  readonly #inverse = new Map<string, BooksCheckUndoStep[]>();
  readonly #fixAlls = new Map<string, BooksCheckFixAllRecord>();
  readonly #dismissals = new Map<string, { organizationId: string; subjectKey: string; dataFingerprint: string; dismissedByUserId: string | null; dismissedAt: Date }>();

  constructor(private readonly sources: MemoryBooksCheckSources) {}

  snapshot: BooksCheckRepository['snapshot'] = async (organizationId, bounds) => {
    // MUT-2236: an agent's expense waiting To review, and its receipts, are not in the books yet.
    const waiting = this.#waitingIds(organizationId);
    const expenses = [...this.sources.expenses()].filter((e) => e.organizationId === organizationId && e.deletedAt === null && e.approval !== 'TO_REVIEW' && e.occurredOn >= bounds.expensesFrom).map((e) => ({ ...e }));
    const inWindow = new Set(expenses.map((e) => e.id));
    const receipts = [...this.sources.receipts()]
      .filter((r) => r.organizationId === organizationId && r.deletedAt === null && r.status === 'READY' && !(r.expenseId !== null && waiting.has(r.expenseId)))
      .filter((r) => r.filingStatus === 'TO_REVIEW' || r.createdAt >= bounds.receiptsCreatedSince || (r.expenseId !== null && inWindow.has(r.expenseId)))
      .map((r) => ({ ...r }));
    const conversions = [...this.sources.conversions()].filter((c) => c.organizationId === organizationId && c.deletedAt === null && c.occurredOn >= bounds.conversionsFrom).map((c) => ({ ...c }));
    const names = [...this.sources.vendorNames()].filter((n) => n.organizationId === organizationId);
    const vendors = [...this.sources.vendors()]
      .filter((v) => v.organizationId === organizationId)
      .map((v) => ({ id: v.id, registrationKey: registrationKey(v.registrationNo), lastCategoryId: v.lastCategoryId, nameKeys: names.filter((n) => n.vendorId === v.id).map((n) => n.nameKey).sort() }));
    const payments = new Map([...this.sources.billPayments()].filter((p) => p.organizationId === organizationId && p.status === 'POSTED').map((p) => [p.id, p]));
    const paidOn = new Map<string, string>();
    for (const a of this.sources.billAllocations()) {
      const p = payments.get(a.billPaymentId);
      if (p && (paidOn.get(a.billId) ?? '') < p.paidOn) paidOn.set(a.billId, p.paidOn);
    }
    const bills = [...this.sources.bills()]
      .filter((b) => b.organizationId === organizationId && b.deletedAt === null && (b.status === 'OPEN' || (paidOn.get(b.id) ?? '') >= bounds.expensesFrom))
      .map((b) => ({ id: b.id, vendor: b.vendor, currency: b.currency, grossMinor: b.grossMinor, dueDate: b.dueDate, status: b.status, lastPaidOn: (paidOn.get(b.id) as IsoDate | undefined) ?? null }));
    // MUT-1662 (R14): written off in the window, with the number of the tax invoice issued for it.
    const documents = [...this.sources.issuedDocuments()].filter((d) => d.organizationId === organizationId && d.receivableId && d.docType !== 'CREDIT_NOTE' && d.docType !== 'PAYMENT_REQUEST').sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime() || (a.id < b.id ? -1 : 1));
    const writtenOff = !bounds.withWrittenOff
      ? []
      : [...this.sources.receivables()]
          .filter((r) => r.organizationId === organizationId && r.deletedAt === null && (r.writtenOffMinor ?? 0n) > 0n && r.writtenOffOn && r.writtenOffOn >= bounds.expensesFrom)
          .sort((a, b) => (a.id < b.id ? -1 : 1))
          .flatMap((r) => {
            const doc = documents.find((d) => d.receivableId === r.id);
            return doc ? [{ id: r.id, version: r.version, currency: r.currency, writtenOffMinor: r.writtenOffMinor ?? 0n, writtenOffOn: r.writtenOffOn as IsoDate, taxInvoiceNumber: doc.number, customerName: [...this.sources.customers()].find((c) => c.id === r.customerId)?.name ?? null }] : [];
          });
    return { receipts, expenses, conversions, vendors, bills, writtenOff };
  };

  siblingRows: BooksCheckRepository['siblingRows'] = async (organizationIds, filter) => {
    if (organizationIds.length === 0) return [];
    const hashes = new Set(filter.hashes);
    const amounts = new Set(filter.amounts);
    const named = new Set(filter.expenseIds);
    const out: Awaited<ReturnType<BooksCheckRepository['siblingRows']>> = [];
    for (const organizationId of organizationIds) {
      const waiting = this.#waitingIds(organizationId);
      const expenses = amounts.size === 0 && named.size === 0 ? [] : [...this.sources.expenses()].filter((e) => e.organizationId === organizationId && e.deletedAt === null && e.approval !== 'TO_REVIEW' && e.occurredOn >= filter.bounds.expensesFrom && (amounts.has(e.amountMinor) || named.has(e.id))).map((e) => ({ ...e }));
      const inWindow = new Set([...this.sources.expenses()].filter((e) => e.organizationId === organizationId && e.deletedAt === null && e.occurredOn >= filter.bounds.expensesFrom).map((e) => e.id));
      const ids = new Set(expenses.map((e) => e.id));
      const live = [...this.sources.receipts()].filter((r) => r.organizationId === organizationId && r.deletedAt === null && r.status === 'READY' && !(r.expenseId !== null && waiting.has(r.expenseId)));
      const receipts = hashes.size === 0 ? [] : live
        .filter((r) => r.contentSha256 && hashes.has(r.contentSha256))
        .filter((r) => r.filingStatus === 'TO_REVIEW' || r.createdAt >= filter.bounds.receiptsCreatedSince || (r.expenseId !== null && inWindow.has(r.expenseId)))
        .map((r) => ({ ...r }));
      const receiptsOnExpenses = live.filter((r) => r.expenseId !== null && ids.has(r.expenseId)).map((r) => ({ id: r.id, expenseId: r.expenseId! }));
      out.push({ organizationId, receipts, expenses, receiptsOnExpenses });
    }
    return out;
  };

  dismissals: BooksCheckRepository['dismissals'] = async (organizationId) =>
    [...this.#dismissals.values()].filter((d) => d.organizationId === organizationId).map(({ subjectKey, dataFingerprint }) => ({ subjectKey, dataFingerprint }));

  startRun: BooksCheckRepository['startRun'] = async (input, staleBefore) => {
    const own = [...this.#runs.values()].filter((r) => r.organizationId === input.organizationId);
    if (input.uploadBatchId) {
      const batch = own.find((r) => r.uploadBatchId === input.uploadBatchId);
      if (batch) return { run: { ...batch }, created: false };
    }
    for (const r of own) {
      if (r.status !== 'RUNNING') continue;
      // MUT-1061: a batch's run never waits for another: its receipts must be checked once they are read.
      if (r.startedAt >= staleBefore) {
        if (!input.uploadBatchId) return { run: { ...r }, created: false };
        continue;
      }
      r.status = 'FAILED';
      r.finishedAt = input.startedAt;
    }
    const run: BooksCheckRunRecord = { id: randomUUID(), organizationId: input.organizationId, trigger: input.trigger, uploadBatchId: input.uploadBatchId, status: 'RUNNING', engineVersion: input.engineVersion, counts: null, startedAt: input.startedAt, finishedAt: null, requestedByUserId: input.requestedByUserId };
    this.#runs.set(run.id, run);
    return { run: { ...run }, created: true };
  };

  finishRun: BooksCheckRepository['finishRun'] = async (runId: string, findings: readonly Finding[], counts: RunCounts, finishedAt: Date) => {
    const run = this.#runs.get(runId);
    if (!run || run.status !== 'RUNNING') return null;
    for (const f of this.#findings.values()) if (f.organizationId === run.organizationId && f.runId !== runId && f.status === 'OPEN') f.status = 'STALE';
    for (const f of findings) {
      const id = randomUUID();
      this.#findings.set(id, { id, runId, organizationId: run.organizationId, ...structuredClone(f), status: 'OPEN', appliedAt: null, appliedByUserId: null, fixAllId: null });
    }
    run.status = 'DONE';
    run.counts = structuredClone(counts);
    run.finishedAt = finishedAt;
    return { ...run };
  };

  failRun: BooksCheckRepository['failRun'] = async (runId, finishedAt) => {
    const run = this.#runs.get(runId);
    if (run?.status === 'RUNNING') {
      run.status = 'FAILED';
      run.finishedAt = finishedAt;
    }
  };

  #newestDone(organizationId: string): BooksCheckRunRecord | null {
    return this.#newestFirst((r) => r.organizationId === organizationId && r.status === 'DONE')[0] ?? null;
  }

  /**
   * Runs newest first. Two runs can share a start instant (a frozen test clock, a re-run in the same millisecond), and the
   * random id is no order: the later insertion is the newer run (MUT-1824: R12 read the earlier run's report about one time in three).
   */
  #newestFirst(keep: (run: BooksCheckRunRecord) => boolean): BooksCheckRunRecord[] {
    return [...this.#runs.values()]
      .map((run, inserted) => ({ run, inserted }))
      .filter(({ run }) => keep(run))
      .sort((a, b) => b.run.startedAt.getTime() - a.run.startedAt.getTime() || b.inserted - a.inserted)
      .map(({ run }) => run);
  }

  latest: BooksCheckRepository['latest'] = async (organizationId) => {
    const run = this.#newestDone(organizationId);
    if (!run) return null;
    const findings = [...this.#findings.values()].filter((f) => f.runId === run.id && f.status === 'OPEN').sort(byRuleThenKey).map((f) => structuredClone(f));
    return { run: { ...run }, findings };
  };

  newestRun: BooksCheckRepository['newestRun'] = async (organizationId) => {
    const run = this.#newestFirst((r) => r.organizationId === organizationId)[0];
    return run ? { ...run } : null;
  };

  openFindingsForReceipts: BooksCheckRepository['openFindingsForReceipts'] = async (organizationId, receiptIds) => {
    const run = this.#newestDone(organizationId);
    if (!run || receiptIds.length === 0) return [];
    const wanted = new Set(receiptIds);
    return [...this.#findings.values()]
      .filter((f) => f.runId === run.id && f.status === 'OPEN' && f.refs.receiptIds.some((id) => wanted.has(id)))
      .sort(byRuleThenKey)
      .map((f) => structuredClone(f));
  };

  getRun: BooksCheckRepository['getRun'] = async (runId) => {
    const run = this.#runs.get(runId);
    return run ? { ...run } : null;
  };

  findingsOfRun: BooksCheckRepository['findingsOfRun'] = async (organizationId, runId) =>
    [...this.#findings.values()].filter((f) => f.organizationId === organizationId && f.runId === runId).sort(byRuleThenKey).map((f) => structuredClone(f));

  runForBatch: BooksCheckRepository['runForBatch'] = async (organizationId, uploadBatchId) => {
    const run = [...this.#runs.values()].find((r) => r.organizationId === organizationId && r.uploadBatchId === uploadBatchId);
    return run ? { ...run } : null;
  };

  #batch(organizationId: string, uploadBatchId: string): ExpenseReceiptRecord[] {
    return [...this.sources.receipts()].filter((r) => r.organizationId === organizationId && r.uploadBatchId === uploadBatchId && r.deletedAt === null && r.status === 'READY');
  }

  batchReceipts: BooksCheckRepository['batchReceipts'] = async (organizationId, uploadBatchId) => {
    const rows = this.#batch(organizationId, uploadBatchId);
    return {
      receiptIds: rows.map((r) => r.id).sort(),
      pending: rows.filter((r) => r.readStatus === 'PENDING' || r.aiReadStatus === 'PENDING').length,
      failed: rows.filter((r) => r.readStatus === 'FAILED').length,
    };
  };

  settledBatchesWithoutRun: BooksCheckRepository['settledBatchesWithoutRun'] = async (since, minSize, limit) => {
    const groups = new Map<string, ExpenseReceiptRecord[]>();
    for (const r of this.sources.receipts()) {
      if (!r.uploadBatchId || r.deletedAt !== null || r.status !== 'READY') continue;
      const key = `${r.organizationId}\n${r.uploadBatchId}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const ran = new Set([...this.#runs.values()].filter((r) => r.uploadBatchId).map((r) => `${r.organizationId}\n${r.uploadBatchId}`));
    return [...groups.entries()]
      .filter(([key, rows]) => !ran.has(key) && rows.length >= minSize && rows.every((r) => r.readStatus !== 'PENDING' && r.aiReadStatus !== 'PENDING') && rows.some((r) => r.createdAt >= since))
      .map(([key, rows]) => ({ key, newest: Math.max(...rows.map((r) => r.createdAt.getTime())) }))
      .sort((a, b) => a.newest - b.newest || a.key.localeCompare(b.key))
      .slice(0, limit)
      .map(({ key }) => {
        const [organizationId, uploadBatchId] = key.split('\n') as [string, string];
        return { organizationId, uploadBatchId };
      });
  };

  // ---- MUT-1094 ----

  #receipt(organizationId: string, id: string): ExpenseReceiptRecord | undefined {
    return [...this.sources.receipts()].find((r) => r.id === id && r.organizationId === organizationId);
  }

  /** MUT-2236: the ids of the profile's live expenses an agent added that wait To review. */
  #waitingIds(organizationId: string): Set<string> {
    return new Set([...this.sources.expenses()].filter((e) => e.organizationId === organizationId && e.deletedAt === null && e.approval === 'TO_REVIEW').map((e) => e.id));
  }

  #expense(organizationId: string, id: string): ExpenseRecord | undefined {
    return [...this.sources.expenses()].find((e) => e.id === id && e.organizationId === organizationId);
  }

  getFinding: BooksCheckRepository['getFinding'] = async (organizationId, id) => {
    const f = this.#findings.get(id);
    return f && f.organizationId === organizationId ? structuredClone(f) : null;
  };

  versionsOf: BooksCheckRepository['versionsOf'] = async (organizationId, receiptIds, expenseIds) => {
    const rs = new Set(receiptIds);
    const es = new Set(expenseIds);
    return [
      ...[...this.sources.receipts()].filter((r) => r.organizationId === organizationId && rs.has(r.id) && r.deletedAt === null),
      ...[...this.sources.expenses()].filter((e) => e.organizationId === organizationId && es.has(e.id) && e.deletedAt === null),
    ].map((r) => ({ id: r.id, version: r.version }));
  };

  markApplied: BooksCheckRepository['markApplied'] = async (id, change) => {
    const f = this.#findings.get(id);
    if (!f || f.status !== 'OPEN') return false;
    Object.assign(f, { status: 'APPLIED', appliedAt: change.at, appliedByUserId: change.userId, fixAllId: change.fixAllId ?? null });
    this.#inverse.set(id, structuredClone(change.inverse));
    return true;
  };

  setFindingStatus: BooksCheckRepository['setFindingStatus'] = async (id, from, to) => {
    const f = this.#findings.get(id);
    if (!f || f.status !== from) return false;
    f.status = to;
    return true;
  };

  dismiss: BooksCheckRepository['dismiss'] = async (organizationId, subjectKey, dataFingerprint, userId, at) => {
    this.putDismissal(organizationId, subjectKey, dataFingerprint, at, userId);
  };

  undismiss: BooksCheckRepository['undismiss'] = async (organizationId, subjectKey) => {
    this.#dismissals.delete(`${organizationId}\n${subjectKey}`);
  };

  dismissedFindings: BooksCheckRepository['dismissedFindings'] = async (organizationId) => {
    const held = new Map<string, string>();
    for (const d of this.#dismissals.values()) if (d.organizationId === organizationId) held.set(d.subjectKey, d.dataFingerprint);
    const started = (runId: string) => this.#runs.get(runId)?.startedAt.getTime() ?? 0;
    const newestFirst = [...this.#findings.values()]
      .filter((f) => f.organizationId === organizationId && f.status === 'DISMISSED' && held.get(f.subjectKey) === f.dataFingerprint)
      .sort((a, b) => started(b.runId) - started(a.runId));
    const seen = new Set<string>();
    return newestFirst
      .filter((f) => !seen.has(f.subjectKey) && seen.add(f.subjectKey))
      .sort(byRuleThenKey)
      .map((f) => structuredClone(f));
  };

  inverseOf: BooksCheckRepository['inverseOf'] = async (id) => structuredClone(this.#inverse.get(id) ?? null);

  createFixAll: BooksCheckRepository['createFixAll'] = async (input) => {
    const row: BooksCheckFixAllRecord = { id: randomUUID(), runId: input.runId, organizationId: input.organizationId, appliedByUserId: input.userId, appliedAt: input.at, undoneAt: null, findingIds: [...input.findingIds] };
    this.#fixAlls.set(row.id, row);
    for (const fid of input.findingIds) {
      const f = this.#findings.get(fid);
      if (f?.organizationId === input.organizationId) f.fixAllId = row.id;
    }
    return structuredClone(row);
  };

  getFixAll: BooksCheckRepository['getFixAll'] = async (organizationId, id) => {
    const row = this.#fixAlls.get(id);
    return row && row.organizationId === organizationId ? structuredClone(row) : null;
  };

  markFixAllUndone: BooksCheckRepository['markFixAllUndone'] = async (id, at) => {
    const row = this.#fixAlls.get(id);
    if (!row || row.undoneAt) return false;
    row.undoneAt = at;
    return true;
  };

  deleteReceipt: BooksCheckRepository['deleteReceipt'] = async (organizationId, receiptId, expectedVersion, at, purgeAfter) => {
    const r = this.#receipt(organizationId, receiptId);
    if (!r || r.deletedAt) return { kind: 'not_found' };
    if (r.version !== expectedVersion) return { kind: 'stale' };
    Object.assign(r, { deletedAt: at, purgeAfter, version: r.version + 1 });
    return { kind: 'done', version: r.version };
  };

  restoreReceipt: BooksCheckRepository['restoreReceipt'] = async (organizationId, receiptId, expectedVersion, at) => {
    const r = this.#receipt(organizationId, receiptId);
    if (!r || !r.deletedAt) return { kind: 'not_found' };
    if (!r.purgeAfter || r.purgeAfter <= at) return { kind: 'gone' };
    if (r.version !== expectedVersion) return { kind: 'stale' };
    Object.assign(r, { deletedAt: null, purgeAfter: null, version: r.version + 1 });
    return { kind: 'done', version: r.version };
  };

  unfileReceipt: BooksCheckRepository['unfileReceipt'] = async (organizationId, receiptId, expenseId, expectedVersion) => {
    const r = this.#receipt(organizationId, receiptId);
    if (!r || r.deletedAt || r.filingStatus !== 'FILED' || r.expenseId !== expenseId) return { kind: 'not_found' };
    if (r.version !== expectedVersion) return { kind: 'stale' };
    Object.assign(r, { expenseId: null, ...backToReview(r), version: r.version + 1 });
    return { kind: 'done', version: r.version };
  };

  deleteExpense: BooksCheckRepository['deleteExpense'] = async (organizationId, expenseId, expectedVersion, at) => {
    const e = this.#expense(organizationId, expenseId);
    if (!e || e.deletedAt) return { kind: 'not_found' };
    if (e.billPaymentId) return { kind: 'posted' };
    if (e.version !== expectedVersion) return { kind: 'stale' };
    Object.assign(e, { deletedAt: at, version: e.version + 1, updatedAt: at });
    const receipts: Array<{ id: string; version: number }> = [];
    for (const r of this.sources.receipts()) {
      if (r.organizationId !== organizationId || r.expenseId !== expenseId || r.deletedAt || r.status !== 'READY') continue;
      Object.assign(r, { expenseId: null, ...backToReview(r), version: r.version + 1 });
      receipts.push({ id: r.id, version: r.version });
    }
    return { kind: 'done', version: e.version, receipts };
  };

  restoreExpense: BooksCheckRepository['restoreExpense'] = async (organizationId, expenseId, expectedVersion, receipts, at) => {
    const e = this.#expense(organizationId, expenseId);
    if (!e || !e.deletedAt) return { kind: 'not_found' };
    if (e.version !== expectedVersion) return { kind: 'stale' };
    Object.assign(e, { deletedAt: null, version: e.version + 1, updatedAt: at });
    for (const { id, version } of receipts) {
      const r = this.#receipt(organizationId, id);
      if (r && !r.deletedAt && r.filingStatus === 'TO_REVIEW' && r.version === version) Object.assign(r, { expenseId, filingStatus: 'FILED', version: r.version + 1 });
    }
    return { kind: 'done', version: e.version };
  };

  commit: BooksCheckRepository['commit'] = async (input) => {
    const { organizationId, at } = input;
    const dates = input.expenses.map((c) => this.#expense(organizationId, c.id)?.occurredOn);
    this.sources.assertOpenMonths(organizationId, [...dates, ...input.expenses.map((c) => c.patch?.occurredOn), input.create?.occurredOn]);
    // Every refusal is decided before anything is written (the memory store's stand-in for the one transaction).
    for (const c of input.expenses) {
      const e = this.#expense(organizationId, c.id);
      if (!e || (e.deletedAt !== null) !== Boolean(c.restore) || e.version !== c.version) return { kind: 'stale' };
      if (e.billPaymentId && (c.patch || c.remove)) return { kind: 'posted' };
      if (c.remove) {
        const listed = new Set(input.receipts.map((r) => r.id));
        if ([...this.sources.receipts()].some((r) => r.organizationId === organizationId && r.expenseId === c.id && r.status === 'READY' && r.deletedAt === null && !listed.has(r.id))) return { kind: 'stale' };
      }
    }
    for (const c of input.receipts) {
      const r = this.#receipt(organizationId, c.id);
      if (!r) return { kind: 'stale' };
      if (c.restore && (!r.purgeAfter || r.purgeAfter <= at)) return { kind: 'gone' };
      if (Boolean(r.deletedAt) !== Boolean(c.restore) || r.version !== c.version || r.status !== 'READY') return { kind: 'stale' };
      if (c.expenseId && c.expenseId !== 'new' && c.expenseId !== r.expenseId) {
        const target = this.#expense(organizationId, c.expenseId);
        const change = input.expenses.find((x) => x.id === c.expenseId);
        if (!target || change?.remove || (target.deletedAt !== null && !change?.restore)) return { kind: 'stale' };
      }
    }
    const after = new Map<string, Set<string>>();
    for (const r of this.sources.receipts()) {
      if (r.organizationId !== organizationId || !r.expenseId || r.status !== 'READY' || r.deletedAt) continue;
      after.set(r.expenseId, (after.get(r.expenseId) ?? new Set()).add(r.id));
    }
    const receiving = new Set<string>();
    for (const c of input.receipts) {
      if (c.expenseId === undefined || c.expenseId === null || c.expenseId === this.#receipt(organizationId, c.id)!.expenseId) continue;
      after.set(c.expenseId, (after.get(c.expenseId) ?? new Set()).add(c.id));
      receiving.add(c.expenseId);
    }
    for (const id of receiving) if ((after.get(id)?.size ?? 0) > input.maxReceipts) return { kind: 'too_many_receipts' };
    const finding = this.#findings.get(input.finding.id);
    if (!finding || finding.organizationId !== organizationId || finding.status !== input.finding.from) return { kind: 'not_open' };

    const created = input.create ? await this.sources.createExpense(input.create, at) : null;
    const undo: ResolutionStep = { op: 'resolution', expenses: [], receipts: [], ...(input.remember ? { forget: input.remember.subjectKey } : {}) };
    if (created) undo.expenses.push({ id: created.id, version: created.version, remove: true });
    for (const c of input.expenses) {
      const e = this.#expense(organizationId, c.id)!;
      if (!c.patch && !c.remove && !c.restore) {
        undo.expenses.push({ id: c.id, version: e.version });
        continue;
      }
      const before = c.patch ? beforeOf(e, c.patch) : undefined;
      const patch = Object.fromEntries(Object.entries(c.patch ?? {}).filter(([, v]) => v !== undefined));
      Object.assign(e, patch, c.patch && clearsAllocationCheck(c.patch) ? allocationCheckColumns(null) : {}, c.remove ? { deletedAt: at } : {}, c.restore ? { deletedAt: null } : {}, { version: e.version + 1, updatedAt: at });
      undo.expenses.push({ id: c.id, version: e.version, ...(before ? { before } : {}), ...(c.remove ? { restore: true } : {}), ...(c.restore ? { remove: true } : {}) });
    }
    for (const c of input.receipts) {
      const r = this.#receipt(organizationId, c.id)!;
      const target = c.expenseId === 'new' ? created!.id : c.expenseId;
      const was = r.expenseId;
      const moves = target !== undefined && target !== was;
      if (!moves && !c.remove && !c.restore) {
        undo.receipts.push({ id: c.id, version: r.version });
        continue;
      }
      if (moves) Object.assign(r, target ? { expenseId: target, filingStatus: 'FILED' } : { expenseId: null, ...backToReview(r) });
      if (c.approved) Object.assign(r, { approved: c.approved, approvedAt: at, approvedByUserId: input.userId });
      if (c.remove) Object.assign(r, { deletedAt: at, purgeAfter: input.purgeAfter });
      if (c.restore) Object.assign(r, { deletedAt: null, purgeAfter: null });
      r.version += 1;
      undo.receipts.push({ id: c.id, version: r.version, ...(moves ? { expenseId: was } : {}), ...(c.remove ? { restore: true } : {}), ...(c.restore ? { remove: true } : {}) });
    }
    if (input.remember) this.putDismissal(organizationId, input.remember.subjectKey, input.remember.dataFingerprint, at, input.userId);
    if (input.forget) this.#dismissals.delete(`${organizationId}\n${input.forget}`);
    if (input.finding.from === 'OPEN') {
      Object.assign(finding, { status: 'APPLIED', appliedAt: at, appliedByUserId: input.userId, fixAllId: null });
      this.#inverse.set(finding.id, structuredClone([undo]));
    } else finding.status = 'UNDONE';
    return { kind: 'done', createdExpenseId: created?.id ?? null };
  };

  subjects: BooksCheckRepository['subjects'] = async (organizationId, receiptIds, expenseIds, options) => {
    const rs = new Set(receiptIds);
    const es = new Set(expenseIds);
    const ready = new Map<string, ExpenseReceiptRecord[]>();
    if (es.size > 0) for (const r of this.sources.receipts()) if (r.expenseId && es.has(r.expenseId) && r.status === 'READY' && r.deletedAt === null) ready.set(r.expenseId, [...(ready.get(r.expenseId) ?? []), r]);
    const picturesOf = (id: string) => (ready.get(id) ?? []).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)).map(({ id: picture, mimeType, status, scanStatus }) => ({ id: picture, mimeType, status, ...(scanStatus ? { scanStatus } : {}) }));
    const receipts = rs.size === 0 ? [] : [...this.sources.receipts()]
      .filter((r) => r.organizationId === organizationId && rs.has(r.id) && r.deletedAt === null)
      .map(({ id, filename, mimeType, status, scanStatus, filingStatus, expenseId, suggested, approved, documentKind }) => structuredClone({ id, filename, mimeType, status, documentKind: documentKind ?? null, ...(scanStatus ? { scanStatus } : {}), filingStatus, expenseId, suggested, approved }));
    const expenses = es.size === 0 ? [] : [...this.sources.expenses()]
      .filter((e) => e.organizationId === organizationId && es.has(e.id) && e.deletedAt === null)
      .map((e) => ({ id: e.id, vendor: e.vendor, amountMinor: e.amountMinor, currency: e.currency, occurredOn: e.occurredOn, occurredTime: e.occurredTime ?? null, categoryId: e.categoryId, billId: e.billId ?? null, billPaymentId: e.billPaymentId ?? null, readyReceipts: picturesOf(e.id).length, pictures: picturesOf(e.id), notes: e.notes, vatMinor: e.vatMinor, statementConfirmId: e.statementConfirmId ?? null, statementLinkConfirmId: e.statementLinkConfirmId ?? null }))
      .filter((e) => !options?.expensesWithReceipt || e.readyReceipts > 0);
    return { receipts, expenses };
  };

  receiptsDuePurge: BooksCheckRepository['receiptsDuePurge'] = async (now, limit) =>
    [...this.sources.receipts()]
      .filter((r) => r.deletedAt && r.purgeAfter && r.purgeAfter <= now)
      .sort((a, b) => a.purgeAfter!.getTime() - b.purgeAfter!.getTime())
      .slice(0, limit)
      .map((r) => ({ id: r.id, storageKey: r.storageKey }));

  markReceiptPurged: BooksCheckRepository['markReceiptPurged'] = async (id) => {
    for (const r of this.sources.receipts()) if (r.id === id) r.purgeAfter = null;
  };

  /** Test seam until MUT-1094's dismiss route: a dismissal as the route will write it. */
  putDismissal(organizationId: string, subjectKey: string, dataFingerprint: string, at: Date, userId: string | null = null): void {
    this.#dismissals.set(`${organizationId}\n${subjectKey}`, { organizationId, subjectKey, dataFingerprint, dismissedByUserId: userId, dismissedAt: at });
  }

  /** MUT-333 purge: a person's id leaves the rows (SET NULL in Postgres). */
  forgetPerson(userId: string): void {
    for (const r of this.#runs.values()) if (r.requestedByUserId === userId) r.requestedByUserId = null;
    for (const f of this.#findings.values()) if (f.appliedByUserId === userId) f.appliedByUserId = null;
    for (const d of this.#dismissals.values()) if (d.dismissedByUserId === userId) d.dismissedByUserId = null;
  }

  /** A deleted profile's rows go with it (ON DELETE CASCADE in Postgres). */
  forgetOrganization(organizationId: string): void {
    for (const [k, r] of this.#runs) if (r.organizationId === organizationId) this.#runs.delete(k);
    for (const [k, f] of this.#findings) if (f.organizationId === organizationId) this.#findings.delete(k);
    for (const [k, d] of this.#dismissals) if (d.organizationId === organizationId) this.#dismissals.delete(k);
  }
}
