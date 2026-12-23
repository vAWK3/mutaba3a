import type { AttachmentStorage } from '../attachments/storage.js';
import type { Logger } from '../logger.js';
import { OcrReadError, scrubbed, type OcrClient, type OcrReadErrorCode } from '../receipts/ocr-client.js';
import type { ReadDispatcher } from '../receipts/reading/dispatcher.js';
import type { BankStatementReadRecord, LedgerStore, StatementWindowRecord } from '../repositories/ports.js';
import { readStatement } from './read.js';
import { statementThumbnailKey } from './retention.js';
import { statementAccountKind } from '../payment-accounts/rules.js';
import type { AiLimitEvents } from '../receipts/ai/limit-reached.js';
import { statementAiStep, type StatementAiEvents } from './ai-step.js';
import type { StatementAiModel } from './ai-model.js';

/**
 * MUT-791: the statement read job. A statement is read two pages at a time (the OCR service's window): each run claims
 * the read, reads its next window, saves it and asks for the next; the run that reads the last window reads the rows
 * of every window together and ends the read DONE. Logs carry ids, codes, counts and timings, never a word or an amount
 * from the statement (epic MUT-790: statement content never reaches logs, Sentry or PostHog); every failure leaves as
 * an `OcrReadError` with a fixed message.
 */

/** Longer than Cloud Tasks' 60 s dispatch deadline, so a window still being read is never claimed twice. */
export const STATEMENT_READ_LEASE_MS = 90_000;
/** A window is tried this many times, then the read is FAILED (`exhausted`). */
export const MAX_WINDOW_ATTEMPTS = 3;
/** Or once this long has passed since the window's first claim. */
export const WINDOW_GIVE_UP_MS = 30 * 60_000;
export { STATEMENT_RETENTION_MS } from './retention.js';
/** A statement reading more rows than this is refused (`too_many_rows`): far past three months of any account. */
export const MAX_STATEMENT_ROWS = 2_000;
/** Reads one sweep looks at, and expired reads it deletes; the next sweep (5 min) takes the rest. */
export const STATEMENT_SWEEP_BATCH = 50;
/** Task steps per window: a window's attempt n is asked for as step `pagesDone * STEPS_PER_WINDOW + n`. */
const STEPS_PER_WINDOW = 10;

export type StatementJobStatus = 'window' | 'done' | 'failed' | 'busy' | 'none' | 'retry';

export interface StatementSweepSummary {
  enqueued: number;
  failed: number;
  expired: number;
  enqueueErrors: number;
}

export interface StatementReader {
  /** After an upload: ask for the first window (best effort; the sweep asks again). */
  requested(record: BankStatementReadRecord): Promise<void>;
  readOne(readId: string): Promise<StatementJobStatus>;
  sweep(): Promise<StatementSweepSummary>;
}

export interface StatementReaderOptions {
  /** The unguarded store: the job acts for no principal. */
  store: LedgerStore;
  storage: AttachmentStorage;
  ocr: OcrClient;
  dispatcher: ReadDispatcher;
  logger: Logger;
  now: () => Date;
  /** MUT-1361 (ADR-536): the AI step, once the rows are read. Absent or off: rules only. */
  /** MUT-1391: an agent's review nobody confirmed was deleted at 7 days (`claude_review_expired`). */
  onAgentReviewExpired?: () => void;
  ai?: { model: StatementAiModel | null; flagOn: boolean; events?: StatementAiEvents; limitEvents?: AiLimitEvents };
}

/** Where a statement's file lives: under its profile's prefix, so deleting the profile empties it too. */
export function statementStorageKey(organizationId: string, readId: string): string {
  return `org/${organizationId}/statements/${readId}`;
}

function stepOf(record: Pick<BankStatementReadRecord, 'pagesDone' | 'attempts'>): number {
  return record.pagesDone * STEPS_PER_WINDOW + record.attempts;
}

export function createStatementReader(options: StatementReaderOptions): StatementReader {
  const { store, storage, ocr, dispatcher, logger, now } = options;
  const reads = store.bankStatementReads;

  async function enqueue(readId: string, step: number): Promise<boolean> {
    try {
      await dispatcher.enqueue(readId, step);
      return true;
    } catch {
      logger.warn({ readId, code: 'statement_enqueue_failed' }, 'statement read not queued; the sweep will');
      return false;
    }
  }

  async function requested(record: BankStatementReadRecord): Promise<void> {
    if (record.status !== 'PENDING') return;
    await enqueue(record.id, stepOf(record));
  }

  function exhausted(record: BankStatementReadRecord, at: Date, attemptsDone: number): boolean {
    if (attemptsDone >= MAX_WINDOW_ATTEMPTS) return true;
    return record.attempts > 0 && record.firstClaimedAt !== null && at.getTime() - record.firstClaimedAt.getTime() > WINDOW_GIVE_UP_MS;
  }

  async function fail(record: BankStatementReadRecord, code: string): Promise<StatementJobStatus> {
    const saved = await scrubbed('store_failed', () => reads.finish(record.id, record.version, { status: 'FAILED', failReason: code }, now()));
    return saved === 'saved' ? 'failed' : 'none';
  }

  /** One window of the file, from `firstPage`. */
  async function readWindow(record: BankStatementReadRecord, firstPage: number) {
    if (!record.storageKey) throw new OcrReadError('missing');
    const body = await scrubbed('unavailable', () => storage.read(record.storageKey!));
    if (!body) throw new OcrReadError('missing');
    const result = await ocr.read({ body, contentType: record.mimeType, hint: 'photo', firstPage });
    if (result.pages < 1) throw new OcrReadError('unreadable');
    const window: StatementWindowRecord = { firstPage, lines: result.lines, pdfText: result.pdfText ?? null };
    // An OCR service from before MUT-791 reads its first window only and names no total: that window is the file.
    const pagesTotal = result.pageTotal ?? firstPage - 1 + result.pages;
    return { window, pagesDone: firstPage - 1 + result.pages, pagesTotal, engine: result.engine };
  }

  function readOne(readId: string): Promise<StatementJobStatus> {
    return scrubbed('store_failed', () => readOneUnscrubbed(readId));
  }

  async function readOneUnscrubbed(readId: string): Promise<StatementJobStatus> {
    const started = Date.now();
    const at = now();
    const claim = await reads.claim(readId, at, STATEMENT_READ_LEASE_MS);
    if (claim.kind !== 'claimed') {
      logger.info({ readId, status: claim.kind }, 'statement read not claimed');
      return claim.kind;
    }
    const record = claim.record;
    type Extra = { code?: OcrReadErrorCode | 'exhausted' | 'too_many_rows' | 'stale'; pages?: number; rows?: number; unreadable?: number; undecided?: number; engine?: string };
    const done = (status: StatementJobStatus, extra: Extra = {}) => {
      logger.info({ readId, status, attempts: record.attempts, pagesDone: record.pagesDone, durationMs: Date.now() - started, ...extra }, 'statement read');
      return status;
    };
    if (exhausted(record, at, record.attempts - 1)) return done(await fail(record, 'exhausted'), { code: 'exhausted' });
    try {
      const firstPage = record.pagesDone + 1;
      const { window, pagesDone, pagesTotal, engine } = await readWindow(record, firstPage);
      if (pagesDone < pagesTotal) {
        const saved = await scrubbed('store_failed', () => reads.saveWindow(record.id, record.version, { window, pagesDone, pagesTotal }, now()));
        if (saved !== 'saved') return done('none', { code: 'stale' });
        await enqueue(record.id, pagesDone * STEPS_PER_WINDOW);
        return done('window', { pages: pagesDone, engine });
      }
      const reading = await scrubbed('extract_failed', () => readStatement([...record.windows, window]));
      if (reading.transactions.length + reading.unreadable.length + (reading.undecided?.length ?? 0) > MAX_STATEMENT_ROWS) return done(await fail(record, 'too_many_rows'), { code: 'too_many_rows' });
      // MUT-1472 (ADR-482): a live account of the reading's kind with its last 4 digits is the statement's account.
      const kind = statementAccountKind(reading.kind);
      // MUT-2180: the account the person pressed Add on counts only when the statement prints no digits, is of the same
      // kind and is still live. Printed digits that match none never belong to the pressed account.
      const pressed = kind && !reading.accountTail && record.paymentAccountId ? await scrubbed('store_failed', () => store.paymentAccounts.getById(record.organizationId, record.paymentAccountId!)) : null;
      const account = kind && reading.accountTail
        ? await scrubbed('store_failed', () => store.paymentAccounts.findByTail(record.organizationId, kind, reading.accountTail!))
        : pressed && pressed.archivedAt === null && pressed.kind === kind ? pressed : null;
      // MUT-1361: never fails the read; any failure is today's rules-only read.
      const aiSuggestions = options.ai ? await statementAiStep({ store, logger, ...options.ai }, record, reading, at) : null;
      const saved = await scrubbed('store_failed', () => reads.finish(record.id, record.version, { status: 'DONE', result: reading, pagesDone, pagesTotal, paymentAccountId: account?.id ?? null, aiSuggestions }, now()));
      return done(saved === 'saved' ? 'done' : 'none', { pages: pagesDone, rows: reading.transactions.length, unreadable: reading.unreadable.length, undecided: reading.undecided?.length ?? 0, engine });
    } catch (err) {
      const failure = err instanceof OcrReadError ? err : new OcrReadError('unavailable');
      if (failure.terminal) return done(await fail(record, failure.code), { code: failure.code });
      await scrubbed('store_failed', () => reads.release(record.id));
      return done('retry', { code: failure.code });
    }
  }

  function sweep(): Promise<StatementSweepSummary> {
    return scrubbed('store_failed', sweepUnscrubbed);
  }

  /** Asks again for reads whose lease lapsed, gives up on the exhausted, and deletes expired (never confirmed) reads with their files. */
  async function sweepUnscrubbed(): Promise<StatementSweepSummary> {
    const at = now();
    const summary: StatementSweepSummary = { enqueued: 0, failed: 0, expired: 0, enqueueErrors: 0 };
    for (const record of await reads.listPendingForSweep(at, STATEMENT_SWEEP_BATCH)) {
      if (exhausted(record, at, record.attempts)) {
        if ((await fail(record, 'exhausted')) === 'failed') summary.failed += 1;
      } else if (await enqueue(record.id, stepOf(record))) summary.enqueued += 1;
      else summary.enqueueErrors += 1;
    }
    for (const record of await reads.listExpired(at, STATEMENT_SWEEP_BATCH)) {
      // The file first: a row left behind is swept again; a file left behind would be kept by nothing.
      // ADR-510: only unconfirmed reads reach here (a confirmed read has no expiry); its thumbnail goes with its file.
      if (record.storageKey) {
        await storage.remove(record.storageKey);
        await storage.remove(statementThumbnailKey(record.storageKey));
      }
      const sender = record.source === 'agent' ? (record.uploadedByUserId ?? null) : undefined;
      if (await reads.remove(record.organizationId, record.id, sender)) {
        summary.expired += 1;
        if (record.source === 'agent' && record.status !== 'CONFIRMED') options.onAgentReviewExpired?.();
      }
    }
    logger.info({ ...summary }, 'statement read sweep');
    return summary;
  }

  return { requested, readOne, sweep };
}
