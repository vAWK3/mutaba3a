import type { AttachmentStorage } from '../../attachments/storage.js';
import type { Logger } from '../../logger.js';
import type { ExpenseReceiptRecord, FinishAiReadOutcome, LedgerStore, ReceiptSuggestion, SuggestedField } from '../../repositories/ports.js';
import { isAutomaticOtherCategory } from '../../vendors/keys.js';
import { receiptVendorDefaults } from '../../vendors/receipt-defaults.js';
import { fillAbsent } from '../extract/merge.js';
import type { OcrClient } from '../ocr-client.js';
import type { ReadDispatcher } from '../reading/dispatcher.js';
import type { ReadJobStatus, SweepSummary } from '../reading/reader.js';
import type { AiLimitEvents } from './limit-reached.js';
import { aiContentOf, createAiReadPhase, endedOf, type AiEnded, type AiEndOutcome, type AiEndResult, type AiReadPort } from './ai-phase.js';
import { meterAiCategory } from './meter.js';
import { AI_MAX_CATEGORIES, AI_MAX_RECEIPT_TEXT, aiErrorOf, AiReadError, aiScrubbed, type AiCategory, type ReceiptAiModel } from './model.js';
import type { ReceiptAiRequester } from './opt-in.js';
import { mergeAiRead, missesFillField, needsAi, RECEIPT_AI_RECHECK_THRESHOLD } from './recheck.js';
import type { AiRead } from './schema.js';
import { loggedReceiptAiEvents, type ReceiptAiEvents, type ReceiptAiReadEvent } from './telemetry.js';

export { AI_MAX_PDF_TEXT, AI_READ_LEASE_MS, AI_SWEEP_BATCH, MAX_AI_READ_ATTEMPTS, type AiSkipCode } from './ai-phase.js';

/**
 * MUT-1009 (epic MUT-1006): the AI fallback's read of a receipt, the read job's second phase. After the OCR read of a
 * receipt whose uploader opted in, on a paid plan under the AI-read cap (MUT-1013's gate), a receipt still missing its
 * date, total or vendor, or with an OCR total under the re-check threshold, is marked AI-PENDING and asked for as its
 * own task (`{receiptId, phase: 'ai'}`). The wire's `reading` stays `pending` meanwhile.
 *
 * The AI phase claims its own lease, checks the gate again (consent may be withdrawn: nothing is sent), counts the read
 * against the cap (refused: nothing is sent), asks the OCR service for the receipt image (or a text PDF's text), calls
 * the primary model (Haiku), then the escalation model (Sonnet) only when a fill field is still empty, and merges: empty
 * fields filled, a low-confidence OCR total re-checked (recheck.ts). One AI read per receipt, ever: two attempts at
 * most, then FAILED. Any failure leaves the OCR read as it is, with a reason code and no user-facing error.
 *
 * MUT-507 slice 6: the flow is shared with the invoice inbox (ai-phase.ts); this file is the receipt's port: its store
 * calls, the re-check merge, the category (MUT-1010) and the `receipt_ai_read` event.
 *
 * Logs, errors and the `receipt_ai_read` event carry ids, codes, counts and model ids, never a word or an amount the
 * receipt says.
 */

const STALE_RETRIES = 3;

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
  /** MUT-1647: where `ai_read_limit_reached` goes (once per payer per window). */
  limitEvents?: AiLimitEvents;
  /** Tests only; RECEIPT_AI_RECHECK_THRESHOLD otherwise. */
  threshold?: number;
}

export function createReceiptAiReader(options: ReceiptAiReaderOptions): ReceiptAiReader {
  const { store, storage, ocr, logger, now, model, flagOn } = options;
  const threshold = options.threshold ?? RECEIPT_AI_RECHECK_THRESHOLD;
  const events = options.events ?? loggedReceiptAiEvents(logger);
  const receipts = store.expenseReceipts;

  function reviewable(receipt: ExpenseReceiptRecord): boolean {
    return receipt.status === 'READY' && !receipt.deletedAt && receipt.filingStatus === 'TO_REVIEW' && receipt.approved === null;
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

  function finish(receiptId: string, version: number, outcome: FinishAiReadOutcome) {
    return aiScrubbed('store_failed', () => receipts.finishAiRead(receiptId, version, outcome));
  }

  /** A terminal write of a receipt: a version that moved meanwhile ends nothing (`none`), as before the split. */
  async function endAiRead(receipt: ExpenseReceiptRecord, outcome: AiEndOutcome): Promise<AiEndResult> {
    const result = await finish(receipt.id, receipt.version, outcome);
    if (result.kind === 'saved') return { kind: 'saved' };
    if (result.kind === 'skipped') return { kind: 'skipped', reason: result.reason };
    return { kind: 'none' };
  }

  /** The AI's read merged onto what is stored now; a person's edit in between means merging again onto theirs. */
  async function save(claimed: ExpenseReceiptRecord, read: AiRead): Promise<AiEnded> {
    const category = await aiScrubbed('store_failed', () => keptCategory(claimed, read.categoryId));
    const ai: ReceiptSuggestion = { ...read.suggestion, ...(category ? { categoryId: category } : {}) };
    let current = claimed;
    for (let i = 0; i < STALE_RETRIES; i += 1) {
      if (!reviewable(current)) return endedOf(await endAiRead(current, { status: 'SKIPPED' }), { status: 'SKIPPED' }, current.approved ? 'approved' : 'filed');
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

  const port: AiReadPort<ExpenseReceiptRecord> = {
    noun: 'receipt',
    idKey: 'receiptId',
    askable: reviewable,
    closed: (receipt) => (receipt.deletedAt || receipt.filingStatus === 'FILED' || receipt.approved !== null ? (receipt.deletedAt ? 'deleted' : receipt.approved ? 'approved' : 'filed') : null),
    needsAi: (receipt) => needsAi(receipt.suggested, threshold),
    meterDetail: (receipt) => (missesFillField(receipt.suggested) ? 'FILL' : 'RECHECK'),
    missesAfter: (receipt, read) => missesFillField(read ? mergeAiRead(receipt.suggested, read.suggestion, threshold).merged : receipt.suggested),
    async content(receipt) {
      const body = await aiScrubbed('image', () => storage.read(receipt.storageKey));
      if (!body) throw new AiReadError('image', { retryable: false });
      return aiContentOf(ocr, { body, contentType: receipt.mimeType, hint: receipt.captureHint === 'SCANNED' ? 'scanned' : 'photo' });
    },
    modelInput: async (receipt) => ({ categories: await categoriesOf(receipt.organizationId), receivedOn: receipt.receivedOn, fallbackCurrency: receipt.suggested?.currency?.value ?? null }),
    save,
    markAiPending: (id, at) => receipts.markAiPending(id, at),
    claimAiRead: (id, at, leaseMs) => receipts.claimAiRead(id, at, leaseMs),
    releaseAiRead: (id) => receipts.releaseAiRead(id),
    endAiRead,
    listAiPendingForSweep: (at, limit) => receipts.listAiPendingForSweep(at, limit),
    marksLimit: true,
  };

  function eventOf(ended: AiEnded): ReceiptAiReadEvent {
    const outcome = ended.status === 'done' ? 'done' : ended.status === 'failed' ? 'failed' : ended.status === 'retry' ? 'retry' : 'skipped';
    return { outcome, reason: outcome === 'done' ? null : (ended.code ?? null), model: ended.model ?? null, filled_count: ended.filled ?? 0, recheck: ended.recheck ?? null };
  }

  const phase = createAiReadPhase({ store, dispatcher: options.dispatcher, logger, now, model, flagOn, port, onEnded: (ended) => events.receiptAiRead(eventOf(ended)), ...(options.limitEvents ? { limitEvents: options.limitEvents } : {}) });

  async function requestAiReads(receiptIds: readonly string[], at: Date): Promise<string[]> {
    const taken: string[] = [];
    for (const id of receiptIds) if (await phase.request(id, at)) taken.push(id);
    logger.info({ phase: 'ai', asked: receiptIds.length, queued: taken.length }, 'receipt AI reads requested');
    return taken;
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
    // MUT-1576: nor is a transfer that is no spending sent for a category.
    if (!flagOn || !reviewable(receipt) || receipt.suggested?.categoryId || receipt.suggested?.transferNotSpent || !text.trim()) return false;
    const at = now();
    const gate = await phase.gateOf(receipt, at);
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

  return { afterOcr: phase.afterOcr, categoryFromText, readAi: phase.readAi, sweep: phase.sweep, requester: { requestAiReads } };
}
