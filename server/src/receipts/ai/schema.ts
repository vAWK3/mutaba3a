import { z } from 'zod';
import { currencyExponent, isSupportedCurrency } from '../../money.js';
import type { ReceiptSuggestion, SuggestedField } from '../../repositories/ports.js';
import { toMinor } from '../extract/amounts.js';
import { isConfident, round2 } from '../extract/confidence.js';
import { dateWindow } from '../extract/dates.js';

/**
 * MUT-1009: the AI's one tool, `record_receipt`, and how its answer becomes suggestion fields. The model is forced to
 * call it, and its input is read field by field: a field that is malformed, out of range, or under the reader's
 * confidence floor (MIN_FIELD_CONFIDENCE, as OCR's) is dropped on its own, and the rest still count. Nothing here
 * logs or throws with a value in it.
 */

export const RECORD_RECEIPT_TOOL = 'record_receipt';

const CONFIDENCE_KEYS = ['date', 'total', 'currency', 'vat', 'vatRateBasisPoints', 'vendorName', 'categoryId', 'time', 'documentNumber', 'orderNumber', 'paymentNumber', 'documentKind'] as const;

/** The tool's JSON Schema, as the model sees it. Every field optional: an empty one is better than a guess. */
export const RECORD_RECEIPT_INPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    date: { type: 'string', description: 'The purchase date printed on the receipt, YYYY-MM-DD. Omit if not printed or unclear.' },
    total: { type: 'string', description: 'The grand total paid, VAT included, as printed: digits and a decimal point, no currency sign or thousands separators (e.g. "1234.50"). Not a subtotal, net or pre-VAT line. Omit if unclear.' },
    currency: { type: 'string', description: 'ISO 4217 code of the total (ILS, USD, EUR, JOD, GBP…). Omit if the receipt does not show it.' },
    vat: { type: 'string', description: 'The VAT amount included in the total, same format as total. Omit if not printed.' },
    vatRateBasisPoints: { type: 'integer', minimum: 0, maximum: 10000, description: 'The VAT rate in basis points (18% = 1800). Omit if not printed.' },
    vendorName: { type: 'string', description: 'The business that issued the receipt, as its name is printed (not the buyer, not an item). Omit if unclear.' },
    time: { type: 'string', description: 'The time printed beside the purchase date, 24-hour HH:MM (convert am/pm). Omit if no time is printed next to the date, and never take opening hours, durations or phone numbers for it.' },
    documentNumber: { type: 'string', description: "The receipt's or invoice's own number as printed beside its label (מס' קבלה, מספר חשבונית, رقم الفاتورة, Receipt No., Invoice #), letters and digits only. Not the allocation number, the business registration number, a customer number or a phone. Omit if unclear." },
    orderNumber: { type: 'string', description: "The order or booking number as printed beside its label (מספר הזמנה, رقم الطلب, Order No., Booking reference), letters and digits only. Not the document's own number, a customer or account number or a phone. Omit if none is printed or unclear." },
    paymentNumber: { type: 'string', description: "The number of this payment as printed beside its label (מספר אישור, אסמכתא, رقم التأكيد, رقم العملية, Confirmation No., Transaction ID, voucher number), letters and digits only. Not a card, terminal, account, meter or customer number, and not the document's own number. Omit if none is printed or unclear." },
    documentKind: { type: 'string', enum: ['RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE'], description: "What kind of document it is, from its printed title: RECEIPT (קבלה, إيصال), BILL (חשבונית עסקה, proforma: a request to pay, not proof of payment), TAX_INVOICE (חשבונית מס), TAX_INVOICE_RECEIPT (חשבונית מס קבלה), CARD_SLIP (a card terminal's slip), CREDIT_NOTE (חשבונית זיכוי, إشعار دائن, credit note: a supplier's credit, never a purchase). Omit if the title does not say." },
    categoryId: { type: 'string', description: 'The id of the best matching category from the list given, if one clearly fits. Omit otherwise.' },
    confidence: {
      type: 'object',
      additionalProperties: false,
      description: 'For each field you filled, how sure you are it is right, from 0 to 1.',
      properties: Object.fromEntries(CONFIDENCE_KEYS.map((key) => [key, { type: 'number', minimum: 0, maximum: 1 }])),
    },
  },
} as const;

export const PICK_CATEGORY_TOOL = 'pick_category';

/** MUT-1010: the text-only pick's tool. */
export const PICK_CATEGORY_INPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    categoryId: { type: 'string', description: 'The id of the one category from the list that clearly fits this receipt. Omit if none clearly fits.' },
    confidence: { type: 'number', minimum: 0, maximum: 1, description: 'How sure you are, from 0 to 1.' },
  },
} as const;

export interface AiRead {
  /** Fields with source `ai`, under the model's reader version. */
  suggestion: ReceiptSuggestion;
  /** A category id from the profile's list (MUT-1010 decides whether to use it; never merged here). */
  categoryId?: SuggestedField<string> | undefined;
}

export interface AiParseContext {
  readerVersion: string;
  /** The upload day: a date outside the receipt window (two years back, a day ahead) is a misread, as for OCR. */
  receivedOn: string;
  /** The stored currency, which reads an AI total that names none. */
  fallbackCurrency: string | null;
  /** The profile's live category ids the prompt listed. */
  categoryIds: ReadonlySet<string>;
}

const DECIMAL = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? (Number.isFinite(v) && v >= 0 ? String(v) : '') : v.trim().replace(/,/g, '')))
  .pipe(z.string().regex(/^\d{1,13}(\.\d{1,3})?$/));
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d);
const CODE = z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z]{3}$/));
/** MUT-2240: control and bidi-format characters (C0/C1, zero-width, LRE..RLO, LRI..PDI, BOM) never reach a suggested name. */
// eslint-disable-next-line no-control-regex
const HIDDEN_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const VENDOR = z.string().transform((v) => v.replace(HIDDEN_CHARACTERS, ' ').replace(/\s+/g, ' ')).pipe(z.string().trim().min(1).max(200));
const TIME = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const DOCUMENT_NUMBER = z.string().trim().min(2).max(40).regex(/^(?=.*\d)[\p{L}\p{N}\-/_.]+$/u);
const KIND = z.enum(['RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE']);
const RATE = z.number().int().min(0).max(10_000);
const UUID = z.string().uuid();
const CONFIDENCE = z.number().min(0).max(1);

function pick<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The tool's input as suggestion fields. Null only when the input is not an object at all (the caller's `invalid`).
 * Money is minor units of the currency it is in: the AI's currency, else the stored one, else two decimals (as OCR).
 */
export function parseRecordReceipt(raw: unknown, ctx: AiParseContext): AiRead | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const confidences = (input.confidence !== null && typeof input.confidence === 'object' ? input.confidence : {}) as Record<string, unknown>;
  const sure = <T>(key: (typeof CONFIDENCE_KEYS)[number], value: T | undefined): SuggestedField<T> | undefined => {
    const confidence = pick(CONFIDENCE, confidences[key]);
    if (value === undefined || confidence === undefined || !isConfident(confidence)) return undefined;
    return { value, source: 'ai', confidence: round2(confidence) };
  };

  const fields: Record<string, unknown> = { readerVersion: ctx.readerVersion };
  const window = dateWindow(ctx.receivedOn);
  const date = pick(DATE, input.date);
  fields.date = sure('date', date !== undefined && (!window || (date >= window.from && date <= window.to)) ? date : undefined);
  fields.vendorName = sure('vendorName', pick(VENDOR, input.vendorName));
  // MUT-1059: a time only beside a date that was read, and the document's own number.
  fields.time = fields.date ? sure('time', pick(TIME, input.time)) : undefined;
  fields.documentNumber = sure('documentNumber', pick(DOCUMENT_NUMBER, input.documentNumber));
  // MUT-2764: the numbers that tell one payment from another.
  fields.orderNumber = sure('orderNumber', pick(DOCUMENT_NUMBER, input.orderNumber));
  fields.paymentNumber = sure('paymentNumber', pick(DOCUMENT_NUMBER, input.paymentNumber));
  // MUT-1421: the same closed set as the OCR reader's title reading.
  fields.documentKind = sure('documentKind', pick(KIND, input.documentKind));

  const code = pick(CODE, input.currency);
  const supported = code !== undefined && isSupportedCurrency(code) ? code : undefined;
  const currency = sure('currency', supported);
  fields.currency = currency;
  if (code !== undefined && supported === undefined) fields.unsupportedCurrency = sure('currency', code);
  // The scale: the AI's own supported currency (when it is sure of it), else the stored one, else none (two decimals).
  // A currency it named but isn't sure of, other than the stored one, leaves the amounts' scale unknown: no amounts.
  const fallback = ctx.fallbackCurrency && isSupportedCurrency(ctx.fallbackCurrency) ? ctx.fallbackCurrency : null;
  const unsureOther = code !== undefined && currency === undefined && fields.unsupportedCurrency === undefined && code !== fallback;
  const scaleCode = currency?.value ?? (code === undefined || code === fallback ? fallback : null);
  const exponent = scaleCode && isSupportedCurrency(scaleCode) ? currencyExponent(scaleCode) : null;
  const minor = (value: unknown) => {
    const decimal = unsureOther ? undefined : pick(DECIMAL, value);
    return decimal === undefined ? undefined : (toMinor(decimal, exponent)?.toString() ?? undefined);
  };
  const total = sure('total', minor(input.total));
  fields.totalMinor = total;
  const vat = sure('vat', minor(input.vat));
  fields.vatMinor = vat && total && BigInt(vat.value) < BigInt(total.value) ? vat : undefined;
  fields.vatRateBasisPoints = sure('vatRateBasisPoints', pick(RATE, input.vatRateBasisPoints));

  const categoryId = pick(UUID, input.categoryId);
  const category = sure('categoryId', categoryId !== undefined && ctx.categoryIds.has(categoryId) ? categoryId : undefined);
  const suggestion = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as unknown as ReceiptSuggestion;
  return { suggestion, ...(category ? { categoryId: category } : {}) };
}

/** MUT-1010: the pick as a suggestion field: an id the prompt listed, with a confidence at or over the floor; else null. */
export function parsePickCategory(raw: unknown, categoryIds: ReadonlySet<string>): SuggestedField<string> | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const id = pick(UUID, input.categoryId);
  const confidence = pick(CONFIDENCE, input.confidence);
  if (id === undefined || confidence === undefined || !categoryIds.has(id) || !isConfident(confidence)) return null;
  return { value: id, source: 'ai', confidence: round2(confidence) };
}
