import { todayFor } from '../../agreements/compose.js';
import type { AttachmentStorage } from '../../attachments/storage.js';
import type { Logger } from '../../logger.js';
import type { ReceiptAiModel } from '../../receipts/ai/model.js';
import { OcrReadError, scrubbed, type OcrClient, type OcrReadErrorCode } from '../../receipts/ocr-client.js';
import type { ReadDispatcher } from '../../receipts/reading/dispatcher.js';
import type { IncomeInvoiceCleanupBounds, IncomeInvoiceRecord, JsonObject, LedgerStore } from '../../repositories/ports.js';
import { vatPackFor } from '../../vat-periods/pack.js';
import { closeDuplicateNumber } from '../duplicate-number.js';
import { suggestionFor as defaultSuggestionFor, type SuggestionFor } from '../suggest.js';
import { createInvoiceAiReader } from './ai.js';
import { readIssuedInvoice } from './read-issued-invoice.js';
import type { OwnIdentity } from './types.js';

/**
 * MUT-507 (plan: Reading): the invoice inbox's read job, the shape of the statement reader's (MUT-791). Each run claims
 * an item's read for 90 s, reads its file on the receipts' OCR service, extracts it (`readIssuedInvoice`, with the
 * profile's own registration numbers and names and its jurisdiction's pack), ends the read, and stores the matcher's
 * suggestion. The sweep (Cloud Scheduler, every 5 minutes, an empty body) asks again for reads whose lease lapsed, gives
 * up on the exhausted, and runs the inbox's cleanup: the files of discarded and moved items past `purgeAfter`, and
 * uploads never finished in 24 hours. Logs carry ids, codes, counts and timings, never a word or an amount the document
 * says; every failure leaves as an `OcrReadError` with a fixed message.
 *
 * Slice 6 (ADR-371): where the AI fallback is on, an item the OCR read left without its number, date or total is
 * handed to the AI read (ai.ts) as its own task on the same dispatcher (`phase: 'ai'`, `<id>-ai-<attempt>`); the sweep
 * asks again for those too, and the suggestion is stored again once the AI filled a field.
 */

/** Longer than Cloud Tasks' 60 s dispatch deadline, so a read still running is never claimed twice. */
export const INVOICE_READ_LEASE_MS = 90_000;
/** A read is tried this many times, then it is FAILED (`exhausted`). */
export const MAX_INVOICE_READ_ATTEMPTS = 3;
/** Or once this long has passed since its first claim. */
export const INVOICE_READ_GIVE_UP_MS = 30 * 60_000;
/** An upload never completed is removed, row and file, after this long. */
export const PENDING_UPLOAD_TTL_MS = 24 * 60 * 60_000;
/** Reads one sweep looks at, and items it cleans up; the next sweep (5 min) takes the rest. */
export const INVOICE_SWEEP_BATCH = 50;
/** Bumped when the extraction changes what it reads, so a stored read says which reader wrote it. */
export const INVOICE_READER_GENERATION = 1;

export type InvoiceJobStatus = 'done' | 'failed' | 'skipped' | 'busy' | 'none' | 'retry';

export interface InvoiceSweepSummary {
  enqueued: number;
  failed: number;
  enqueueErrors: number;
  /** Discarded or moved items whose file went, and stale uploads removed. */
  cleaned: number;
}

export interface InvoiceReader {
  /** After an upload completes: ask for its read (best effort; the sweep asks again). */
  requested(record: IncomeInvoiceRecord): Promise<void>;
  /** The OCR read; a task for an item whose OCR read ended and whose AI read waits runs that (a task without its phase). */
  readOne(invoiceId: string): Promise<InvoiceJobStatus>;
  /** Slice 6: the job's `phase: 'ai'`; `none` where the AI fallback is off. */
  readAi(invoiceId: string): Promise<InvoiceJobStatus>;
  sweep(): Promise<InvoiceSweepSummary>;
}

export interface InvoiceReaderOptions {
  /** The unguarded store: the job acts for no principal. */
  store: LedgerStore;
  storage: AttachmentStorage;
  ocr: OcrClient;
  dispatcher: ReadDispatcher;
  logger: Logger;
  now: () => Date;
  /** The matcher (slice 4); a test may stand in its own. */
  suggestionFor?: SuggestionFor;
  /** Slice 6: the AI fallback (RECEIPT_AI on and a model configured); absent or null, items are read by OCR only. */
  ai?: { model: ReceiptAiModel } | null;
}

/** The reader version a read stamps (`income-invoice-<engine>-<generation>`). */
export function invoiceReaderVersion(engine: string): string {
  return `income-invoice-${engine}-${INVOICE_READER_GENERATION}`;
}

/** Whom the document was issued by when it is this business: its issuer details' VAT id, its legal name, the profile's name. */
async function ownIdentityOf(store: LedgerStore, organizationId: string): Promise<{ own: OwnIdentity; country: string | null; organization: Awaited<ReturnType<LedgerStore['organizations']['getById']>> }> {
  const [organization, issuer, facts] = await Promise.all([store.organizations.getById(organizationId), store.issuing.getIssuer(organizationId), store.issuing.rulesFactsOf([organizationId])]);
  const names = [issuer?.legalName, organization?.name].filter((name): name is string => Boolean(name?.trim()));
  const registrationNumbers = issuer?.vatId ? [issuer.vatId] : [];
  return { own: { registrationNumbers, names: [...new Set(names)] }, country: facts.get(organizationId)?.country ?? null, organization };
}

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function createInvoiceReader(options: InvoiceReaderOptions): InvoiceReader {
  const { store, storage, ocr, dispatcher, logger, now } = options;
  const suggestionFor = options.suggestionFor ?? defaultSuggestionFor;
  const items = store.incomeInvoices;

  async function enqueue(invoiceId: string, attempt: number): Promise<boolean> {
    try {
      await dispatcher.enqueue(invoiceId, attempt);
      return true;
    } catch {
      logger.warn({ invoiceId, code: 'invoice_enqueue_failed' }, 'invoice read not queued; the sweep will');
      return false;
    }
  }

  async function requested(record: IncomeInvoiceRecord): Promise<void> {
    if (record.readStatus !== 'PENDING') return;
    await enqueue(record.id, record.readAttempts);
  }

  function exhausted(record: IncomeInvoiceRecord, at: Date, attemptsDone: number): boolean {
    if (attemptsDone >= MAX_INVOICE_READ_ATTEMPTS) return true;
    return record.readAttempts > 0 && record.readFirstClaimedAt !== null && at.getTime() - record.readFirstClaimedAt.getTime() > INVOICE_READ_GIVE_UP_MS;
  }

  async function fail(record: IncomeInvoiceRecord, code: string): Promise<InvoiceJobStatus> {
    const ended = await scrubbed('store_failed', () => items.finishRead(record.id, { status: 'FAILED', failReason: code }, now()));
    if (ended.kind === 'saved') return 'failed';
    return ended.kind === 'skipped' ? 'skipped' : 'none';
  }

  /** Slice 6: the AI fallback's phase, on the same dispatcher; its saves store the suggestion again. */
  const ai = options.ai
    ? createInvoiceAiReader({ store, storage, ocr, dispatcher, logger, now, model: options.ai.model, flagOn: true, saved: async (record) => (await duplicateClosed(record)) || suggest(record, await store.organizations.getById(record.organizationId)) })
    : null;

  /** MUT-1297: an emailed item whose number the profile already holds is closed (never throws; a failure keeps it). */
  async function duplicateClosed(record: IncomeInvoiceRecord): Promise<boolean> {
    try {
      return await closeDuplicateNumber(store, record, now());
    } catch {
      logger.warn({ invoiceId: record.id, code: 'duplicate_number_failed' }, 'invoice duplicate number not checked');
      return false;
    }
  }

  /** The matcher's answer, stored on the item. A matcher failure never fails the read: the item is read, unsuggested. */
  async function suggest(record: IncomeInvoiceRecord, organization: Parameters<typeof todayFor>[0] | null): Promise<boolean> {
    try {
      const today = organization ? todayFor(organization, now()) : now().toISOString().slice(0, 10);
      return await items.saveSuggestion(record.id, await suggestionFor(store, record, today));
    } catch {
      logger.warn({ invoiceId: record.id, code: 'suggest_failed' }, 'invoice suggestion not stored');
      return false;
    }
  }

  function readOne(invoiceId: string): Promise<InvoiceJobStatus> {
    return scrubbed('store_failed', () => readOneUnscrubbed(invoiceId));
  }

  async function readOneUnscrubbed(invoiceId: string): Promise<InvoiceJobStatus> {
    const started = Date.now();
    const at = now();
    const claim = await items.claimRead(invoiceId, at, INVOICE_READ_LEASE_MS);
    // No OCR read to claim: the task may be the AI read's (Cloud Tasks posts its phase, which the job route drops).
    if (claim.kind === 'none' && ai) return ai.readAi(invoiceId);
    if (claim.kind !== 'claimed') {
      logger.info({ invoiceId, status: claim.kind }, 'invoice read not claimed');
      return claim.kind;
    }
    const record = claim.record;
    type Extra = { code?: OcrReadErrorCode | 'exhausted'; engine?: string; lines?: number; suggested?: boolean; ai?: boolean };
    const done = (status: InvoiceJobStatus, extra: Extra = {}) => {
      logger.info({ invoiceId, status, attempts: record.readAttempts, durationMs: Date.now() - started, ...extra }, 'invoice read');
      return status;
    };
    if (exhausted(record, at, record.readAttempts - 1)) return done(await fail(record, 'exhausted'), { code: 'exhausted' });
    try {
      if (!record.storageKey) throw new OcrReadError('missing');
      const body = await scrubbed('unavailable', () => storage.read(record.storageKey, record.objectGeneration));
      if (!body) throw new OcrReadError('missing');
      const bytes = await scrubbed('unavailable', () => bytesOf(body));
      const result = await ocr.read({ body: bytes, contentType: record.mimeType, hint: 'scanned' });
      const { own, country, organization } = await scrubbed('store_failed', () => ownIdentityOf(store, record.organizationId));
      const readerVersion = invoiceReaderVersion(result.engine);
      const reading = await scrubbed('extract_failed', () => readIssuedInvoice(result, { readerVersion, own, pack: vatPackFor(country) }));
      const ended = await scrubbed('store_failed', () =>
        items.finishRead(record.id, { status: 'DONE', read: reading as unknown as JsonObject, docType: reading.docType?.value ?? 'UNKNOWN', billToYou: reading.billToYou, readerVersion }, now()),
      );
      if (ended.kind !== 'saved') return done(ended.kind === 'skipped' ? 'skipped' : 'none', { engine: result.engine });
      // MUT-1297: a duplicate emailed copy is closed; nothing more is asked of it.
      if (await duplicateClosed(ended.record)) return done('done', { engine: result.engine, lines: result.lines.length });
      const suggested = await suggest(ended.record, organization);
      // Slice 6: what OCR left empty goes to the AI read when the gate passes (never throws).
      const asked = ai ? await ai.afterOcr(ended.record) : false;
      return done('done', { engine: result.engine, lines: result.lines.length, suggested, ...(asked ? { ai: true } : {}) });
    } catch (err) {
      const failure = err instanceof OcrReadError ? err : new OcrReadError('unavailable');
      if (failure.terminal) return done(await fail(record, failure.code), { code: failure.code });
      await scrubbed('store_failed', () => items.releaseRead(record.id));
      return done('retry', { code: failure.code });
    }
  }

  function readAi(invoiceId: string): Promise<InvoiceJobStatus> {
    return ai ? ai.readAi(invoiceId) : Promise.resolve('none');
  }

  function sweep(): Promise<InvoiceSweepSummary> {
    return scrubbed('store_failed', sweepUnscrubbed);
  }

  /**
   * One item's cleanup. A discarded or moved item is final, so its file goes first and then the row forgets it (a row
   * left behind is swept again; a file no row names would be kept by nothing). A stale upload could still be completed,
   * so its row goes first, conditionally, and only then its file.
   */
  async function cleanUp(record: IncomeInvoiceRecord, bounds: IncomeInvoiceCleanupBounds): Promise<boolean> {
    if (record.status === 'PENDING_UPLOAD') {
      const removed = await items.removeForCleanup(record.id, bounds);
      if (removed?.storageKey) await storage.remove(removed.storageKey);
      return removed !== null;
    }
    if (record.storageKey) await storage.remove(record.storageKey);
    return (await items.removeForCleanup(record.id, bounds)) !== null;
  }

  async function sweepUnscrubbed(): Promise<InvoiceSweepSummary> {
    const at = now();
    const summary: InvoiceSweepSummary = { enqueued: 0, failed: 0, enqueueErrors: 0, cleaned: 0 };
    for (const record of await items.listPendingForSweep(at, INVOICE_SWEEP_BATCH)) {
      if (exhausted(record, at, record.readAttempts)) {
        if ((await fail(record, 'exhausted')) === 'failed') summary.failed += 1;
      } else if (await enqueue(record.id, record.readAttempts)) summary.enqueued += 1;
      else summary.enqueueErrors += 1;
    }
    const bounds: IncomeInvoiceCleanupBounds = { now: at, pendingUploadBefore: new Date(at.getTime() - PENDING_UPLOAD_TTL_MS) };
    for (const record of await items.listForCleanup(bounds, INVOICE_SWEEP_BATCH)) {
      try {
        if (await cleanUp(record, bounds)) summary.cleaned += 1;
      } catch {
        logger.warn({ invoiceId: record.id, code: 'cleanup_failed' }, 'invoice cleanup left for the next sweep');
      }
    }
    logger.info({ ...summary }, 'invoice read sweep');
    // Slice 6: the AI phase's waiting reads, in the same sweep.
    if (ai) {
      const aiSummary = await ai.sweep();
      summary.enqueued += aiSummary.enqueued;
      summary.failed += aiSummary.failed;
      summary.enqueueErrors += aiSummary.enqueueErrors;
    }
    return summary;
  }

  return { requested, readOne, readAi, sweep };
}
