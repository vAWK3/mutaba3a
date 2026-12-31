import type { AiRecheck, ReceiptSuggestion } from '../../repositories/ports.js';
import { fillAbsent, MONEY_GROUP, type SuggestionField } from '../extract/merge.js';

/**
 * MUT-1009 (epic MUT-1006): when the AI reads a receipt, and how what it read joins what OCR read. Pure.
 *
 * The AI reads only when OCR left the date, the total or the vendor empty, or read the total below the re-check
 * threshold. It fills empty fields (`fillAbsent`, the one merge rule), and re-checks a low-confidence OCR total: a
 * different AI total replaces OCR's whole money group; the same total keeps OCR's with the higher confidence.
 */

/**
 * PROVISIONAL. The OCR total confidence under which the AI reads the total again. MUT-1007's spike (Friday 2026-12-04)
 * measures the lowest threshold that catches every known wrong-but-confident total on the 33 graded receipts; this is
 * the one place to change it.
 */
export const RECEIPT_AI_RECHECK_THRESHOLD = 0.85;

/** The fields whose absence sends a receipt to the AI. */
export const AI_FILL_FIELDS = ['date', 'totalMinor', 'vendorName'] as const satisfies readonly SuggestionField[];

/** The fields the AI may write. MUT-1010: the category too, which the reader checks is a live one of the profile before it merges. */
const AI_FIELDS: ReadonlySet<SuggestionField> = new Set(['date', 'totalMinor', 'currency', 'vatMinor', 'vatRateBasisPoints', 'vendorName', 'unsupportedCurrency', 'categoryId', 'time', 'documentNumber', 'orderNumber', 'paymentNumber', 'documentKind']);

/** Any of date, total or vendor absent. */
export function missesFillField(suggestion: ReceiptSuggestion | null | undefined): boolean {
  // MUT-1576: a transfer that is no spending is left as it is.
  return !suggestion?.transferNotSpent && AI_FILL_FIELDS.some((field) => !suggestion?.[field]);
}

/** OCR's own total, read under `threshold`: worth a second read. A total from a QR, a PDF's text or a vendor is not. */
export function lowConfidenceOcrTotal(suggestion: ReceiptSuggestion | null | undefined, threshold = RECEIPT_AI_RECHECK_THRESHOLD): boolean {
  const total = suggestion?.totalMinor;
  return total !== undefined && total.source === 'ocr' && total.confidence < threshold;
}

/** Whether the AI should read this receipt: a fill field missing, or an OCR total under the threshold. */
export function needsAi(suggestion: ReceiptSuggestion | null | undefined, threshold = RECEIPT_AI_RECHECK_THRESHOLD): boolean {
  return missesFillField(suggestion) || lowConfidenceOcrTotal(suggestion, threshold);
}

export interface AiMerge {
  merged: ReceiptSuggestion;
  /** Fields the AI wrote (filled, or replaced by the re-check). */
  added: SuggestionField[];
  /** The re-check, when the stored total was a low-confidence OCR one. */
  recheck: AiRecheck | null;
  /** Whether `merged` differs from the stored suggestion (an agreeing re-check only raises a confidence). */
  changed: boolean;
}

/**
 * Join the AI's read onto the stored suggestion. `ai` carries only fields with source `ai`. A stored total that is not
 * a low-confidence OCR one (the person's, a QR's, a PDF's, or a confident OCR one) is never touched; the caller makes
 * sure the receipt is still To review and unapproved.
 */
export function mergeAiRead(stored: ReceiptSuggestion | null, ai: ReceiptSuggestion, threshold = RECEIPT_AI_RECHECK_THRESHOLD): AiMerge {
  const incoming = aiFieldsOnly(ai);
  let base: ReceiptSuggestion = stored ?? { readerVersion: incoming.readerVersion };
  const added: SuggestionField[] = [];
  let recheck: AiRecheck | null = null;
  let changed = false;

  // An AI total without a currency is in the stored currency's minor units (schema.ts reads it so): it joins that group.
  const aligned: ReceiptSuggestion = !incoming.currency && !incoming.unsupportedCurrency && base.currency ? { ...incoming, currency: base.currency } : incoming;

  if (lowConfidenceOcrTotal(base, threshold)) {
    const ocrTotal = base.totalMinor!;
    const aiTotal = aligned.totalMinor;
    if (!aiTotal) {
      recheck = { ocrTotalMinor: ocrTotal.value, ocrConfidence: ocrTotal.confidence, aiTotalMinor: null, outcome: 'ai_empty' };
    } else if (aiTotal.value === ocrTotal.value && sameCurrency(base, aligned)) {
      recheck = { ocrTotalMinor: ocrTotal.value, ocrConfidence: ocrTotal.confidence, aiTotalMinor: aiTotal.value, outcome: 'agreed' };
      if (aiTotal.confidence > ocrTotal.confidence) {
        base = { ...base, totalMinor: { ...ocrTotal, confidence: aiTotal.confidence } };
        changed = true;
      }
    } else {
      recheck = { ocrTotalMinor: ocrTotal.value, ocrConfidence: ocrTotal.confidence, aiTotalMinor: aiTotal.value, outcome: 'replaced' };
      base = replaceMoneyGroup(base, aligned, added);
      changed = true;
    }
  }

  const filled = fillAbsent(base, aligned);
  added.push(...filled.added.filter((field) => !added.includes(field)));
  return { merged: filled.merged, added, recheck, changed: changed || filled.added.length > 0 };
}

function sameCurrency(a: ReceiptSuggestion, b: ReceiptSuggestion): boolean {
  return (a.currency?.value ?? null) === (b.currency?.value ?? null) && (a.unsupportedCurrency?.value ?? null) === (b.unsupportedCurrency?.value ?? null);
}

/** The stored money group (and any "unsupported currency" note) out, the AI's in, whole. */
function replaceMoneyGroup(base: ReceiptSuggestion, ai: ReceiptSuggestion, added: SuggestionField[]): ReceiptSuggestion {
  const next: Record<string, unknown> = { ...base, readerVersion: ai.readerVersion };
  for (const field of [...MONEY_GROUP, 'unsupportedCurrency'] as const) {
    delete next[field];
    if (ai[field] !== undefined) {
      next[field] = ai[field];
      // A currency kept from the stored group (aligned above) is not the AI's.
      if (ai[field]?.source === 'ai') added.push(field);
    }
  }
  return next as unknown as ReceiptSuggestion;
}

function aiFieldsOnly(ai: ReceiptSuggestion): ReceiptSuggestion {
  const out: Record<string, unknown> = { readerVersion: ai.readerVersion };
  for (const [field, value] of Object.entries(ai)) if (AI_FIELDS.has(field as SuggestionField) && value !== undefined) out[field] = value;
  return out as unknown as ReceiptSuggestion;
}
