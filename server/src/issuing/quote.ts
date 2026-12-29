/**
 * MUT-1975 (ADR-627): a quote's status, derived from its insert-only rows and never stored, as a payment request's is
 * (payment-request.ts). Postgres mirrors the parts a list filters on (`validUntil`, `quoteCancelled`) in the view
 * `issued_document_states`; change a rule here and replace the view in the same commit (the parity test fails until
 * they agree).
 *
 * A conversion (a payment request, tax invoice or invoice-receipt issued from the quote) covers a share of the quote. The
 * conversion record and what makes a share live come with the convert slice (design brief section 3.1, decisions N1–N8);
 * until then every quote has none, and `quoteFacts` already sums whatever live shares it is given.
 */
import { issuedUnderCore } from '../jurisdictions/core.js';
import { roundHalfUpDiv } from '../vat.js';
import { spread } from './compose.js';
import { DOCUMENT_LANGUAGES, documentNumberLabel, QUOTE_SHARE_LINE, type DocumentLanguage } from './labels.js';
import type { CancellationFacts } from './payment-request.js';
import type { IssuedDocType, LineKind } from './types.js';

export const QUOTE_STATUSES = ['OPEN', 'PARTLY_CONVERTED', 'CONVERTED', 'EXPIRED', 'CANCELLED'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** Basel D-B2 (2026-12-14): a quote stands 30 days from its date unless the person sets another date. */
export const QUOTE_VALIDITY_DAYS = 30;
/** The furthest valid-until date accepted, in days after the quote's date. */
export const QUOTE_VALIDITY_MAX_DAYS = 365;

/** The list's quote filters (`quoteState`), one per status. */
export const QUOTE_STATE_FILTERS = ['open', 'partly', 'converted', 'expired', 'cancelled'] as const;
export type QuoteStateFilter = (typeof QUOTE_STATE_FILTERS)[number];

/** One conversion's share of the quote, as the convert slice will read it from `quote_conversions`. */
export interface QuoteShare {
  documentId: string;
  coversMinor: bigint;
  /** The share still stands (its document is neither cancelled nor fully credited). */
  live: boolean;
}

export interface QuoteFacts<S extends QuoteShare = QuoteShare> {
  status: QuoteStatus;
  /** Past its valid-until date (also true on a converted or cancelled quote, so a screen can say both). */
  expired: boolean;
  validUntil: string;
  quotedGrossMinor: bigint;
  /** Σ the live shares, in the quote's currency (ADR-4). */
  convertedMinor: bigint;
  /** Quoted − converted, never below 0. */
  remainingMinor: bigint;
  conversions: S[];
  cancellation: CancellationFacts | null;
}

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
const isRealDay = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso;

/** The quote's date + 30 days (YYYY-MM-DD). */
export function defaultValidUntil(documentDate: string): string {
  return new Date(Date.parse(`${documentDate}T00:00:00Z`) + QUOTE_VALIDITY_DAYS * DAY_MS).toISOString().slice(0, 10);
}

/** Why a valid-until date is refused: not a real day, before the quote's date, or more than 365 days after it. */
export function validUntilRefusal(documentDate: string, validUntil: string): 'VALID_UNTIL_INVALID' | null {
  if (!isRealDay(validUntil)) return 'VALID_UNTIL_INVALID';
  const days = dayNumber(validUntil) - dayNumber(documentDate);
  return days < 0 || days > QUOTE_VALIDITY_MAX_DAYS ? 'VALID_UNTIL_INVALID' : null;
}

/** Expired from the day after `validUntil` (in the profile's today). */
export const isExpired = (validUntil: string, today: string) => today > validUntil;

/** Precedence: CANCELLED, then CONVERTED (nothing remains), then PARTLY_CONVERTED, then EXPIRED, then OPEN. */
export function quoteFacts<S extends QuoteShare>(quote: { grossMinor: bigint; validUntil: string }, conversions: readonly S[], cancellation: CancellationFacts | null, today: string): QuoteFacts<S> {
  const convertedMinor = conversions.reduce((sum, c) => sum + (c.live ? c.coversMinor : 0n), 0n);
  const remainingMinor = convertedMinor >= quote.grossMinor ? 0n : quote.grossMinor - convertedMinor;
  const expired = isExpired(quote.validUntil, today);
  const status: QuoteStatus = cancellation ? 'CANCELLED' : remainingMinor === 0n ? 'CONVERTED' : convertedMinor > 0n ? 'PARTLY_CONVERTED' : expired ? 'EXPIRED' : 'OPEN';
  return { status, expired, validUntil: quote.validUntil, quotedGrossMinor: quote.grossMinor, convertedMinor, remainingMinor, conversions: [...conversions], cancellation };
}

export const QUOTE_STATUS_OF_FILTER: Readonly<Record<QuoteStateFilter, QuoteStatus>> = { open: 'OPEN', partly: 'PARTLY_CONVERTED', converted: 'CONVERTED', expired: 'EXPIRED', cancelled: 'CANCELLED' };

export function matchesQuoteState(facts: Pick<QuoteFacts, 'status'>, filter: QuoteStateFilter): boolean {
  return facts.status === QUOTE_STATUS_OF_FILTER[filter];
}

/** The counts' `quotes` block: how many quotes in each status (numbers only, ADR-4). */
export type QuoteCounts = Record<QuoteStateFilter, number>;
export function countQuotes(statuses: readonly (QuoteStatus | null | undefined)[]): QuoteCounts {
  const out: QuoteCounts = { open: 0, partly: 0, converted: 0, expired: 0, cancelled: 0 };
  for (const status of statuses) for (const f of QUOTE_STATE_FILTERS) if (status === QUOTE_STATUS_OF_FILTER[f]) out[f] += 1;
  return out;
}

// ---- Convert (MUT-1975, Basel's N1–N8 of 2026-12-14) ------------------------------------------------------------

/** How much of the quote a conversion covers, as the person chose it. */
export type ShareChoice = { mode: 'FULL' } | { mode: 'PERCENT'; percent: string } | { mode: 'AMOUNT'; amountMinor: bigint };
export type ShareRefusal = { refused: 'SHARE_INVALID' } | { refused: 'SHARE_EXCEEDS_REMAINING'; remainingMinor: bigint };

const PERCENT_PATTERN = /^\d{1,3}(?:\.\d{1,2})?$/;

/** N8: a percent with at most two decimals, above 0 and at most 100, in basis points; null otherwise. */
export function parsePercent(text: string): number | null {
  if (!PERCENT_PATTERN.test(text)) return null;
  const [whole = '0', fraction = ''] = text.split('.');
  const bp = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return bp >= 1 && bp <= 10_000 ? bp : null;
}

/**
 * The share a conversion covers (N3: the share chosen, never the issued total). FULL: what remains, exactly. PERCENT: of
 * the quoted gross, half up to the minor unit (N8). AMOUNT: as typed. Never more than remains.
 */
export function shareOf(choice: ShareChoice, quotedGrossMinor: bigint, remainingMinor: bigint): { coversMinor: bigint; percentBasisPoints: number | null } | ShareRefusal {
  if (choice.mode === 'FULL') return { coversMinor: remainingMinor, percentBasisPoints: null };
  let coversMinor: bigint;
  let percentBasisPoints: number | null = null;
  if (choice.mode === 'PERCENT') {
    percentBasisPoints = parsePercent(choice.percent);
    if (percentBasisPoints === null) return { refused: 'SHARE_INVALID' };
    coversMinor = roundHalfUpDiv(quotedGrossMinor * BigInt(percentBasisPoints), 10_000n);
  } else {
    if (choice.amountMinor <= 0n) return { refused: 'SHARE_INVALID' };
    coversMinor = choice.amountMinor;
  }
  if (coversMinor <= 0n) return { refused: 'SHARE_INVALID' };
  if (coversMinor > remainingMinor) return { refused: 'SHARE_EXCEEDS_REMAINING', remainingMinor };
  return { coversMinor, percentBasisPoints };
}

/** One line as a conversion starts with it or is issued with it, in the compose terms (minor units, milli). */
export interface ConvertLine {
  description: string;
  kind: LineKind;
  quantityMilli: bigint;
  unitPriceMinor: bigint;
  discountMinor: bigint;
  pricesIncludeVat: boolean;
  vatExempt: boolean;
  /** MUT-2419: the line's own rate, on a quote whose business sets its tax itself; absent under a country's rate. */
  taxRateBasisPoints?: number;
}
export interface ConvertStart {
  lines: ConvertLine[];
  /** The document discount, in the document's terms. */
  discountMinor: bigint;
  pricesIncludeVat: boolean;
}

/** What `convertStartOf` reads of the quote. */
export interface QuoteForConvert {
  number: number;
  language: string;
  grossMinor: bigint;
  discountMinor: bigint;
  pricesIncludeVat: boolean;
  vatRateBasisPoints: number;
  jurisdictionPackVersion?: string;
  lines: ReadonlyArray<{ description: string; kind: string; quantityMilli: bigint; unitPriceMinor: bigint; discountMinor: bigint; netMinor: bigint; pricesIncludeVat: boolean; vatRateBasisPoints: number; vatMinor: bigint }>;
}

const languageOf = (language: string): DocumentLanguage => ((DOCUMENT_LANGUAGES as readonly string[]).includes(language) ? (language as DocumentLanguage) : 'he');
const kindOf = (kind: string): LineKind => (kind === 'GOODS' ? 'GOODS' : 'SERVICE');

/**
 * The lines a conversion starts with (the drawer may change them).
 *  - FULL on an untouched quote: the quote's own lines, document discount and VAT setting.
 *  - Anything else (N1, N2): one line naming the quote and the share, its price VAT included and equal to the share, so
 *    the share's total is exact; a quote with taxable and exempt lines gives one such line per treatment, in the quote's
 *    proportion (largest remainder).
 */
export function convertStartOf(quote: QuoteForConvert, share: { mode: 'FULL' | 'PERCENT' | 'AMOUNT'; percentBasisPoints?: number | null; coversMinor: bigint; untouched: boolean }): ConvertStart {
  const ownRates = issuedUnderCore(quote.jurisdictionPackVersion);
  const exempt = (l: QuoteForConvert['lines'][number]) => !ownRates && quote.vatRateBasisPoints > 0 && l.vatRateBasisPoints === 0;
  const rateOf = (rate: number) => (ownRates ? { taxRateBasisPoints: rate } : {});
  if (share.mode === 'FULL' && share.untouched) {
    const lines = quote.lines.map((l) => ({ description: l.description, kind: kindOf(l.kind), quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, pricesIncludeVat: l.pricesIncludeVat, vatExempt: exempt(l), ...rateOf(l.vatRateBasisPoints) }));
    // The discount as typed: in VAT-included terms when every line was (as the PDF shows it), else before VAT.
    const allInclusive = quote.pricesIncludeVat && quote.lines.every((l) => l.pricesIncludeVat || l.vatRateBasisPoints === 0);
    const typed = quote.lines.reduce((sum, l) => sum + roundHalfUpDiv(l.quantityMilli * l.unitPriceMinor, 1000n) - l.discountMinor, 0n);
    return { lines, discountMinor: allInclusive ? typed - quote.grossMinor : quote.discountMinor, pricesIncludeVat: quote.pricesIncludeVat };
  }
  const words = QUOTE_SHARE_LINE[languageOf(quote.language)];
  const label = documentNumberLabel('QUOTE', quote.number);
  const description = share.mode === 'PERCENT' && share.percentBasisPoints ? words.percent(String(share.percentBasisPoints / 100), label) : share.mode === 'AMOUNT' ? words.amount(label) : words.remaining(label);
  // One group per rate on the quote, highest first: under a country's rate that is the taxable lines, then the exempt ones.
  const groups = [...new Set(quote.lines.map((l) => l.vatRateBasisPoints))]
    .sort((a, b) => b - a)
    .map((rate) => ({ rate, lines: quote.lines.filter((l) => l.vatRateBasisPoints === rate) }))
    .map((g) => ({ ...g, gross: g.lines.reduce((s, l) => s + l.netMinor + l.vatMinor, 0n), vatExempt: exempt(g.lines[0]!) }))
    .filter((g) => g.gross > 0n);
  const parts = spread(share.coversMinor, groups.map((g) => g.gross));
  const lines = groups.flatMap((g, i) => (parts[i]! > 0n ? [{ description, kind: g.lines.every((l) => l.kind === 'GOODS') ? ('GOODS' as const) : ('SERVICE' as const), quantityMilli: 1_000n, unitPriceMinor: parts[i]!, discountMinor: 0n, pricesIncludeVat: true, vatExempt: g.vatExempt, ...rateOf(g.rate) }] : []));
  return { lines, discountMinor: 0n, pricesIncludeVat: true };
}

const sameLine = (a: ConvertLine, b: ConvertLine) =>
  a.description.trim() === b.description.trim() && a.kind === b.kind && a.quantityMilli === b.quantityMilli && a.unitPriceMinor === b.unitPriceMinor && a.discountMinor === b.discountMinor && a.pricesIncludeVat === b.pricesIncludeVat && a.vatExempt === b.vatExempt && a.taxRateBasisPoints === b.taxRateBasisPoints;

/** Half away from zero, to one decimal of a percent: "-5.0", "3.3". */
function deltaOf(coversMinor: bigint, issuedGrossMinor: bigint): string {
  if (coversMinor === 0n) return '0.0';
  const diff = issuedGrossMinor - coversMinor;
  const negative = diff < 0n;
  const tenths = roundHalfUpDiv((negative ? -diff : diff) * 1000n, coversMinor);
  const text = `${tenths / 10n}.${tenths % 10n}`;
  return negative && tenths > 0n ? `-${text}` : text;
}

/** Whether what is issued differs from what the conversion started with, and by how much against the share. */
export function amendmentOf(start: ConvertStart, issued: ConvertStart, coversMinor: bigint, issuedGrossMinor: bigint): { amended: boolean; deltaPercent: string } {
  const amended = start.lines.length !== issued.lines.length || start.discountMinor !== issued.discountMinor || start.lines.some((l, i) => !sameLine(l, issued.lines[i]!));
  return { amended, deltaPercent: deltaOf(coversMinor, issuedGrossMinor) };
}

export type ConvertRefusal = 'QUOTE_CANCELLED' | 'QUOTE_FULLY_CONVERTED' | 'QUOTE_TARGET_NOT_ALLOWED';

/** Why a quote may not convert into `target` now; null when it may. An expired quote converts (D-B4). */
export function convertRefusal(facts: Pick<QuoteFacts, 'status' | 'remainingMinor'>, target: IssuedDocType, targets: readonly IssuedDocType[]): ConvertRefusal | null {
  if (facts.status === 'CANCELLED') return 'QUOTE_CANCELLED';
  if (facts.remainingMinor === 0n) return 'QUOTE_FULLY_CONVERTED';
  if (!targets.includes(target)) return 'QUOTE_TARGET_NOT_ALLOWED';
  return null;
}

/**
 * MUT-1975: the share a conversion covers, re-derived under the quote's lock from what its live conversions cover now.
 * FULL takes the exact remainder, and is refused when another conversion landed since the route read the quote (its
 * starting lines would have been other ones). Both stores ask this.
 */
export function lockedShareOf(
  input: { mode: 'FULL' | 'PERCENT' | 'AMOUNT'; percentBasisPoints: number | null; amountMinor: bigint | null; expectedConvertedMinor: bigint },
  quote: { grossMinor: bigint; cancelled: boolean; /** MUT-2545: a newer round took its place. */ replaced: boolean; convertedMinor: bigint },
): { coversMinor: bigint } | { refused: 'QUOTE_REPLACED' | 'QUOTE_CANCELLED' | 'QUOTE_FULLY_CONVERTED' | 'QUOTE_CHANGED' } | { refused: 'SHARE_EXCEEDS_REMAINING'; remainingMinor: bigint } {
  if (quote.replaced) return { refused: 'QUOTE_REPLACED' };
  if (quote.cancelled) return { refused: 'QUOTE_CANCELLED' };
  const remainingMinor = quote.convertedMinor >= quote.grossMinor ? 0n : quote.grossMinor - quote.convertedMinor;
  if (remainingMinor === 0n) return { refused: 'QUOTE_FULLY_CONVERTED' };
  if (input.mode === 'FULL') return quote.convertedMinor === input.expectedConvertedMinor ? { coversMinor: remainingMinor } : { refused: 'QUOTE_CHANGED' };
  const coversMinor = input.mode === 'PERCENT' ? roundHalfUpDiv(quote.grossMinor * BigInt(input.percentBasisPoints ?? 0), 10_000n) : (input.amountMinor ?? 0n);
  return coversMinor > remainingMinor ? { refused: 'SHARE_EXCEEDS_REMAINING', remainingMinor } : { coversMinor };
}
