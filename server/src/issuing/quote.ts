/**
 * MUT-1975 (ADR-567): a quote's status, derived from its insert-only rows and never stored, as a payment request's is
 * (payment-request.ts). Postgres mirrors the parts a list filters on (`validUntil`, `quoteCancelled`) in the view
 * `issued_document_states`; change a rule here and replace the view in the same commit (the parity test fails until
 * they agree).
 *
 * A conversion (a payment request, tax invoice or invoice-receipt issued from the quote) covers a share of the quote. The
 * conversion record and what makes a share live come with the convert slice (design brief section 3.1, decisions N1–N8);
 * until then every quote has none, and `quoteFacts` already sums whatever live shares it is given.
 */
import type { CancellationFacts } from './payment-request.js';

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
  /** Σ the live shares, in the quote's currency (ADR-004). */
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

/** The counts' `quotes` block: how many quotes in each status (numbers only, ADR-004). */
export type QuoteCounts = Record<QuoteStateFilter, number>;
export function countQuotes(statuses: readonly (QuoteStatus | null | undefined)[]): QuoteCounts {
  const out: QuoteCounts = { open: 0, partly: 0, converted: 0, expired: 0, cancelled: 0 };
  for (const status of statuses) for (const f of QUOTE_STATE_FILTERS) if (status === QUOTE_STATUS_OF_FILTER[f]) out[f] += 1;
  return out;
}
