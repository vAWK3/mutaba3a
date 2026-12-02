import type { AttachmentStorage } from '../../attachments/storage.js';
import type { Logger } from '../../logger.js';
import type { AiRecheck, ExpenseReceiptRecord, FinishAiReadOutcome, LedgerStore, Organization, ReceiptSuggestion, SuggestedField } from '../../repositories/ports.js';
import { isAutomaticOtherCategory } from '../../vendors/keys.js';
import { receiptVendorDefaults } from '../../vendors/receipt-defaults.js';
import { fillAbsent } from '../extract/merge.js';
import { OcrReadError, type OcrClient } from '../ocr-client.js';
import type { ReadDispatcher } from '../reading/dispatcher.js';
import type { ReadJobStatus, SweepSummary } from '../reading/reader.js';
import { loadReceiptAiGate, receiptAiGate, type ReceiptAiRefusal } from './gate.js';
import { meterAiCategory, meterAiRead } from './meter.js';
import { AI_MAX_CATEGORIES, AI_MAX_RECEIPT_TEXT, aiErrorOf, AiReadError, aiScrubbed, type AiCategory, type AiContent, type AiReadErrorCode, type AiTier, type ReceiptAiModel } from './model.js';
import type { ReceiptAiRequester } from './opt-in.js';
import { mergeAiRead, missesFillField, needsAi, RECEIPT_AI_RECHECK_THRESHOLD } from './recheck.js';
import type { AiRead } from './schema.js';
import { loggedReceiptAiEvents, type ReceiptAiEvents, type ReceiptAiReadEvent } from './telemetry.js';

/**
 * MUT-1009 (epic MUT-1006): the AI fallback's read, the read job's second phase. After the OCR read of a receipt whose
 * uploader opted in, on a paid plan under the AI-read cap (MUT-1013's gate), a receipt still missing its date, total
 * or vendor, or with an OCR total under the re-check threshold, is marked AI-PENDING and asked for as its own task
 * (`{receiptId, phase: 'ai'}`). The wire's `reading` stays `pending` meanwhile.
 *
 * The AI phase claims its own lease, checks the gate again (consent may be withdrawn: nothing is sent), counts the read
 * against the cap (refused: nothing is sent), asks the OCR service for the receipt image (or a text PDF's text), calls
 * the primary model (Haiku), then the escalation model (Sonnet) only when a fill field is still empty, and merges: empty
 * fields filled, a low-confidence OCR total re-checked (recheck.ts). One AI read per receipt, ever: two attempts at
 * most, then FAILED. Any failure leaves the OCR read as it is, with a reason code and no user-facing error.
 *
 * Logs, errors and the `receipt_ai_read` event carry ids, codes, counts and model ids, never a word or an amount the
 * receipt says.
 */

/** Longer than the AI task's 180 s dispatch deadline, so a read still running is never claimed twice. */
export const AI_READ_LEASE_MS = 200_000;
/** One AI read per receipt: this many attempts (a retry after a timeout or a 5xx), then FAILED `exhausted`. */
export const MAX_AI_READ_ATTEMPTS = 2;
export const AI_SWEEP_BATCH = 100;
/** A text PDF's text is cut here before it goes to the model (a receipt's text is far shorter). */
export const AI_MAX_PDF_TEXT = AI_MAX_RECEIPT_TEXT;
const STALE_RETRIES = 3;

export type AiSkipCode = 'deleted' | 'filed' | 'approved' | 'complete' | 'uploader_gone' | 'profile_gone' | 'flag_off' | 'no_uploader' | 'not_opted_in' | 'plan' | 'cap';

export interface ReceiptAiReader {
  /** After the OCR read ended: ask for the AI read when the gate passes and the receipt needs it. Never throws. */
  afterOcr(receipt: ExpenseReceiptRecord): Promise<boolean>;
  /** The job's `phase: 'ai'`. */
  readAi(receiptId: string): Promise<ReadJobStatus>;
  /**
   * MUT-1010: a receipt OCR read completely (no AI read asked for) still gets a category: the pick from its OCR text,
   * text only and no image, for an opted-in uploader on a paid plan, unless the receipt's vendor already has one.
   * Counted (`AI_CATEGORY`), never capped. Never throws; true when a category was stored.
   */
  categoryFromText(receipt: ExpenseReceiptRecord, text: string): Promise<boolean>;
  /** Ask again for AI-PENDING receipts whose lease lapsed; give up on the exhausted. Never reads. */
  sweep(): Promise<SweepSummary>;
  /** MUT-1013's door: the opt-in's backfill and the review offer's `readFirst`. */
  requester: ReceiptAiRequester;
}

export interface ReceiptAiReaderOptions {
  /** The unguarded store: the job acts for no principal. */
  store: LedgerStore;
  storage: AttachmentStorage;
  ocr: OcrClient;
  dispatcher: ReadDispatcher;
  logger: Logger;
  now: () => Date;
  model: ReceiptAiModel;
  /** RECEIPT_AI. */
  flagOn: boolean;
  events?: ReceiptAiEvents;
  /** Tests only; RECEIPT_AI_RECHECK_THRESHOLD otherwise. */
  threshold?: number;
}

interface Ended {
  status: ReadJobStatus;
  code?: AiSkipCode | AiReadErrorCode | 'exhausted' | undefined;
  model?: string | null;
  filled?: number;
  recheck?: AiRecheck['outcome'] | null;
}

export function createReceiptAiReader(options: ReceiptAiReaderOptions): ReceiptAiReader {
  const { store, storage, ocr, dispatcher, logger, now, model, flagOn } = options;
  const threshold = options.threshold ?? RECEIPT_AI_RECHECK_THRESHOLD;
  const events = options.events ?? loggedReceiptAiEvents(logger);
  const receipts = store.expenseReceipts;

  async function enqueue(receiptId: string, attempt: number): Promise<boolean> {
    try {
      await dispatcher.enqueue(receiptId, attempt, 'ai');
      return true;
    } catch {
      logger.warn({ receiptId, phase: 'ai', code: 'read_enqueue_failed' }, 'receipt AI read not queued; the sweep will');
      return false;
    }
  }

  function reviewable(receipt: ExpenseReceiptRecord): boolean {
    return receipt.status === 'READY' && !receipt.deletedAt && receipt.filingStatus === 'TO_REVIEW' && receipt.approved === null;
  }

  type GateOutcome = { ok: true; organization: Organization } | { ok: false; reason: ReceiptAiRefusal | 'profile_gone' };

  async function gateOf(receipt: ExpenseReceiptRecord, at: Date): Promise<GateOutcome> {
    const organization = await store.organizations.getById(receipt.organizationId);
    if (!organization) return { ok: false, reason: 'profile_gone' };
    const verdict = receiptAiGate(await loadReceiptAiGate(store, { organization, uploaderUserId: receipt.uploadedByUserId }, at, flagOn));
    return verdict.ok ? { ok: true, organization } : verdict;
  }

  async function afterOcr(receipt: ExpenseReceiptRecord): Promise<boolean> {
    if (!flagOn || !reviewable(receipt) || (receipt.aiReadStatus ?? 'NONE') !== 'NONE' || !needsAi(receipt.suggested, threshold)) return false;
    try {
      const at = now();
      // Not opted in, not on a paid plan or past the cap: nothing is marked, nothing is sent.
      if (!(await gateOf(receipt, at)).ok) return false;
      const marked = await receipts.markAiPending(receipt.id, at);
      if (!marked) return false;
      await enqueue(receipt.id, marked.aiReadAttempts ?? 0);
      return true;
    } catch {
      logger.warn({ receiptId: receipt.id, phase: 'ai', code: 'ai_request_failed' }, 'receipt AI read not asked for');
      return false;
    }
  }

  async function requestAiReads(receiptIds: readonly string[], at: Date): Promise<string[]> {
    const taken: string[] = [];
    for (const id of receiptIds) {
      const marked = await aiScrubbed('store_failed', () => receipts.markAiPending(id, at));
      if (!marked) continue;
      await enqueue(id, marked.aiReadAttempts ?? 0);
      taken.push(id);
    }
    logger.info({ phase: 'ai', asked: receiptIds.length, queued: taken.length }, 'receipt AI reads requested');
    return taken;
  }

  /** The receipt as the model reads it: the OCR service's image, or a text PDF's text. Never decoded here. */
  async function contentOf(receipt: ExpenseReceiptRecord): Promise<AiContent> {
    const body = await aiScrubbed('image', () => storage.read(receipt.storageKey));
    if (!body) throw new AiReadError('image', { retryable: false });
    let result;
    try {
      result = await ocr.read({ body, contentType: receipt.mimeType, hint: receipt.captureHint === 'SCANNED' ? 'scanned' : 'photo', aiImage: 'only' });
    } catch (err) {
      throw new AiReadError('image', { retryable: !(err instanceof OcrReadError && err.terminal) });
    }
    if (result.pdfText?.trim()) return { kind: 'text', text: result.pdfText.slice(0, AI_MAX_PDF_TEXT) };
    if (result.aiImage) return { kind: 'image', image: result.aiImage };
    throw new AiReadError('image', { retryable: false });
  }

  async function categoriesOf(organizationId: string): Promise<AiCategory[]> {
    const live = await store.expenseCategories.list(organizationId, { includeArchived: false });
    return live
      .filter((c) => !isAutomaticOtherCategory(c.name))
      .slice(0, AI_MAX_CATEGORIES)
      .map((c) => ({ id: c.id, name: c.name }));
  }

  /** MUT-1010: whether the receipt's saved vendor already gives it a category (MUT-775: by registration no., live): memory first, so the AI's is not kept. */
  async function vendorGivesCategory(receipt: ExpenseReceiptRecord): Promise<boolean> {
    const organization = await store.organizations.getById(receipt.organizationId);
    return organization ? (await receiptVendorDefaults(store, organization, receipt))?.categoryId != null : false;
  }

  /** MUT-1010: the AI's pick when it is a live, non-automatic category of the profile the receipt is on now and no vendor memory gives one; else nothing. */
  async function keptCategory(receipt: ExpenseReceiptRecord, picked: SuggestedField<string> | undefined): Promise<SuggestedField<string> | undefined> {
    if (!picked || (await vendorGivesCategory(receipt))) return undefined;
    const category = await store.expenseCategories.getById(receipt.organizationId, picked.value);
    return category && category.archivedAt === null && !isAutomaticOtherCategory(category.name) ? picked : undefined;
  }

  /** Haiku, then Sonnet only for a fill field still empty after Haiku. Null when neither answered with the tool. */
  async function readModels(receipt: ExpenseReceiptRecord, content: AiContent, categories: AiCategory[]): Promise<{ read: AiRead | null; model: string }> {
    const input = { content, categories, receivedOn: receipt.receivedOn, fallbackCurrency: receipt.suggested?.currency?.value ?? null };
    // Whatever a model throws leaves as a code (an adapter's error may quote the request, which is the receipt).
    const ask = (tier: AiTier) => model.read({ ...input, tier }).catch((err: unknown) => Promise.reject(aiErrorOf(err)));
    const primary = await ask('primary');
    const afterPrimary = primary ? mergeAiRead(receipt.suggested, primary.suggestion, threshold).merged : receipt.suggested;
    if (!missesFillField(afterPrimary)) return { read: primary, model: model.describe('primary').model };
    const escalation = await ask('escalation');
    const used = model.describe('escalation').model;
    if (!primary) return { read: escalation, model: used };
    if (!escalation) return { read: primary, model: used };
    const categoryId = primary.categoryId ?? escalation.categoryId;
    return { read: { ...primary, suggestion: fillAbsent(primary.suggestion, escalation.suggestion).merged, ...(categoryId ? { categoryId } : {}) }, model: used };
  }

  function finish(receiptId: string, version: number, outcome: FinishAiReadOutcome) {
    return aiScrubbed('store_failed', () => receipts.finishAiRead(receiptId, version, outcome));
  }

  async function end(receiptId: string, version: number, outcome: FinishAiReadOutcome, code: Ended['code']): Promise<Ended> {
    const result = await finish(receiptId, version, outcome);
    if (result.kind === 'saved') return { status: outcome.status === 'FAILED' ? 'failed' : outcome.status === 'SKIPPED' ? 'skipped' : 'done', code };
    if (result.kind === 'skipped') return { status: 'skipped', code: result.reason };
    return { status: 'none', code };
  }

  /** The AI's read merged onto what is stored now; a person's edit in between means merging again onto theirs. */
  async function save(claimed: ExpenseReceiptRecord, read: AiRead): Promise<Ended> {
    const category = await aiScrubbed('store_failed', () => keptCategory(claimed, read.categoryId));
    const ai: ReceiptSuggestion = { ...read.suggestion, ...(category ? { categoryId: category } : {}) };
    let current = claimed;
    for (let i = 0; i < STALE_RETRIES; i += 1) {
      if (!reviewable(current)) return end(current.id, current.version, { status: 'SKIPPED' }, current.approved ? 'approved' : 'filed');
      const { merged, added, recheck, changed } = mergeAiRead(current.suggested, ai, threshold);
      const result = await finish(current.id, current.version, { status: 'DONE', ...(changed ? { suggested: merged } : {}), recheck });
      if (result.kind === 'stale') {
        current = result.record;
        continue;
      }
      if (result.kind === 'saved') return { status: 'done', filled: added.length, recheck: recheck?.outcome ?? null };
      return result.kind === 'skipped' ? { status: 'skipped', code: result.reason } : { status: 'none' };
    }
    await aiScrubbed('store_failed', () => receipts.releaseAiRead(claimed.id));
    return { status: 'retry', code: 'store_failed' };
  }

  async function readClaimed(receipt: ExpenseReceiptRecord, at: Date): Promise<Ended> {
    const skip = (code: AiSkipCode) => end(receipt.id, receipt.version, { status: 'SKIPPED', failReason: code }, code);
    if (receipt.deletedAt || receipt.filingStatus === 'FILED' || receipt.approved !== null) return end(receipt.id, receipt.version, { status: 'SKIPPED' }, receipt.deletedAt ? 'deleted' : receipt.approved ? 'approved' : 'filed');
    const attempts = receipt.aiReadAttempts ?? 1;
    // One more claim than the limit allows (a Cloud Tasks retry after both tries).
    if (attempts > MAX_AI_READ_ATTEMPTS) return end(receipt.id, receipt.version, { status: 'FAILED', failReason: 'exhausted' }, 'exhausted');
    if (receipt.uploadedByUserId === null) return skip('uploader_gone');
    // Consent may have been withdrawn, the plan changed or the cap reached since it was asked for: nothing is sent.
    const gate = await gateOf(receipt, at);
    if (!gate.ok) return skip(gate.reason);
    if (!needsAi(receipt.suggested, threshold)) return skip('complete');
    const counted = await aiScrubbed('store_failed', () => meterAiRead(store, { organization: gate.organization, receiptId: receipt.id, detail: missesFillField(receipt.suggested) ? 'FILL' : 'RECHECK' }, at));
    // 'duplicate': counted on an earlier attempt of this same read.
    if (counted === 'cap') return skip('cap');

    let used: string | null = null;
    try {
      const content = await contentOf(receipt);
      const categories = await aiScrubbed('store_failed', () => categoriesOf(receipt.organizationId));
      const { read, model: last } = await readModels(receipt, content, categories);
      used = last;
      // Both models answered without the tool (a refusal): nothing to merge, and nothing a retry would change.
      if (!read) throw new AiReadError('model', { retryable: false });
      return { ...(await save(receipt, read)), model: used };
    } catch (err) {
      const failure = err instanceof AiReadError ? err : new AiReadError('store_failed');
      if (failure.retryable && attempts < MAX_AI_READ_ATTEMPTS) {
        await aiScrubbed('store_failed', () => receipts.releaseAiRead(receipt.id));
        return { status: 'retry', code: failure.code, model: used };
      }
      return { ...(await end(receipt.id, receipt.version, { status: 'FAILED', failReason: failure.code }, failure.code)), model: used };
    }
  }

  /** The category onto what is stored now, fill-absent; a person's edit in between means trying again on theirs. */
  async function storeCategory(claimed: ExpenseReceiptRecord, picked: SuggestedField<string>, readerVersion: string): Promise<boolean> {
    let current = claimed;
    for (let i = 0; i < STALE_RETRIES; i += 1) {
      if (!reviewable(current) || current.suggested?.categoryId) return false;
      const result = await receipts.setSuggested(current.organizationId, current.id, current.version, fillAbsent(current.suggested, { readerVersion, categoryId: picked }).merged);
      if (result.kind === 'updated') return true;
      if (result.kind !== 'stale') return false;
      current = result.record;
    }
    return false;
  }

  async function categoryFromTextUnscrubbed(receipt: ExpenseReceiptRecord, text: string): Promise<boolean> {
    if (!flagOn || !reviewable(receipt) || receipt.suggested?.categoryId || !text.trim()) return false;
    const at = now();
    const gate = await gateOf(receipt, at);
    // The text-only pick is never capped (it is metered, not counted against the AI-read cap): `cap` is no refusal here.
    if (!gate.ok && gate.reason !== 'cap') return false;
    const organization = gate.ok ? gate.organization : await store.organizations.getById(receipt.organizationId);
    if (!organization || (await vendorGivesCategory(receipt))) return false;
    const categories = await categoriesOf(receipt.organizationId);
    if (categories.length === 0) return false;
    // A receipt is counted once: a retried read of the same receipt picks nothing twice.
    if ((await meterAiCategory(store, { organization, receiptId: receipt.id }, at)) !== 'counted') return false;
    const picked = await model.pickCategory({ text: text.slice(0, AI_MAX_RECEIPT_TEXT), categories }).catch((err: unknown) => Promise.reject(aiErrorOf(err)));
    const kept = await keptCategory(receipt, picked ?? undefined);
    return kept ? storeCategory(receipt, kept, model.describe('primary').readerVersion) : false;
  }

  async function categoryFromText(receipt: ExpenseReceiptRecord, text: string): Promise<boolean> {
    try {
      const stored = await categoryFromTextUnscrubbed(receipt, text);
      logger.info({ receiptId: receipt.id, phase: 'category', stored }, 'receipt category pick');
      return stored;
    } catch (err) {
      // A code and nothing else: an error here can quote the receipt's text.
      logger.warn({ receiptId: receipt.id, phase: 'category', code: err instanceof AiReadError ? err.code : 'store_failed' }, 'receipt category pick failed');
      return false;
    }
  }

  function eventOf(ended: Ended): ReceiptAiReadEvent {
    const outcome = ended.status === 'done' ? 'done' : ended.status === 'failed' ? 'failed' : ended.status === 'retry' ? 'retry' : 'skipped';
    return { outcome, reason: outcome === 'done' ? null : (ended.code ?? null), model: ended.model ?? null, filled_count: ended.filled ?? 0, recheck: ended.recheck ?? null };
  }

  /** Whatever escapes (the claim, a terminal write) leaves as `AiReadError('store_failed')`: a fixed message, no cause. */
  function readAi(receiptId: string): Promise<ReadJobStatus> {
    return aiScrubbed('store_failed', () => readAiUnscrubbed(receiptId));
  }

  async function readAiUnscrubbed(receiptId: string): Promise<ReadJobStatus> {
    const started = Date.now();
    const at = now();
    const claim = await receipts.claimAiRead(receiptId, at, AI_READ_LEASE_MS);
    if (claim.kind !== 'claimed') {
      logger.info({ receiptId, phase: 'ai', status: claim.kind }, 'receipt AI read not claimed');
      return claim.kind;
    }
    const ended = await readClaimed(claim.record, at);
    if (ended.status !== 'none') events.receiptAiRead(eventOf(ended));
    logger.info({ receiptId, phase: 'ai', status: ended.status, attempts: claim.record.aiReadAttempts ?? 1, durationMs: Date.now() - started, code: ended.code, model: ended.model, filled: ended.filled, recheck: ended.recheck }, 'receipt AI read');
    return ended.status;
  }

  function sweep(): Promise<SweepSummary> {
    return aiScrubbed('store_failed', sweepUnscrubbed);
  }

  async function sweepUnscrubbed(): Promise<SweepSummary> {
    const at = now();
    const summary: SweepSummary = { enqueued: 0, failed: 0, enqueueErrors: 0 };
    for (const receipt of await receipts.listAiPendingForSweep(at, AI_SWEEP_BATCH)) {
      if ((receipt.aiReadAttempts ?? 0) >= MAX_AI_READ_ATTEMPTS) {
        if ((await finish(receipt.id, receipt.version, { status: 'FAILED', failReason: 'exhausted' })).kind === 'saved') summary.failed += 1;
      } else if (await enqueue(receipt.id, receipt.aiReadAttempts ?? 0)) summary.enqueued += 1;
      else summary.enqueueErrors += 1;
    }
    logger.info({ phase: 'ai', ...summary }, 'receipt AI read sweep');
    return summary;
  }

  return { afterOcr, categoryFromText, readAi, sweep, requester: { requestAiReads } };
}
