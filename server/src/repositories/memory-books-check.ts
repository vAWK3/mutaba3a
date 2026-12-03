import { randomUUID } from 'node:crypto';
import type { Finding, RunCounts } from '../books-check/types.js';
import { registrationKey } from '../vendors/keys.js';
import type {
  BooksCheckFindingRecord,
  BooksCheckRepository,
  BooksCheckRunRecord,
  ConversionRecord,
  ExpenseReceiptRecord,
  ExpenseRecord,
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
}

const byRuleThenKey = (a: BooksCheckFindingRecord, b: BooksCheckFindingRecord) => a.rule.localeCompare(b.rule) || a.subjectKey.localeCompare(b.subjectKey);

/** MUT-1060 (ADR-432): the books check in memory, one definition with the Postgres one (store-contract-books-check.ts). */
export class MemoryBooksCheck implements BooksCheckRepository {
  readonly #runs = new Map<string, BooksCheckRunRecord>();
  readonly #findings = new Map<string, BooksCheckFindingRecord>();
  readonly #dismissals = new Map<string, { organizationId: string; subjectKey: string; dataFingerprint: string; dismissedByUserId: string | null; dismissedAt: Date }>();

  constructor(private readonly sources: MemoryBooksCheckSources) {}

  snapshot: BooksCheckRepository['snapshot'] = async (organizationId, bounds) => {
    const expenses = [...this.sources.expenses()].filter((e) => e.organizationId === organizationId && e.deletedAt === null && e.occurredOn >= bounds.expensesFrom).map((e) => ({ ...e }));
    const inWindow = new Set(expenses.map((e) => e.id));
    const receipts = [...this.sources.receipts()]
      .filter((r) => r.organizationId === organizationId && r.deletedAt === null && r.status === 'READY')
      .filter((r) => r.filingStatus === 'TO_REVIEW' || r.createdAt >= bounds.receiptsCreatedSince || (r.expenseId !== null && inWindow.has(r.expenseId)))
      .map((r) => ({ ...r }));
    const conversions = [...this.sources.conversions()].filter((c) => c.organizationId === organizationId && c.deletedAt === null && c.occurredOn >= bounds.conversionsFrom).map((c) => ({ ...c }));
    const names = [...this.sources.vendorNames()].filter((n) => n.organizationId === organizationId);
    const vendors = [...this.sources.vendors()]
      .filter((v) => v.organizationId === organizationId)
      .map((v) => ({ id: v.id, registrationKey: registrationKey(v.registrationNo), lastCategoryId: v.lastCategoryId, nameKeys: names.filter((n) => n.vendorId === v.id).map((n) => n.nameKey).sort() }));
    return { receipts, expenses, conversions, vendors };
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
    return [...this.#runs.values()].filter((r) => r.organizationId === organizationId && r.status === 'DONE').sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || b.id.localeCompare(a.id))[0] ?? null;
  }

  latest: BooksCheckRepository['latest'] = async (organizationId) => {
    const run = this.#newestDone(organizationId);
    if (!run) return null;
    const findings = [...this.#findings.values()].filter((f) => f.runId === run.id && f.status === 'OPEN').sort(byRuleThenKey).map((f) => structuredClone(f));
    return { run: { ...run }, findings };
  };

  newestRun: BooksCheckRepository['newestRun'] = async (organizationId) => {
    const run = [...this.#runs.values()].filter((r) => r.organizationId === organizationId).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || b.id.localeCompare(a.id))[0];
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
