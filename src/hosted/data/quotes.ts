import type { IssuedDocType, IssuingRules, Schemas } from '../api/client';
import type { Line } from '../components/IssueDocumentDrawer';
import { carriedRate } from './ownTax';

/**
 * MUT-1975 (ADR-627, option A): the portal's quote rules, pure. A quote is one more type in the issue drawer; converting
 * it opens the same drawer from `GET /v1/issued-documents/{id}/convert-start`. What it converts into comes from the
 * rules (`dealerTypes[].quoteTargets`), never a list of our own.
 */
export const QUOTE_VALID_DAYS = 30;
/** The server refuses a valid-until more than a year after the quote's date (VALID_UNTIL_INVALID). */
const QUOTE_VALID_MAX_DAYS = 365;
/** The outcome's note, as the server keeps it (N7: never printed). */
export const QUOTE_NOTE_MAX = 300;

export type QuoteShare = Schemas['QuoteShare'];
export type ShareMode = QuoteShare['mode'];
export type QuoteOutcome = 'NEGOTIATED' | 'COUNTER_OFFER';
export interface ShareInput {
  mode: ShareMode;
  percent: string;
  amount: string;
}

/** What the convert drawer knows of the quote it converts (from the quote's page). */
export interface QuoteSource {
  id: string;
  displayNumber: string;
  documentDate: string;
  expired: boolean;
  /** Live conversions before this one: the analytics `quote_conversion_index`. */
  liveConversions: number;
  /** What remains, in the quote's currency. */
  remaining: string;
}

/** The preview's answer for a conversion. */
export type PreviewFromQuote = NonNullable<Schemas['IssuedDocumentPreview']['fromQuote']>;

/** MUT-2214 (MUT-2010): the server sends `quote_accept` while QUOTE_ACCEPT is on (and quotes with it). */
export const quoteAcceptOn = (features: readonly string[] | undefined): boolean => features?.includes('quote_accept') === true;

export const quotesOn = (features: readonly string[] | undefined): boolean => features?.includes('quotes') === true;

const dealerOf = (rules: IssuingRules | undefined | null, dealerType: string | undefined) => rules?.rules?.dealerTypes.find((d) => d.value === dealerType);

/** What a quote of this business type converts into, in the order offered (empty while quotes are off). */
export const quoteTargetsOf = (rules: IssuingRules | undefined | null, dealerType: string | undefined): IssuedDocType[] => [...(dealerOf(rules, dealerType)?.quoteTargets ?? [])];

/** This business type issues quotes (the rules list QUOTE only while the feature is on). */
export const quoteIssuable = (rules: IssuingRules | undefined | null, dealerType: string | undefined): boolean => dealerOf(rules, dealerType)?.issues.includes('QUOTE') ?? false;

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
const nonZero = (value: string) => /[1-9]/.test(value);

/** A decimal typed by the person, padded to the currency's digits; null when it is not one. */
function decimalOf(value: string, digits: number): string | null {
  const v = value.trim();
  if (!new RegExp(`^\\d{1,13}(\\.\\d{1,${digits}})?$`).test(v)) return null;
  const [whole, fraction = ''] = v.split('.');
  return `${whole}.${fraction.padEnd(digits, '0')}`;
}

/** The share the person chose (N8): All, a percent above 0 and at most 100 (2 decimals), or an amount above 0; null while invalid. */
export function shareOf(input: ShareInput, digits = 2): QuoteShare | null {
  if (input.mode === 'FULL') return { mode: 'FULL' };
  if (input.mode === 'PERCENT') {
    const percent = input.percent.trim();
    if (!PERCENT.test(percent) || !nonZero(percent)) return null;
    const [whole, fraction = ''] = percent.split('.');
    const over = BigInt(whole!) > 100n || (BigInt(whole!) === 100n && nonZero(fraction));
    return over ? null : { mode: 'PERCENT', percent };
  }
  const amount = decimalOf(input.amount, digits);
  return amount && nonZero(amount) ? { mode: 'AMOUNT', amount } : null;
}

/** A calendar date `days` later (YYYY-MM-DD in, YYYY-MM-DD out; no zone can move it). */
export function addDays(isoDate: string, days: number): string {
  // Not an amount: a calendar date's parts.
  // eslint-disable-next-line no-restricted-syntax
  const [y, m, d] = isoDate.split('-').map((part) => Number.parseInt(part, 10));
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** The server's VALID_UNTIL_INVALID rule: not before the quote's date, at most 365 days after it. */
export function validUntilError(documentDate: string, validUntil: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) return true;
  const days = daysBetween(documentDate, validUntil);
  return days < 0 || days > QUOTE_VALID_MAX_DAYS;
}

/** `valid_days` (contract 2.161.0). */
export function validDaysBucket(documentDate: string, validUntil: string): 'under_15' | 'from_15_to_30' | 'from_31_to_60' | 'over_60' {
  const days = daysBetween(documentDate, validUntil);
  return days < 15 ? 'under_15' : days <= 30 ? 'from_15_to_30' : days <= 60 ? 'from_31_to_60' : 'over_60';
}

/** `quote_age` (contract 2.161.0): days from the quote's date to the conversion's. */
export function quoteAgeBucket(quoteDate: string, documentDate: string): 'same_day' | 'under_7' | 'from_7_to_30' | 'over_30' {
  const days = daysBetween(quoteDate, documentDate);
  return days <= 0 ? 'same_day' : days < 7 ? 'under_7' : days <= 30 ? 'from_7_to_30' : 'over_30';
}

/** `quote_delta_pct`: the preview's one-decimal percent as an integer, clamped to ±100 (never an amount). */
export function deltaPctOf(deltaPercent: string): number {
  // A percent string from the server, not money.
  // eslint-disable-next-line no-restricted-syntax
  const value = Number.parseFloat(deltaPercent);
  if (!Number.isFinite(value)) return 0;
  return Math.max(-100, Math.min(100, Math.round(value))) || 0;
}

const isZero = (amount: string) => !nonZero(amount);

/** `document_issued`'s conversion properties: buckets and codes only, never the note, a number or an amount. */
export function conversionProps(source: QuoteSource, mode: ShareMode, preview: PreviewFromQuote, outcome: QuoteOutcome | null, documentDate: string) {
  return {
    from_quote: true,
    quote_share: mode.toLowerCase(),
    quote_amended: preview.amended,
    quote_outcome: preview.amended && outcome ? outcome.toLowerCase() : 'as_quoted',
    quote_delta_pct: deltaPctOf(preview.deltaPercent),
    quote_remaining_after: isZero(preview.remainingAfter) ? 'none' : 'some',
    quote_conversion_index: source.liveConversions === 0 ? 'first' : 'later',
    quote_age: quoteAgeBucket(source.documentDate, documentDate),
    quote_expired: source.expired,
  };
}

/** The convert start's lines as the drawer edits them: a zero discount is an empty field; each line keeps its VAT flags. */
export function startLinesOf(start: Schemas['QuoteConvertStart']): Line[] {
  return start.lines.map((l) => ({
    description: l.description,
    kind: l.kind,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discount: isZero(l.discount) ? '' : l.discount,
    pricesIncludeVat: l.pricesIncludeVat,
    ...(l.vatExempt ? { vatExempt: true } : {}),
    ...carriedRate(l.taxRateBasisPoints),
  }));
}

const minorOf = (amount: string) => BigInt(amount.replace('.', ''));

/** How a conversion's share reads: the percent chosen, 100% for the whole of an untouched quote, else the amount it covers. */
export function shareText(c: { mode: ShareMode; percent: string | null; covers: string }, quoted: string): { percent: string } | { amount: string } {
  if (c.mode === 'PERCENT' && c.percent) return { percent: c.percent };
  if (c.mode === 'FULL' && minorOf(c.covers) === minorOf(quoted)) return { percent: '100' };
  return { amount: c.covers };
}

/** The issued total against the share, in whole percent ("−3%", "+10%"); null when it rounds to no change. */
export function conversionDelta(covers: string, issued: string): string | null {
  const base = minorOf(covers);
  if (base === 0n) return null;
  const diff = minorOf(issued) - base;
  const magnitude = ((diff < 0n ? -diff : diff) * 100n + base / 2n) / base;
  if (magnitude === 0n) return null;
  return `${diff < 0n ? '\u2212' : '+'}${magnitude}%`;
}
