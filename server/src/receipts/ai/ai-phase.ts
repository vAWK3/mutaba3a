import type { Logger } from '../../logger.js';
import type { AiRecheck, LedgerStore, Organization } from '../../repositories/ports.js';
import { fillAbsent } from '../extract/merge.js';
import { OcrReadError, type OcrClient, type OcrReadInput } from '../ocr-client.js';
import type { ReadDispatcher } from '../reading/dispatcher.js';
import type { ReadJobStatus, SweepSummary } from '../reading/reader.js';
import { loadReceiptAiGate, receiptAiGate, type AiLimitWindow, type ReceiptAiRefusal } from './gate.js';
import { noteAiLimitReached, type AiLimitEvents } from './limit-reached.js';
import { meterAiReadIn } from './meter.js';
import { AI_MAX_RECEIPT_TEXT, aiErrorOf, AiReadError, aiScrubbed, type AiCategory, type AiContent, type AiTier, type ReceiptAiModel } from './model.js';
import type { AiRead } from './schema.js';
import { silentFor } from '../../reviewers.js';

/**
 * MUT-1009, generalised by MUT-507 slice 6: the AI fallback's read (ADR-371), for any kind of item the API reads with
 * OCR first: a receipt (ai-reader.ts) or an invoice in the inbox (income-invoices/reading/ai.ts). The kind is a port
 * (`AiReadPort`): its store calls, whether it still needs the AI, what goes to the model, and how the answer is merged.
 * Everything else is shared and the same for both: the gate (flag, the uploader's opt-in, a paid plan, room under the
 * AI-read cap), the meter (one `AI_READ` per item, ever), the image from the OCR service, Haiku then Sonnet only for a
 * fill field still empty, two attempts at most, the sweep, and logs that carry ids, codes, counts and model ids only.
 */

/** Longer than the AI task's 180 s dispatch deadline, so a read still running is never claimed twice. */
export const AI_READ_LEASE_MS = 200_000;
/** One AI read per item: this many attempts (a retry after a timeout or a 5xx), then FAILED `exhausted`. */
export const MAX_AI_READ_ATTEMPTS = 2;
export const AI_SWEEP_BATCH = 100;
/** A text PDF's text is cut here before it goes to the model (a receipt's or an invoice's text is far shorter). */
export const AI_MAX_PDF_TEXT = AI_MAX_RECEIPT_TEXT;

export type AiSkipCode = 'deleted' | 'filed' | 'approved' | 'complete' | 'uploader_gone' | 'profile_gone' | 'flag_off' | 'no_uploader' | 'not_opted_in' | 'plan' | 'cap';

/** What the shared reader reads of any item. */
export interface AiReadItem {
  id: string;
  organizationId: string;
  /** Null once the uploader deleted their account: their opt-in is gone with them. */
  uploadedByUserId: string | null;
  aiReadStatus?: string | null | undefined;
  aiReadAttempts?: number | null | undefined;
}

/** How one AI read ended, for the log line and the kind's event. */
export interface AiEnded {
  status: ReadJobStatus;
  code?: string | undefined;
  model?: string | null;
  filled?: number;
  recheck?: AiRecheck['outcome'] | null;
}

export type AiClaim<R> = { kind: 'claimed'; record: R } | { kind: 'busy' } | { kind: 'none' };
/** A terminal write's result: written, the store ended it as skipped (the item closed meanwhile), or nothing to end. */
export type AiEndResult = { kind: 'saved' } | { kind: 'skipped'; reason: string } | { kind: 'none' };
export type AiEndOutcome = { status: 'FAILED'; failReason: string } | { status: 'SKIPPED'; failReason?: string | null };

/** What the model is given besides the item's content. */
export interface AiModelInput {
  categories: readonly AiCategory[];
  /** The upload day, YYYY-MM-DD. */
  receivedOn: string;
  /** The stored currency, which reads an AI total that names none. */
  fallbackCurrency: string | null;
}

/** One kind of item the AI fallback reads. Its store calls act for no principal (the unguarded store). */
export interface AiReadPort<R extends AiReadItem> {
  /** For the log lines: `receipt` and `receiptId`, `invoice` and `invoiceId`. */
  noun: string;
  idKey: string;
  /** Whether the item may be asked for an AI read now (its OCR read ended and it waits for review). */
  askable(record: R): boolean;
  /** Why a claimed item takes no read any more (it left review), else null. */
  closed(record: R): string | null;
  /** Whether a field the AI fills is still empty. */
  needsAi(record: R): boolean;
  /** The AI_READ event's detail: FILL, or RECHECK for a receipt whose only need is a low-confidence total. */
  meterDetail(record: R): 'FILL' | 'RECHECK';
  /** Whether a fill field is still empty once `read` is merged: Sonnet is asked only then. */
  missesAfter(record: R, read: AiRead | null): boolean;
  /** The item as the model reads it. Throws only `AiReadError`. */
  content(record: R): Promise<AiContent>;
  modelInput(record: R, organization: Organization): Promise<AiModelInput>;
  /** Merge the AI's read onto what is stored now and end the read. */
  save(record: R, read: AiRead): Promise<AiEnded>;
  /** Ask for the AI read: never asked before, its OCR read ended. Null when nothing was written. */
  markAiPending(id: string, at: Date): Promise<R | null>;
  claimAiRead(id: string, at: Date, leaseMs: number): Promise<AiClaim<R>>;
  releaseAiRead(id: string): Promise<void>;
  endAiRead(record: R, outcome: AiEndOutcome): Promise<AiEndResult>;
  listAiPendingForSweep(at: Date, limit: number): Promise<R[]>;
  /**
   * MUT-1647: an item refused for the AI-read limit is marked SKIPPED `cap` (so its wire says `aiSkipped: 'limit'` and
   * the review shows the reset day) instead of being left untouched. Only the receipts do; absent = left untouched.
   */
  marksLimit?: boolean;
}

export interface AiReadPhaseOptions<R extends AiReadItem> {
  /** The unguarded store, for the gate and the meter. */
  store: LedgerStore;
  dispatcher: ReadDispatcher;
  logger: Logger;
  now: () => Date;
  model: ReceiptAiModel;
  /** RECEIPT_AI. */
  flagOn: boolean;
  port: AiReadPort<R>;
  /** One call per read that reached an end (the receipts' `receipt_ai_read` event). */
  onEnded?: (ended: AiEnded) => void;
  /** MUT-1647: where `ai_read_limit_reached` goes (once per payer per window); absent = not noted. */
  limitEvents?: AiLimitEvents;
}

export type AiGateOutcome = { ok: true; organization: Organization } | { ok: false; reason: ReceiptAiRefusal | 'profile_gone'; window?: AiLimitWindow; organization?: Organization };

export interface AiReadPhase<R extends AiReadItem> {
  /** After the OCR read ended: ask for the AI read when the gate passes and the item needs it. Never throws. */
  afterOcr(record: R): Promise<boolean>;
  /** Mark one item AI-PENDING and queue its read; false when it was not marked. */
  request(id: string, at: Date): Promise<boolean>;
  /** The job's `phase: 'ai'`. Whatever escapes leaves as `AiReadError('store_failed')`. */
  readAi(id: string): Promise<ReadJobStatus>;
  /** Ask again for AI-PENDING items whose lease lapsed; give up on the exhausted. Never reads. */
  sweep(): Promise<SweepSummary>;
  gateOf(record: R, at: Date): Promise<AiGateOutcome>;
}

/** A terminal write's result as the read's end. */
export function endedOf(result: AiEndResult, outcome: { status: 'DONE' | 'FAILED' | 'SKIPPED' }, code: string | undefined): AiEnded {
  if (result.kind === 'saved') return { status: outcome.status === 'FAILED' ? 'failed' : outcome.status === 'SKIPPED' ? 'skipped' : 'done', code };
  if (result.kind === 'skipped') return { status: 'skipped', code: result.reason };
  return { status: 'none', code };
}

/** The item as the model reads it: the OCR service's image, or a text PDF's text. Never decoded in the API. */
export async function aiContentOf(ocr: OcrClient, input: Pick<OcrReadInput, 'body' | 'contentType' | 'hint'>): Promise<AiContent> {
  let result;
  try {
    result = await ocr.read({ ...input, aiImage: 'only' });
  } catch (err) {
    throw new AiReadError('image', { retryable: !(err instanceof OcrReadError && err.terminal) });
  }
  if (result.pdfText?.trim()) return { kind: 'text', text: result.pdfText.slice(0, AI_MAX_PDF_TEXT) };
  if (result.aiImage) return { kind: 'image', image: result.aiImage };
  throw new AiReadError('image', { retryable: false });
}

export function createAiReadPhase<R extends AiReadItem>(options: AiReadPhaseOptions<R>): AiReadPhase<R> {
  const { store, dispatcher, logger, now, model, flagOn, port } = options;
  const idOf = (id: string) => ({ [port.idKey]: id });

  async function enqueue(id: string, attempt: number): Promise<boolean> {
    try {
      await dispatcher.enqueue(id, attempt, 'ai');
      return true;
    } catch {
      logger.warn({ ...idOf(id), phase: 'ai', code: 'read_enqueue_failed' }, `${port.noun} AI read not queued; the sweep will`);
      return false;
    }
  }

  async function gateOf(record: R, at: Date): Promise<AiGateOutcome> {
    const organization = await store.organizations.getById(record.organizationId);
    if (!organization) return { ok: false, reason: 'profile_gone' };
    const verdict = receiptAiGate(await loadReceiptAiGate(store, { organization, uploaderUserId: record.uploadedByUserId }, at, flagOn));
    return verdict.ok ? { ok: true, organization } : { ...verdict, organization };
  }

  /** MUT-1647: the limit refused this item: say so once per payer per window, and mark the receipt skipped for it. */
  async function limitReached(organization: Organization | undefined, window: AiLimitWindow | undefined, at: Date): Promise<void> {
    if (organization && window) await noteAiLimitReached({ store, events: options.limitEvents }, { organization, window, now: at });
  }

  async function afterOcr(record: R): Promise<boolean> {
    if (!flagOn || !port.askable(record) || (record.aiReadStatus ?? 'NONE') !== 'NONE' || !port.needsAi(record)) return false;
    try {
      const at = now();
      // Not opted in, no plan with AI reads or past the cap: nothing is sent. Past the cap a receipt is marked SKIPPED `cap`
      // (MUT-1647) so the review can say so; the rest are left untouched.
      const gate = await gateOf(record, at);
      if (!gate.ok) {
        if (gate.reason === 'cap') {
          await limitReached(gate.organization, gate.window, at);
          const marked = port.marksLimit ? await port.markAiPending(record.id, at) : null;
          if (marked) await port.endAiRead(marked, { status: 'SKIPPED', failReason: 'cap' });
        }
        return false;
      }
      const marked = await port.markAiPending(record.id, at);
      if (!marked) return false;
      await enqueue(record.id, marked.aiReadAttempts ?? 0);
      return true;
    } catch {
      logger.warn({ ...idOf(record.id), phase: 'ai', code: 'ai_request_failed' }, `${port.noun} AI read not asked for`);
      return false;
    }
  }

  async function request(id: string, at: Date): Promise<boolean> {
    const marked = await aiScrubbed('store_failed', () => port.markAiPending(id, at));
    if (!marked) return false;
    await enqueue(id, marked.aiReadAttempts ?? 0);
    return true;
  }

  /** Haiku, then Sonnet only for a fill field still empty after Haiku. Null when neither answered with the tool. */
  async function readModels(record: R, content: AiContent, input: AiModelInput): Promise<{ read: AiRead | null; model: string }> {
    // Whatever a model throws leaves as a code (an adapter's error may quote the request, which is the document).
    const ask = (tier: AiTier) => model.read({ content, ...input, tier }).catch((err: unknown) => Promise.reject(aiErrorOf(err)));
    const primary = await ask('primary');
    if (!port.missesAfter(record, primary)) return { read: primary, model: model.describe('primary').model };
    const escalation = await ask('escalation');
    const used = model.describe('escalation').model;
    if (!primary) return { read: escalation, model: used };
    if (!escalation) return { read: primary, model: used };
    const categoryId = primary.categoryId ?? escalation.categoryId;
    return { read: { ...primary, suggestion: fillAbsent(primary.suggestion, escalation.suggestion).merged, ...(categoryId ? { categoryId } : {}) }, model: used };
  }

  async function end(record: R, outcome: AiEndOutcome, code: string | undefined): Promise<AiEnded> {
    return endedOf(await aiScrubbed('store_failed', () => port.endAiRead(record, outcome)), outcome, code);
  }

  async function readClaimed(record: R, at: Date): Promise<AiEnded> {
    const skip = (code: AiSkipCode | 'profile_gone') => end(record, { status: 'SKIPPED', failReason: code }, code);
    const closed = port.closed(record);
    if (closed) return end(record, { status: 'SKIPPED' }, closed);
    const attempts = record.aiReadAttempts ?? 1;
    // One more claim than the limit allows (a Cloud Tasks retry after both tries).
    if (attempts > MAX_AI_READ_ATTEMPTS) return end(record, { status: 'FAILED', failReason: 'exhausted' }, 'exhausted');
    if (record.uploadedByUserId === null) return skip('uploader_gone');
    // Consent may have been withdrawn, the plan changed or the cap reached since it was asked for: nothing is sent.
    const gate = await gateOf(record, at);
    if (!gate.ok) {
      if (gate.reason === 'cap') await limitReached(gate.organization, gate.window, at);
      return skip(gate.reason);
    }
    if (!port.needsAi(record)) return skip('complete');
    const counted = await aiScrubbed('store_failed', () => meterAiReadIn(store, { organization: gate.organization, receiptId: record.id, detail: port.meterDetail(record) }, at));
    // 'duplicate': counted on an earlier attempt of this same read.
    if (counted.result === 'cap') {
      await limitReached(gate.organization, counted.window, at);
      return skip('cap');
    }

    let used: string | null = null;
    try {
      const content = await port.content(record);
      const input = await aiScrubbed('store_failed', () => port.modelInput(record, gate.organization));
      const { read, model: last } = await readModels(record, content, input);
      used = last;
      // Both models answered without the tool (a refusal): nothing to merge, and nothing a retry would change.
      if (!read) throw new AiReadError('model', { retryable: false });
      return { ...(await port.save(record, read)), model: used };
    } catch (err) {
      const failure = err instanceof AiReadError ? err : new AiReadError('store_failed');
      if (failure.retryable && attempts < MAX_AI_READ_ATTEMPTS) {
        await aiScrubbed('store_failed', () => port.releaseAiRead(record.id));
        return { status: 'retry', code: failure.code, model: used };
      }
      return { ...(await end(record, { status: 'FAILED', failReason: failure.code }, failure.code)), model: used };
    }
  }

  function readAi(id: string): Promise<ReadJobStatus> {
    return aiScrubbed('store_failed', () => readAiUnscrubbed(id));
  }

  async function readAiUnscrubbed(id: string): Promise<ReadJobStatus> {
    const started = Date.now();
    const at = now();
    const claim = await port.claimAiRead(id, at, AI_READ_LEASE_MS);
    if (claim.kind !== 'claimed') {
      logger.info({ ...idOf(id), phase: 'ai', status: claim.kind }, `${port.noun} AI read not claimed`);
      return claim.kind;
    }
    // MUT-2860: `onEnded` inside too: it is where the read's event leaves.
    const ended = await silentFor(claim.record.organizationId, async () => {
      const result = await readClaimed(claim.record, at);
      if (result.status !== 'none') options.onEnded?.(result);
      return result;
    });
    logger.info(
      { ...idOf(id), phase: 'ai', status: ended.status, attempts: claim.record.aiReadAttempts ?? 1, durationMs: Date.now() - started, code: ended.code, model: ended.model, filled: ended.filled, recheck: ended.recheck },
      `${port.noun} AI read`,
    );
    return ended.status;
  }

  function sweep(): Promise<SweepSummary> {
    return aiScrubbed('store_failed', sweepUnscrubbed);
  }

  async function sweepUnscrubbed(): Promise<SweepSummary> {
    const at = now();
    const summary: SweepSummary = { enqueued: 0, failed: 0, enqueueErrors: 0 };
    for (const record of await port.listAiPendingForSweep(at, AI_SWEEP_BATCH)) {
      if ((record.aiReadAttempts ?? 0) >= MAX_AI_READ_ATTEMPTS) {
        if ((await aiScrubbed('store_failed', () => port.endAiRead(record, { status: 'FAILED', failReason: 'exhausted' }))).kind === 'saved') summary.failed += 1;
      } else if (await enqueue(record.id, record.aiReadAttempts ?? 0)) summary.enqueued += 1;
      else summary.enqueueErrors += 1;
    }
    logger.info({ phase: 'ai', ...summary }, `${port.noun} AI read sweep`);
    return summary;
  }

  return { afterOcr, request, readAi, sweep, gateOf };
}
