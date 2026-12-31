import type { ReadDispatcher } from '../receipts/reading/dispatcher.js';
import type { LedgerStore } from '../repositories/ports.js';
import { beginRun, executeRun, type BooksCheckRunDeps } from './run.js';

/**
 * MUT-1061 (plan D11): the books check runs by itself once every receipt of an upload batch has been read (done, failed
 * or skipped, the AI phase included). One run per batch (the unique index), never while a receipt in it is still
 * reading, and only for a batch of three or more (a smaller one is checked on demand).
 */
export const BATCH_MIN_RECEIPTS = 3;
/** The job a batch's run is checked in (Cloud Tasks on the receipt-read queue, OIDC like the read job). */
export const BOOKS_CHECK_JOB_PATH = '/jobs/v1/books-check/run';
/** The sweep looks at batches whose newest receipt is this recent. */
export const BATCH_SWEEP_WINDOW_MS = 2 * 24 * 60 * 60_000;
export const BATCH_SWEEP_LIMIT = 50;

export interface BooksCheckBatchDeps extends BooksCheckRunDeps {
  /** The store beneath the guard: the reader, the job and the sweep act for no principal. */
  store: Pick<LedgerStore, 'booksCheck' | 'organizations' | 'expenseReceipts' | 'expenses' | 'fxDaily' | 'expenseCategories'>;
  /** Asks for the job (`<runId>-0` in Cloud Tasks); an inline dispatcher locally. */
  dispatcher: ReadDispatcher;
}

export type BatchStart = 'started' | 'reading' | 'small' | 'ran' | 'none';

/**
 * Start the batch's run when its reads have all ended: insert the run (once: a second caller finds it) and ask for the
 * job. When the ask fails the run is checked here and now, so a batch is never left with a run nobody checks.
 */
export async function maybeStartBatchRun(deps: BooksCheckBatchDeps, organizationId: string, batchId: string): Promise<BatchStart> {
  const batch = await deps.store.booksCheck.batchReceipts(organizationId, batchId);
  if (batch.receiptIds.length < BATCH_MIN_RECEIPTS) return 'small';
  if (batch.pending > 0) return 'reading';
  const organization = await deps.store.organizations.getById(organizationId);
  if (!organization) return 'none';
  const { run, created } = await beginRun(deps, organization, { trigger: 'BATCH', batchId });
  if (!created) return 'ran';
  deps.logger.info({ code: 'books_check_batch', runId: run.id, organizationId, receipts: batch.receiptIds.length, failed: batch.failed }, 'books check asked for a batch');
  try {
    await deps.dispatcher.enqueue(run.id, 0);
  } catch {
    deps.logger.warn({ code: 'books_check_enqueue_failed', runId: run.id }, 'books check job not queued; checking now');
    await executeRun(deps, organization, run).catch(() => undefined);
  }
  return 'started';
}

/** After a receipt's read ended: its batch may be complete now. Never throws: the read's outcome is already saved. */
export async function afterReceiptSettled(deps: BooksCheckBatchDeps, receiptId: string): Promise<void> {
  try {
    const receipt = await deps.store.expenseReceipts.getForJob(receiptId);
    if (!receipt || receipt.deletedAt) return;
    const batch = receipt.uploadBatchId ? await maybeStartBatchRun(deps, receipt.organizationId, receipt.uploadBatchId) : 'none';
    // MUT-1804 (entry point 1, BOOKS_RECONCILE_ENABLED on): a receipt filed to To review alone (no batch run of its own)
    // checks the profile once its read ends, so its item shows what the reconciliation found.
    if (deps.reconcile?.on && receipt.filingStatus === 'TO_REVIEW' && (batch === 'small' || batch === 'none')) await startFilingRun(deps, receipt.organizationId);
  } catch (err) {
    deps.logger.warn({ code: 'books_check_batch_failed', receiptId, err: err instanceof Error ? err.name : 'error' }, 'books check for a batch not started');
  }
}

/**
 * MUT-1804 (entry point 1): one ON_FILING run of the whole profile through the same job (same engine, keys and dismissals
 * as the manual run, AC10–AC11). A run already going is the one that answers (no second run, no second copy).
 */
export async function startFilingRun(deps: BooksCheckBatchDeps, organizationId: string): Promise<boolean> {
  const organization = await deps.store.organizations.getById(organizationId);
  if (!organization) return false;
  const { run, created } = await beginRun(deps, organization, { trigger: 'ON_FILING' });
  if (!created) return false;
  try {
    await deps.dispatcher.enqueue(run.id, 0);
  } catch {
    deps.logger.warn({ code: 'books_check_enqueue_failed', runId: run.id }, 'books check job not queued; checking now');
    await executeRun(deps, organization, run).catch(() => undefined);
  }
  return true;
}

/** The job: check a batch's RUNNING run. A redelivered task finds it DONE and does nothing (`none`). */
export async function runBatchJob(deps: BooksCheckBatchDeps, runId: string): Promise<'done' | 'none'> {
  const run = await deps.store.booksCheck.getRun(runId);
  if (!run || run.status !== 'RUNNING') return 'none';
  const organization = await deps.store.organizations.getById(run.organizationId);
  if (!organization) return 'none';
  await executeRun(deps, organization, run);
  return 'done';
}

/** The read sweep's last step: close batches a missed trigger left without a run (an AI read given up on, a crash). */
export async function sweepBatches(deps: BooksCheckBatchDeps): Promise<number> {
  const since = new Date(deps.now().getTime() - BATCH_SWEEP_WINDOW_MS);
  let started = 0;
  for (const { organizationId, uploadBatchId } of await deps.store.booksCheck.settledBatchesWithoutRun(since, BATCH_MIN_RECEIPTS, BATCH_SWEEP_LIMIT)) {
    if ((await maybeStartBatchRun(deps, organizationId, uploadBatchId)) === 'started') started += 1;
  }
  if (started > 0) deps.logger.info({ code: 'books_check_batch_sweep', started }, 'books check batches closed by the sweep');
  return started;
}

export interface BatchSummary {
  /** `reading`: a receipt is still being read, or its run hasn't finished; `done`; `none`: too small to check by itself. */
  state: 'reading' | 'done' | 'none';
  total: number;
  /** Receipts a receipt ↔ expense or one-payment finding names (sure or suggested). */
  matched: number;
  /** The rest: copies, receipts nothing matched, read failures. */
  needYou: number;
}

/** What the views show after a batch: "N matched · M need you" (counts only, every plan). Null for an unknown batch. */
export async function batchSummary(store: Pick<LedgerStore, 'booksCheck'>, organizationId: string, batchId: string): Promise<BatchSummary | null> {
  const batch = await store.booksCheck.batchReceipts(organizationId, batchId);
  const total = batch.receiptIds.length;
  if (total === 0) return null;
  if (batch.pending > 0) return { state: 'reading', total, matched: 0, needYou: 0 };
  if (total < BATCH_MIN_RECEIPTS) return { state: 'none', total, matched: 0, needYou: 0 };
  const run = await store.booksCheck.runForBatch(organizationId, batchId);
  if (!run || run.status === 'RUNNING') return { state: 'reading', total, matched: 0, needYou: 0 };
  const inBatch = new Set(batch.receiptIds);
  const matched = new Set<string>();
  for (const f of run.status === 'DONE' ? await store.booksCheck.findingsOfRun(organizationId, run.id) : []) {
    if (f.rule !== 'R5' && f.rule !== 'R2') continue;
    for (const id of f.refs.receiptIds) if (inBatch.has(id)) matched.add(id);
  }
  return { state: 'done', total, matched: matched.size, needYou: total - matched.size };
}
