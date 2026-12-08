import { todayFor } from '../../agreements/compose.js';
import type { AttachmentStorage } from '../../attachments/storage.js';
import type { Logger } from '../../logger.js';
import { aiContentOf, createAiReadPhase, endedOf, type AiEnded, type AiReadPort } from '../../receipts/ai/ai-phase.js';
import { AiReadError, aiScrubbed, type ReceiptAiModel } from '../../receipts/ai/model.js';
import type { AiRead } from '../../receipts/ai/schema.js';
import type { OcrClient } from '../../receipts/ocr-client.js';
import type { ReadDispatcher } from '../../receipts/reading/dispatcher.js';
import type { ReadJobStatus, SweepSummary } from '../../receipts/reading/reader.js';
import type { IncomeInvoiceRecord, JsonObject, LedgerStore, ReceiptSuggestion, SuggestedField } from '../../repositories/ports.js';
import { vatPackFor } from '../../vat-periods/pack.js';
import { effectiveFieldsOf, type EditableField } from '../fields.js';
import { standardVatRates } from './read-issued-invoice.js';

/**
 * MUT-507 slice 6 (ADR-371): the inbox's AI fallback, the receipts' AI reader (receipts/ai/ai-phase.ts) over an inbox
 * item. After the OCR read of an item the business issued, when its number, date or total is still empty (and no person
 * corrected it), an opted-in uploader on a paid plan with room under the AI-read cap gets one AI read of it: the same
 * gate, the same meter (one AI_READ per item, ever), the same image from the OCR service, Haiku then Sonnet. What it read
 * fills only the empty fields of `read`, never a field the person corrected, and the suggestion is computed again.
 *
 * The receipt tool (`record_receipt`) carries every field an invoice needs but who was billed, so the prompt is the
 * receipts' one and the billed-to name stays OCR's. The vendor it reads is the business itself: never mapped.
 */

/** The fields whose absence sends an inbox item to the AI. */
export const INVOICE_AI_FILL_FIELDS = ['number', 'documentDate', 'grossMinor'] as const satisfies readonly EditableField[];

/** The money group: filled from the AI together, in one currency, and only where no person corrected any of it. */
const MONEY_FIELDS = ['currency', 'grossMinor', 'vatMinor', 'netMinor', 'vatRateBasisPoints'] as const satisfies readonly EditableField[];
/** The receipt tool's fields, as the inbox item's (net is derived; the vendor is this business, never mapped). */
const TEXT_MAP = [
  ['number', 'documentNumber'],
  ['documentDate', 'date'],
] as const;
const MONEY_MAP = [
  ['currency', 'currency'],
  ['grossMinor', 'totalMinor'],
  ['vatMinor', 'vatMinor'],
  ['vatRateBasisPoints', 'vatRateBasisPoints'],
] as const;

type Fields = Record<string, unknown>;
type Field = SuggestedField<string> | SuggestedField<number>;

const editedHas = (edited: JsonObject | null | undefined, field: string): boolean => edited != null && Object.hasOwn(edited, field);
const isEmpty = (read: Fields, field: string): boolean => read[field] == null;

/**
 * Whether a fill field is empty in what was read and the AI may fill it: the person did not correct it (a cleared field
 * is theirs too), and for the total, corrected none of the money group (which keeps the AI out of it, `moneyFills`).
 */
export function invoiceNeedsAi(record: Pick<IncomeInvoiceRecord, 'read' | 'edited'>): boolean {
  const read = (record.read ?? {}) as Fields;
  const moneyEdited = MONEY_FIELDS.some((field) => editedHas(record.edited, field));
  return INVOICE_AI_FILL_FIELDS.some((field) => isEmpty(read, field) && !editedHas(record.edited, field) && !(moneyEdited && (MONEY_FIELDS as readonly string[]).includes(field)));
}

/**
 * Whether the AI's money may join what was read: no person corrected any of it, the AI named no currency the API does
 * not take, and either nothing of the group was read (taken whole) or the currencies agree (an AI total that names none
 * was read in the stored currency, which the model was given). A read amount without a currency takes nothing.
 */
function moneyFills(read: Fields, edited: JsonObject | null, ai: ReceiptSuggestion): boolean {
  if (MONEY_FIELDS.some((field) => editedHas(edited, field)) || ai.unsupportedCurrency) return false;
  if (MONEY_FIELDS.every((field) => isEmpty(read, field))) return true;
  const stored = (read.currency as Field | null | undefined)?.value;
  return stored !== undefined && (ai.currency === undefined || ai.currency.value === stored);
}

const amountOf = (read: Fields, field: string): bigint | null => {
  const value = (read[field] as Field | null | undefined)?.value;
  return typeof value === 'string' && /^\d+$/.test(value) ? BigInt(value) : null;
};

/** The net from the gross and the VAT when it was not read (the reader's own rule: `net + vat = gross`). */
function derivedNet(read: Fields): SuggestedField<string> | null {
  const gross = amountOf(read, 'grossMinor');
  const vat = amountOf(read, 'vatMinor');
  if (gross === null || vat === null || vat > gross) return null;
  const confidence = Math.min((read.grossMinor as Field).confidence, (read.vatMinor as Field).confidence);
  return { value: (gross - vat).toString(), source: 'ai', confidence };
}

/** The amounts agree: net + VAT = gross where all three are known, and VAT under gross. */
function consistent(read: Fields): boolean {
  const [net, vat, gross] = [amountOf(read, 'netMinor'), amountOf(read, 'vatMinor'), amountOf(read, 'grossMinor')];
  if (vat !== null && gross !== null && vat > gross) return false;
  return net === null || vat === null || gross === null || net + vat === gross;
}

/**
 * The AI's read on an inbox item's `read`, fill-absent: only fields empty in `read` and never corrected by the person
 * (`edited`). The money group fills together or not at all (see `moneyFills`, and `net + vat = gross` must still hold).
 * An AI VAT rate is flagged when it is neither 0 nor one of `standardRates`. Pure.
 */
export function mergeAiIntoReading(read: JsonObject | null, edited: JsonObject | null, ai: ReceiptSuggestion, standardRates: readonly number[]): { read: JsonObject; added: EditableField[] } {
  const base: Fields = { ...(read ?? {}) };
  const added: EditableField[] = [];
  const fill = (into: Fields, field: EditableField, value: Field | undefined): void => {
    if (value === undefined || !isEmpty(into, field) || editedHas(edited, field)) return;
    into[field] = value;
    added.push(field);
  };
  for (const [field, key] of TEXT_MAP) fill(base, field, ai[key]);

  if (moneyFills(base, edited, ai)) {
    const money: Fields = { ...base };
    const before = added.length;
    for (const [field, key] of MONEY_MAP) fill(money, field, ai[key]);
    if (added.length > before && isEmpty(money, 'netMinor') && !editedHas(edited, 'netMinor')) fill(money, 'netMinor', derivedNet(money) ?? undefined);
    if (consistent(money)) Object.assign(base, money);
    else added.splice(before);
  }

  if (added.includes('vatRateBasisPoints')) {
    const rate = (base.vatRateBasisPoints as SuggestedField<number>).value;
    base.rateUnusual = rate !== 0 && !standardRates.includes(rate);
  }
  if (added.length > 0) base.readerVersion = ai.readerVersion;
  return { read: base as JsonObject, added };
}

export interface InvoiceAiReader {
  afterOcr(record: IncomeInvoiceRecord): Promise<boolean>;
  readAi(invoiceId: string): Promise<ReadJobStatus>;
  sweep(): Promise<SweepSummary>;
}

export interface InvoiceAiReaderOptions {
  /** The unguarded store: the job acts for no principal. */
  store: LedgerStore;
  storage: AttachmentStorage;
  ocr: OcrClient;
  /** The inbox's own dispatcher: the AI phase is a task on the inbox's job route (`<id>-ai-<attempt>`). */
  dispatcher: ReadDispatcher;
  logger: Logger;
  now: () => Date;
  model: ReceiptAiModel;
  /** RECEIPT_AI. */
  flagOn: boolean;
  /** After an AI read wrote fields: the job computes and stores the suggestion again (it never fails the read). */
  saved?: (record: IncomeInvoiceRecord) => Promise<unknown>;
}

export function createInvoiceAiReader(options: InvoiceAiReaderOptions): InvoiceAiReader {
  const { store, storage, ocr, logger, now, model, flagOn } = options;
  const items = store.incomeInvoices;

  const closed = (record: IncomeInvoiceRecord): string | null => (record.status === 'TO_REVIEW' ? null : record.status.toLowerCase());

  async function endAiRead(record: IncomeInvoiceRecord, outcome: { status: 'FAILED'; failReason: string } | { status: 'SKIPPED'; failReason?: string | null }) {
    const result = await items.finishAiRead(record.id, outcome);
    if (result.kind === 'saved') return { kind: 'saved' as const };
    if (result.kind === 'skipped') return { kind: 'skipped' as const, reason: closed(result.record) ?? 'skipped' };
    return { kind: 'none' as const };
  }

  /** The profile's jurisdiction's standard VAT rates on the document's date, for the unusual-rate flag. */
  async function standardRatesOf(organizationId: string, documentDate: string | null): Promise<number[]> {
    const issuer = await store.issuing.getIssuer(organizationId);
    return standardVatRates(vatPackFor(issuer?.country ?? null), documentDate);
  }

  /** The AI's read merged onto the item as it is now (a person may have corrected a field meanwhile). */
  async function save(claimed: IncomeInvoiceRecord, ai: AiRead): Promise<AiEnded> {
    const current = (await aiScrubbed('store_failed', () => items.getById(claimed.organizationId, claimed.id))) ?? claimed;
    if (closed(current)) return endedOf(await aiScrubbed('store_failed', () => endAiRead(current, { status: 'SKIPPED' })), { status: 'SKIPPED' }, closed(current) ?? undefined);
    const documentDate = effectiveFieldsOf(current).documentDate ?? ai.suggestion.date?.value ?? null;
    const rates = await aiScrubbed('store_failed', () => standardRatesOf(current.organizationId, documentDate));
    const { read, added } = mergeAiIntoReading(current.read, current.edited, ai.suggestion, rates);
    const result = await aiScrubbed('store_failed', () => items.finishAiRead(current.id, { status: 'DONE', ...(added.length > 0 ? { read } : {}) }));
    if (result.kind === 'skipped') return { status: 'skipped', code: closed(result.record) ?? 'skipped' };
    if (result.kind !== 'saved') return { status: 'none' };
    if (added.length > 0) await options.saved?.(result.record);
    return { status: 'done', filled: added.length };
  }

  const port: AiReadPort<IncomeInvoiceRecord> = {
    noun: 'invoice',
    idKey: 'invoiceId',
    // A supplier's bill (billToYou) is moved to receipts, never income: the AI does not read it here.
    askable: (record) => record.status === 'TO_REVIEW' && record.readStatus === 'DONE' && !record.billToYou && record.storageKey !== '',
    closed,
    needsAi: invoiceNeedsAi,
    meterDetail: () => 'FILL',
    missesAfter: (record, read) => invoiceNeedsAi(read ? { read: mergeAiIntoReading(record.read, record.edited, read.suggestion, []).read, edited: record.edited } : record),
    async content(record) {
      const body = await aiScrubbed('image', () => storage.read(record.storageKey, record.objectGeneration));
      if (!body) throw new AiReadError('image', { retryable: false });
      return aiContentOf(ocr, { body, contentType: record.mimeType, hint: 'scanned' });
    },
    modelInput: async (record, organization) => ({ categories: [], receivedOn: todayFor(organization, record.createdAt), fallbackCurrency: effectiveFieldsOf(record).currency }),
    save,
    markAiPending: (id, at) => items.markAiPending(id, at),
    claimAiRead: (id, at, leaseMs) => items.claimAiRead(id, at, leaseMs),
    releaseAiRead: (id) => items.releaseAiRead(id),
    endAiRead,
    listAiPendingForSweep: (at, limit) => items.listAiPendingForSweep(at, limit),
  };

  const phase = createAiReadPhase({ store, dispatcher: options.dispatcher, logger, now, model, flagOn, port });
  return { afterOcr: phase.afterOcr, readAi: phase.readAi, sweep: phase.sweep };
}
