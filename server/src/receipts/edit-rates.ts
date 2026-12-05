import type { AiRecheck, ApprovedReceiptFields, ReceiptEditRates, ReceiptFieldEditRates, ReceiptSuggestion, SuggestionSource } from '../repositories/ports.js';

/** MUT-1009: every source a suggested field can name, so each has its rates (zero when unused). */
export const SUGGESTION_SOURCES: readonly SuggestionSource[] = ['qr', 'pdf-text', 'ocr', 'vendor', 'ai', 'fingerprint', 'rules'];

export interface EditRateRow {
  suggested: ReceiptSuggestion | null;
  approved: ApprovedReceiptFields;
  /** MUT-1009: the AI's totals re-check, when one ran. */
  aiRecheck?: AiRecheck | null;
}

/**
 * MUT-255: the receipt-scanning epic's success measure (MUT-252: at least 70% of approved receipts need no edit to
 * amount or date), from what each approval stored. Pure, so the memory and Prisma stores count the same way. A field
 * the reader didn't suggest is not counted for that field. The amount counts as edited when the approved amount or
 * currency differs from what was suggested (a currency the reader didn't suggest isn't compared).
 *
 * MUT-1009: the same rates split by the source of each suggested field (ocr, ai…), and the totals re-check's outcomes:
 * how often an AI total that replaced OCR's, or an OCR total the AI agreed with, was then changed by the person.
 */
export function editRatesOf(rows: ReadonlyArray<EditRateRow>): ReceiptEditRates {
  const rates: ReceiptEditRates = {
    approved: rows.length,
    fields: fieldRates(),
    amountAndDate: { suggested: 0, unedited: 0 },
    bySource: Object.fromEntries(SUGGESTION_SOURCES.map((source) => [source, fieldRates()])) as Record<SuggestionSource, ReceiptFieldEditRates>,
    recheck: { replaced: zero(), agreed: zero(), aiEmpty: 0 },
  };
  for (const { suggested: s, approved: a, aiRecheck } of rows) {
    if (!s) continue;
    const dateEdited = s.date ? s.date.value !== a.occurredOn : null;
    const currencyEdited = s.currency ? s.currency.value !== a.currency : null;
    const amountEdited = s.totalMinor ? s.totalMinor.value !== a.amountMinor || currencyEdited === true : null;
    const vendorEdited = s.vendorName ? s.vendorName.value !== (a.vendor ?? '') : null;
    count(rates.fields.date, dateEdited);
    count(rates.fields.amount, amountEdited);
    count(rates.fields.currency, currencyEdited);
    count(rates.fields.vendor, vendorEdited);
    countBySource(rates, s, { date: dateEdited, amount: amountEdited, currency: currencyEdited, vendor: vendorEdited });
    if (dateEdited !== null && amountEdited !== null) {
      rates.amountAndDate.suggested += 1;
      if (!dateEdited && !amountEdited) rates.amountAndDate.unedited += 1;
    }
    if (aiRecheck?.outcome === 'ai_empty') rates.recheck.aiEmpty += 1;
    else if (aiRecheck) count(rates.recheck[aiRecheck.outcome], amountEdited ?? false);
  }
  return rates;
}

type Edits = Record<keyof ReceiptFieldEditRates, boolean | null>;

/** A source this build doesn't know (a newer reader's) is left out of the split, never a crash. */
function countBySource(rates: ReceiptEditRates, s: ReceiptSuggestion, edits: Edits): void {
  const at = (source: SuggestionSource | undefined) => (source && Object.hasOwn(rates.bySource, source) ? rates.bySource[source] : undefined);
  const pairs: Array<[ReceiptFieldEditRates | undefined, keyof ReceiptFieldEditRates]> = [
    [at(s.date?.source), 'date'],
    [at(s.totalMinor?.source), 'amount'],
    [at(s.currency?.source), 'currency'],
    [at(s.vendorName?.source), 'vendor'],
  ];
  for (const [bucket, field] of pairs) if (bucket) count(bucket[field], edits[field]);
}

function fieldRates(): ReceiptFieldEditRates {
  return { date: zero(), amount: zero(), currency: zero(), vendor: zero() };
}

function zero() {
  return { suggested: 0, edited: 0 };
}

function count(rate: { suggested: number; edited: number }, edited: boolean | null): void {
  if (edited === null) return;
  rate.suggested += 1;
  if (edited) rate.edited += 1;
}
