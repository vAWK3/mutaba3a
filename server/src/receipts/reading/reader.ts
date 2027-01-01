import { createHash } from 'node:crypto';
import type { AttachmentStorage } from '../../attachments/storage.js';
import type { Logger } from '../../logger.js';
import type { ExpenseReceiptRecord, FinishReadOutcome, LedgerStore, ReadIdentifiers, ReadSkipReason, ReceiptReadRequest, ReceiptSuggestion } from '../../repositories/ports.js';
import { learnedBuyerIds } from '../extract/buyer.js';
import { readReceipt } from '../extract/extract.js';
import { QR_PARSERS_WITH_IQR } from '../extract/qr.js';
import { grantedOnProfile } from '../../feature-grants.js';
import { fillAbsent, isCompleteSuggestion } from '../extract/merge.js';
import { applyFingerprint, layoutHashOfPdfText, UPLOAD_DOMAIN } from '../fingerprint.js';
import { OcrReadError, scrubbed, type OcrClient, type OcrReadErrorCode } from '../ocr-client.js';
import type { OcrLine } from '../extract/types.js';
import type { ReceiptAiReader } from '../ai/ai-reader.js';
import type { ReadDispatcher } from './dispatcher.js';

/** R10 #10: longer than Cloud Tasks' 60 s dispatch deadline, so a read still running is never claimed twice. */
export const READ_LEASE_MS = 90_000;
/** A receipt is tried this many times, then FAILED (`exhausted`); the person types the fields, as before. */
export const MAX_READ_ATTEMPTS = 3;
/**
 * R10 #6: or once this long has passed since its first claim, whatever the attempts. Never before a reader has
 * claimed it: a backlog that waits for a reader (a slow queue, a paused sweep) is tried before it is given up on.
 */
export const READ_GIVE_UP_MS = 30 * 60_000;
/** Receipts one sweep looks at; the next sweep (5 min) takes the rest. */
export const SWEEP_BATCH = 100;
/** How many times a read merges again after the person edited the receipt under it. */
const STALE_RETRIES = 3;
/** MUT-514 (D6): the organization's latest receipts its buyer memory is learned from (one page of the library). */
export const BUYER_MEMORY_RECEIPTS = 200;

/** What the read job answers for one receipt. `retry` is the only one Cloud Tasks should retry (a 503). */
export type ReadJobStatus = 'done' | 'skipped' | 'failed' | 'busy' | 'none' | 'retry';

/**
 * MUT-590: why a read ended SKIPPED, for the log: deleted or filed (onto an expense) before it could write, or its
 * suggestion already complete. Receipt 27e28e05 was filed 10 s into its read; the log said only `skipped`.
 */
export type ReadSkipCode = ReadSkipReason | 'complete' | 'uploader_gone';

interface Finished {
  status: ReadJobStatus;
  code?: ReadSkipCode;
  /** The receipt as the read left it (saved), for the AI phase's hand-over. */
  record?: ExpenseReceiptRecord;
}

export interface SweepSummary {
  enqueued: number;
  failed: number;
  enqueueErrors: number;
}

/** What `complete` needs from the reader: whether to read, and a best-effort ask. */
export interface ReceiptReadTrigger {
  decide(receipt: ExpenseReceiptRecord): Promise<ReceiptReadRequest | null>;
  requested(receipt: ExpenseReceiptRecord, now: Date): Promise<void>;
}

export interface ReceiptReader extends ReceiptReadTrigger {
  readOne(receiptId: string): Promise<ReadJobStatus>;
  /** MUT-1009: the job's `phase: 'ai'`; `none` where the AI fallback is off. */
  readAi(receiptId: string): Promise<ReadJobStatus>;
  /** MUT-1092: the job's `phase: 'hash'`: store the content hash of a receipt no OCR read is coming for. */
  readHash(receiptId: string): Promise<ReadJobStatus>;
  sweep(): Promise<SweepSummary>;
  backlog(userId?: string): Promise<number>;
}

export interface ReceiptReaderOptions {
  /** The unguarded store: the job and the feature check act for no principal. */
  store: LedgerStore;
  storage: AttachmentStorage;
  ocr: OcrClient;
  dispatcher: ReadDispatcher;
  logger: Logger;
  now: () => Date;
  /** MUT-2018 (IQR_READER): read an iQR on a receipt for everyone. Absent or false: only on profiles whose owner holds `iqr_reader`. */
  iqrReader?: boolean;
  /** MUT-1009: the AI fallback's phase (RECEIPT_AI). Absent or null: no AI read. */
  ai?: ReceiptAiReader | null;
  /**
   * MUT-1061 (BOOKS_CHECK): called once a receipt's read has ended (done, failed or skipped, the AI phase too, or no read
   * was needed), so its upload batch's books check can start. Must not throw.
   */
  settled?: ((receiptId: string) => Promise<void>) | null;
  /** MUT-1061: the sweep's last step (batches a missed trigger left open). Must not throw. */
  afterSweep?: (() => Promise<unknown>) | null;
  /**
   * MUT-1483 (CHEQUES): an emailed document whose OCR lines read as a cheque is filed as a cheque, not read as a receipt.
   * Called with the receipt, its OCR lines and bytes; true = it was a cheque (and its receipt row is gone). Absent while
   * CHEQUES is off. Never called for an upload (a person sends a cheque through the cheque photo).
   */
  chequeIntake?: ((receipt: ExpenseReceiptRecord, lines: readonly OcrLine[], bytes: Uint8Array) => Promise<boolean>) | null;
  /**
   * MUT-617: called once when the OCR read of a receipt finished with a suggestion (no AI read still to come), so the
   * uploader's phone can be told it is ready. Ids only. Fire and forget: a throw or a rejection is dropped.
   */
  onRead?: ((read: { receiptId: string; organizationId: string; uploaderUserId: string }) => Promise<unknown>) | null;
}

/**
 * MUT-514: the server reader's generation. 2: no confidently wrong VAT, totals, bill-to numbers or dates. 3 (MUT-540):
 * pages turned upright, PDF pages sized by area, card slips under their label. 4 (MUT-590): a PDF's text layer read by
 * position, visual-order Hebrew put in logical order. 5 (MUT-630/631): no buyer email or billed line as the vendor's
 * contact, no item line or garbled name as the vendor. 6
 * (MUT-591): on vendor-made invoices the issuer's legal name and number, the issue date among several, three-amount
 * summary lines and zero VAT. One constant for the stamp and for
 * `receipts:reread --reader-below`, so they can't drift.
 */
export const SERVER_READER_GENERATION = 6;

/**
 * MUT-514 (D6, D10): the organization's learned buyer numbers (MUT-630: and emails), from the reads of its latest
 * BUYER_MEMORY_RECEIPTS receipts, less `except` (a re-read never feeds on its own earlier read). The read job and
 * `receipts:reread --buyer-contacts` share it.
 */
export async function organizationBuyerIds(store: LedgerStore, organizationId: string, except?: string): Promise<string[]> {
  const page = await store.expenseReceipts.list(organizationId, {}, { limit: BUYER_MEMORY_RECEIPTS, cursor: null });
  return learnedBuyerIds(page.items.flatMap((r) => (r.id !== except && r.readIdentifiers ? [r.readIdentifiers] : [])));
}

/** The reader version a server read stamps when it added a field (MUT-441 plan, "Merge rule"). */
export function serverReaderVersion(engine: string): string {
  return `server-ocr-${engine}-${SERVER_READER_GENERATION}`;
}

/** The generation a server reader version names (`server-ocr-rapid-tess-1` → 1); null for any other reader. */
export function serverReaderGeneration(readerVersion: string): number | null {
  const match = /^server-ocr-.+-(\d+)$/.exec(readerVersion);
  return match ? Number(match[1]) : null;
}

/**
 * MUT-441: the server reads a receipt. Every log line here carries ids, codes, counts and timings, never a word the
 * receipt says (AC5); OCR and extraction failures arrive as `OcrReadError` with a fixed message (R10 #3).
 */
export function createReceiptReader(options: ReceiptReaderOptions): ReceiptReader {
  const { store, storage, ocr, dispatcher, logger, now } = options;
  const ai = options.ai ?? null;
  const chequeIntake = options.chequeIntake ?? null;
  const receipts = store.expenseReceipts;
  /** MUT-1061: a read that ended; `busy`, `none` and `retry` didn't. */
  async function settle(receiptId: string, status: ReadJobStatus): Promise<void> {
    if (options.settled && (status === 'done' || status === 'failed' || status === 'skipped')) await options.settled(receiptId);
  }

  /** F5: a receipt whose uploader is gone never reads. MUT-659: every other uploader's does (no per-person grant). */
  async function decide(receipt: ExpenseReceiptRecord): Promise<ReceiptReadRequest | null> {
    if (receipt.uploadedByUserId === null) return 'SKIPPED';
    return isCompleteSuggestion(receipt.suggested) ? 'SKIPPED' : 'PENDING';
  }

  /** Best effort (R10 #5): PENDING is already saved, so a failed ask only waits for the sweep. */
  async function enqueue(receiptId: string, attempt: number): Promise<boolean> {
    try {
      await dispatcher.enqueue(receiptId, attempt);
      return true;
    } catch {
      logger.warn({ receiptId, code: 'read_enqueue_failed' }, 'receipt read not queued; the sweep will');
      return false;
    }
  }

  async function requested(receipt: ExpenseReceiptRecord, at: Date): Promise<void> {
    // MUT-1009: nothing left for OCR to read (the phone's suggestion was complete) may still be the AI's: a phone OCR
    // total under the re-check threshold. The AI phase asks only for an opted-in uploader.
    if (receipt.readStatus === 'SKIPPED' && ai) {
      const hashing = await hashIfNeeded(receipt);
      // MUT-1061: no AI read asked for either: nothing more will be read of it (the hash job settles it when one runs).
      if (!(await ai.afterOcr(receipt)) && !hashing) await settle(receipt.id, 'skipped');
      return;
    }
    if (receipt.readStatus !== 'PENDING') {
      // MUT-1061: no read is coming for it (SKIPPED at upload); the hash job settles it when one was asked for.
      if (!(await hashIfNeeded(receipt))) await settle(receipt.id, 'skipped');
    }
    if (receipt.readStatus !== 'PENDING' || (receipt.readLeaseUntil && receipt.readLeaseUntil >= at)) return;
    await enqueue(receipt.id, receipt.readAttempts ?? 0);
  }

  /**
   * MUT-1092 (D12): a receipt with no OCR read coming (SERVER_OCR off, SKIPPED, a complete phone suggestion) still gets
   * its content hash, in a job of its own; a receipt that will be read gets it from that read's one download. Best
   * effort and idempotent (the task name dedupes; a hash is stored once), so a failed ask only leaves the backfill.
   */
  /** True when a hash job was asked for (it settles the receipt for its batch, MUT-1061). */
  async function hashIfNeeded(receipt: ExpenseReceiptRecord): Promise<boolean> {
    if (receipt.contentSha256 || receipt.deletedAt || receipt.status !== 'READY') return false;
    try {
      await dispatcher.enqueue(receipt.id, 0, 'hash');
      return true;
    } catch {
      logger.warn({ receiptId: receipt.id, code: 'hash_enqueue_failed' }, 'receipt hash not queued; the backfill will');
      return false;
    }
  }

  /** The hash of stored bytes: SHA-256, lowercase hex. Never logged. */
  function sha256Of(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
  }

  /** A receipt is at most 10 MB (RECEIPT_UPLOAD limits), so one buffer serves the hash and the OCR call (one download). */
  async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
    return new Uint8Array(await scrubbed('unavailable', () => new Response(stream).arrayBuffer()));
  }

  function exhausted(receipt: ExpenseReceiptRecord, at: Date, attemptsDone: number): boolean {
    if (attemptsDone >= MAX_READ_ATTEMPTS) return true;
    const firstClaim = receipt.readFirstClaimedAt;
    return (receipt.readAttempts ?? 0) > 0 && firstClaim !== null && firstClaim !== undefined && at.getTime() - firstClaim.getTime() > READ_GIVE_UP_MS;
  }

  /** MUT-254: a registration no. that names a saved vendor gives its name, unless the stored suggestion has one. */
  async function withVendor(receipt: ExpenseReceiptRecord, read: ReceiptSuggestion): Promise<ReceiptSuggestion> {
    const registration = receipt.suggested?.registrationNo?.value ?? read.registrationNo?.value;
    if (!registration || receipt.suggested?.vendorName) return read;
    const vendor = await scrubbed('store_failed', () => store.vendors.findByRegistration(receipt.organizationId, registration));
    return vendor ? { ...read, vendorName: { value: vendor.canonicalName, source: 'vendor', confidence: 1 } } : read;
  }

  /** Every write of a read's outcome: a store error here may echo the suggestion it was given, so only a code leaves. */
  function finishRead(receiptId: string, version: number, outcome: FinishReadOutcome) {
    return scrubbed('store_failed', () => receipts.finishRead(receiptId, version, outcome));
  }

  /** `code` is the skip reason the caller already knows (complete, uploader_gone); the store's own wins (deleted, filed). */
  async function finish(receiptId: string, version: number, outcome: FinishReadOutcome, code?: ReadSkipCode): Promise<Finished> {
    const result = await finishRead(receiptId, version, outcome);
    if (result.kind === 'saved') {
      const record = result.record;
      return outcome.status === 'DONE' ? { status: 'done', record } : outcome.status === 'FAILED' ? { status: 'failed', record } : { status: 'skipped', ...(code ? { code } : {}), record };
    }
    if (result.kind === 'skipped') return { status: 'skipped', code: result.reason };
    return { status: 'none' };
  }

  /**
   * Fill-absent onto what is stored now; a person's edit in between means merging again onto theirs. The vendor is
   * looked up on the profile the receipt is on now (MUT-503: it may have moved during the read).
   */
  async function save(claimed: ExpenseReceiptRecord, raw: ReceiptSuggestion, identifiers: ReadIdentifiers, layoutHash: string | null): Promise<Finished & { added: number }> {
    let current = claimed;
    for (let i = 0; i < STALE_RETRIES; i += 1) {
      // MUT-1078: what the profile approved last time for this sender and layout fills only what the reading left empty.
      const read = await scrubbed('store_failed', async () => applyFingerprint(store, current, await withVendor(current, raw), layoutHash));
      const { merged, added } = fillAbsent(current.suggested, read);
      const outcome: FinishReadOutcome =
        added.length > 0 ? { status: 'DONE', suggested: merged, identifiers } : isCompleteSuggestion(current.suggested) ? { status: 'SKIPPED' } : { status: 'DONE', identifiers };
      const result = await finishRead(current.id, current.version, outcome);
      if (result.kind === 'stale') {
        current = result.record;
        continue;
      }
      if (result.kind === 'saved') return outcome.status === 'DONE' ? { status: 'done', added: added.length, record: result.record } : { status: 'skipped', code: 'complete', added: 0, record: result.record };
      return result.kind === 'skipped' ? { status: 'skipped', code: result.reason, added: 0 } : { status: 'none', added: 0 };
    }
    await scrubbed('store_failed', () => receipts.releaseRead(claimed.id));
    return { status: 'retry', added: 0 };
  }

  /**
   * MUT-514 (D6, D10): the organization's own phone and ID numbers (MUT-630: and emails), from the bill-to blocks its
   * latest receipts' reads found, less any number one of them read as the vendor's (`organizationBuyerIds`). Learned from reads, not approvals; this receipt's own
   * earlier read is left out, so a re-read never feeds on itself.
   */
  async function buyerIds(receipt: ExpenseReceiptRecord): Promise<string[]> {
    return scrubbed('store_failed', () => organizationBuyerIds(store, receipt.organizationId, receipt.id));
  }

  /** What the log says of the file read: its engine, and its line count, or a text PDF's text length (MUT-590). Never a word. */
  interface FileStats {
    engine: string;
    lines: number;
    chars?: number;
  }

  async function iqrReadingOn(organizationId: string): Promise<boolean> {
    const organization = await store.organizations.getById(organizationId);
    // MUT-2621: also asked while the reader is on for everyone, for an owner it was turned off for.
    return organization !== null && grantedOnProfile(store, organization, options.iqrReader === true, 'iqr_reader');
  }

  async function readFile(receipt: ExpenseReceiptRecord): Promise<{ cheque: true; stats: FileStats } | { cheque?: false; read: ReceiptSuggestion; identifiers: ReadIdentifiers; stats: FileStats; text: string; layoutHash: string | null }> {
    const body = await scrubbed('unavailable', () => storage.read(receipt.storageKey));
    if (!body) throw new OcrReadError('missing');
    const bytes = await bytesOf(body);
    // MUT-1092 (D12): hashed before OCR, from the same download; stored once and best effort (a failed write only
    // leaves the backfill), so a hash problem never fails a read.
    if (!receipt.contentSha256) await receipts.setContentHash(receipt.id, sha256Of(bytes)).catch(() => false);
    const result = await ocr.read({ body: bytes, contentType: receipt.mimeType, hint: receipt.captureHint === 'SCANNED' ? 'scanned' : 'photo' });
    // MUT-1483: an emailed cheque is filed by its direction, not read as a receipt.
    if (chequeIntake && receipt.source === 'EMAIL' && (await scrubbed('store_failed', () => chequeIntake(receipt, result.lines, bytes)))) return { cheque: true, stats: { engine: result.engine, lines: result.lines.length } };
    const learned = await buyerIds(receipt);
    // MUT-2018 (dark for the MUT-2005 ship): the iQR parser only while IQR_READER is on or the profile's owner holds `iqr_reader`.
    const iqr = await scrubbed('store_failed', () => iqrReadingOn(receipt.organizationId));
    // MUT-1576: a transfer to the profile itself is money received.
    const own = await scrubbed('store_failed', () => store.organizations.getById(receipt.organizationId));
    const options = { readerVersion: serverReaderVersion(result.engine), receivedOn: receipt.receivedOn, buyerIds: learned, ownNames: own ? [own.name] : [], ...(iqr ? { qrParsers: QR_PARSERS_WITH_IQR } : {}) };
    const reading = await scrubbed('extract_failed', () => readReceipt({ lines: result.lines, pdfText: result.pdfText, qr: result.qr }, options));
    const stats: FileStats = { engine: result.engine, lines: result.lines.length, ...(result.pdfText !== undefined ? { chars: result.pdfText.length } : {}) };
    // The receipt's text stays in memory for the category pick (MUT-1010); it is never logged or stored.
    const text = result.pdfText?.trim() ? result.pdfText : result.lines.map((line) => line.text).join('\n');
    // MUT-1078: an email body's layout hash is set at intake; a file's comes from its text. Stored best effort.
    // MUT-1576: a bank prints every transfer on one layout, so what was approved last says nothing about this payee.
    const layoutHash = reading.suggestion.transfer ? null : (receipt.layoutHash ?? layoutHashOfPdfText(text));
    await receipts.setFingerprint(receipt.id, { domain: receipt.fingerprintDomain ?? UPLOAD_DOMAIN, layoutHash }).catch(() => undefined);
    return { read: reading.suggestion, identifiers: { buyer: reading.buyerIdentifiers, vendor: reading.vendorIdentifiers }, stats, text, layoutHash };
  }

  /**
   * MUT-1009: a read that ended with the receipt saved (read, or nothing left to read) hands over to the AI phase, which
   * asks for its own read only for an opted-in uploader and a receipt still missing a field or with an unsure total.
   * MUT-1010: a receipt it does not ask for (read completely) gets a text-only category pick from `text`, when this
   * read has it in hand.
   */
  async function handOver<T extends Finished>(finished: T, text?: string): Promise<T & { ai?: boolean }> {
    if (!ai || !finished.record || (finished.status !== 'done' && !(finished.status === 'skipped' && finished.code === 'complete'))) return finished;
    if (await ai.afterOcr(finished.record)) return { ...finished, ai: true };
    if (text) await ai.categoryFromText(finished.record, text);
    return finished;
  }

  /**
   * Part B of R10 #3: whatever escapes a read (the claim, a terminal write, the release) leaves as
   * `OcrReadError('store_failed')`, so the route's error handler logs and reports a fixed message with no `cause`.
   */
  async function readOne(receiptId: string): Promise<ReadJobStatus> {
    const status = await scrubbed('store_failed', () => readOneUnscrubbed(receiptId));
    await settle(receiptId, status);
    return status;
  }

  async function readOneUnscrubbed(receiptId: string): Promise<ReadJobStatus> {
    const started = Date.now();
    const at = now();
    const claim = await receipts.claimRead(receiptId, at, READ_LEASE_MS);
    if (claim.kind !== 'claimed') {
      logger.info({ receiptId, status: claim.kind }, 'receipt read not claimed');
      return claim.kind;
    }
    const receipt = claim.record;
    const attempts = receipt.readAttempts ?? 1;
    type Extra = { code?: OcrReadErrorCode | ReadSkipCode | 'exhausted' | 'moved' | 'cheque'; added?: number; record?: ExpenseReceiptRecord; ai?: boolean } & Partial<FileStats>;
    const done = ({ status, record: _record, ...extra }: { status: ReadJobStatus } & Extra) => {
      // The record holds the suggestion (receipt text): never on a log line.
      void _record;
      logger.info({ receiptId, status, attempts, durationMs: Date.now() - started, ...extra }, 'receipt read');
      // MUT-2650: a cheque's receipt row is gone, so there is nothing to say was read.
      if (status === 'done' && extra.code !== 'cheque' && !extra.ai && options.onRead && receipt.uploadedByUserId) {
        void Promise.resolve(options.onRead({ receiptId, organizationId: receipt.organizationId, uploaderUserId: receipt.uploadedByUserId })).catch(() => undefined);
      }
      return status;
    };
    if (receipt.deletedAt || receipt.filingStatus === 'FILED') return done(await finish(receiptId, receipt.version, { status: 'SKIPPED' }));
    // This claim was one more than the limit allows (a Cloud Tasks retry after three tries), or it waited too long.
    if (exhausted(receipt, at, attempts - 1)) return done({ ...(await finish(receiptId, receipt.version, { status: 'FAILED', failReason: 'exhausted' })), code: 'exhausted' });
    // The uploader left since the receipt was queued (F5). MUT-659: there is no grant to lose.
    if (receipt.uploadedByUserId === null) return done(await finish(receiptId, receipt.version, { status: 'SKIPPED' }, 'uploader_gone'));
    if (isCompleteSuggestion(receipt.suggested)) return done(await handOver(await finish(receiptId, receipt.version, { status: 'SKIPPED' }, 'complete')));
    try {
      const file = await readFile(receipt);
      // MUT-1483: filed as a cheque: its receipt row is gone, nothing to save or hand over.
      if (file.cheque) return done({ status: 'done', code: 'cheque', ...file.stats });
      const { read, identifiers, stats, text, layoutHash } = file;
      const saved = await handOver(await save(receipt, read, identifiers, layoutHash), text);
      return done({ ...saved, ...stats });
    } catch (err) {
      const failure = err instanceof OcrReadError ? err : new OcrReadError('unavailable');
      // MUT-503 (D6): the receipt moved to another profile since the claim and its old file is gone. Not missing:
      // the lease and the try go back, and the retry reads the file at its new key.
      if (failure.code === 'missing' && (await scrubbed('store_failed', () => receipts.releaseMovedRead(receiptId, receipt.storageKey)))) return done({ status: 'retry', code: 'moved' });
      if (failure.terminal) return done({ ...(await finish(receiptId, receipt.version, { status: 'FAILED', failReason: failure.code })), code: failure.code });
      await scrubbed('store_failed', () => receipts.releaseRead(receiptId));
      return done({ status: 'retry', code: failure.code });
    }
  }

  /** R10 #7: the sweep never reads; it asks again (named tasks drop duplicates) or gives up on the exhausted. */
  function sweep(): Promise<SweepSummary> {
    return scrubbed('store_failed', sweepUnscrubbed);
  }

  async function sweepUnscrubbed(): Promise<SweepSummary> {
    const at = now();
    const summary: SweepSummary = { enqueued: 0, failed: 0, enqueueErrors: 0 };
    for (const receipt of await receipts.listPendingForSweep(at, SWEEP_BATCH)) {
      if (exhausted(receipt, at, receipt.readAttempts ?? 0)) {
        if ((await finish(receipt.id, receipt.version, { status: 'FAILED', failReason: 'exhausted' })).status === 'failed') summary.failed += 1;
      } else if (await enqueue(receipt.id, receipt.readAttempts ?? 0)) summary.enqueued += 1;
      else summary.enqueueErrors += 1;
    }
    logger.info({ ...summary }, 'receipt read sweep');
    // MUT-1009: the AI phase's waiting reads, in the same sweep.
    const aiSummary = ai ? await ai.sweep() : { enqueued: 0, failed: 0, enqueueErrors: 0 };
    // MUT-1061: then the batches whose reads have all ended (a give-up above may have closed one).
    await options.afterSweep?.();
    return { enqueued: summary.enqueued + aiSummary.enqueued, failed: summary.failed + aiSummary.failed, enqueueErrors: summary.enqueueErrors + aiSummary.enqueueErrors };
  }

  /** MUT-1009: the AI phase; a leftover AI task where the fallback is off finds nothing to do. */
  async function readAi(receiptId: string): Promise<ReadJobStatus> {
    if (!ai) return 'none';
    const status = await ai.readAi(receiptId);
    await settle(receiptId, status);
    return status;
  }

  /** MUT-1092: the hash-only job; any state of the receipt may be hashed (a filed one too), a gone one has nothing to hash. */
  async function readHash(receiptId: string): Promise<ReadJobStatus> {
    return scrubbed('store_failed', async () => {
      const receipt = await receipts.getForJob(receiptId);
      if (!receipt || receipt.deletedAt || receipt.contentSha256) return 'none';
      const body = await scrubbed('unavailable', () => storage.read(receipt.storageKey));
      if (!body) return 'none';
      await receipts.setContentHash(receipt.id, sha256Of(await bytesOf(body)));
      logger.info({ receiptId, status: 'done' }, 'receipt hashed');
      // MUT-1061: a receipt no read was coming for is hashed here; its batch's copies check needs the hash.
      await settle(receiptId, 'done');
      return 'done';
    });
  }

  /** R5, MUT-659: To-review receipts that were never read (one person's, or everyone's) are asked for once. Idempotent. */
  async function backlog(userId?: string): Promise<number> {
    const ids = await receipts.markBacklogPending(userId ? { userId } : {}, now());
    for (const id of ids) await enqueue(id, 0);
    logger.info({ userId, queued: ids.length }, 'receipt read backlog');
    return ids.length;
  }

  return { decide, requested, readOne, readAi, readHash, sweep, backlog };
}
