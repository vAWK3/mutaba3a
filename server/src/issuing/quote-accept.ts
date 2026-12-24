import { createHash } from 'node:crypto';
import type { IssuedDocumentRecord, QuoteAcceptanceRecord } from '../repositories/ports.js';
import type { DocumentEvent } from './document-events.js';
import type { QuoteFacts } from './quote.js';
import type { RoundBucket } from './quote-rounds.js';

/**
 * MUT-2010 (epic MUT-2005, ADR-655): a customer accepts a quote on its public link by typing a name. The acceptance is a
 * recorded fact beside the quote's derived states (quote.ts stays untouched), never a signature: a click is not a secure
 * electronic signature (Electronic Signature Law 2001), so nothing calls it one.
 */

/** The link stops opening this many days after the quote's valid-until date. */
export const QUOTE_LINK_GRACE_DAYS = 30;

/** The typed name's bounds, after trimming. */
export const ACCEPT_NAME_MIN = 2;
export const ACCEPT_NAME_MAX = 80;

/** Views per link per minute; accepts per link and per client address per hour (the shared limiter, MUT-872). */
export const QUOTE_LINK_POLICY = { viewsPerTokenPerMinute: 30, acceptsPerHour: 5, createsPerUserPerHour: 60 } as const;

/** What the page shows: `open` takes an acceptance; the others only read. */
export type QuoteLinkState = 'open' | 'accepted' | 'expired' | 'closed';

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

/**
 * The link's state on `today` (the profile's day), or `gone` when it no longer opens at all: the quote was cancelled or
 * fully converted, or it is more than 30 days past its valid-until date. Accepted wins over expired (the customer keeps
 * seeing their yes); a partly converted quote no longer takes an acceptance (`closed`).
 */
export function quoteLinkState(facts: Pick<QuoteFacts, 'status' | 'validUntil'>, accepted: boolean, today: string): QuoteLinkState | 'gone' {
  if (facts.status === 'CANCELLED' || facts.status === 'CONVERTED') return 'gone';
  if (dayNumber(today) - dayNumber(facts.validUntil) > QUOTE_LINK_GRACE_DAYS) return 'gone';
  if (accepted) return 'accepted';
  if (today > facts.validUntil) return 'expired';
  if (facts.status === 'PARTLY_CONVERTED') return 'closed';
  return 'open';
}

/** The typed name, trimmed, with inner whitespace collapsed; null when out of bounds. */
export function acceptName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, ' ');
  return name.length >= ACCEPT_NAME_MIN && name.length <= ACCEPT_NAME_MAX ? name : null;
}

/**
 * SHA-256 (hex) over a canonical JSON of what the customer read: number, currency, valid until, totals and every line.
 * The same issued quote always hashes the same (a quote is never changed once issued).
 */
export function quoteContentHash(quote: Pick<IssuedDocumentRecord, 'number' | 'currency' | 'validUntil' | 'documentDate' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'discountMinor' | 'lines'>): string {
  const canonical = {
    number: quote.number,
    currency: quote.currency,
    validUntil: quote.validUntil ?? quote.documentDate,
    net: quote.netMinor.toString(),
    vat: quote.vatMinor.toString(),
    gross: quote.grossMinor.toString(),
    discount: quote.discountMinor.toString(),
    lines: quote.lines.map((l) => [l.description, l.kind, l.quantityMilli.toString(), l.unitPriceMinor.toString(), l.discountMinor.toString(), l.netMinor.toString(), l.vatRateBasisPoints, l.vatMinor.toString()]),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/** The browser family of a user agent, coarse on purpose ("safari-ios", "chrome-android", "other"); never the raw string. */
export function uaFamilyOf(userAgent: string | undefined | null): string {
  const ua = userAgent ?? '';
  const os = /iPhone|iPad|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : /Mac OS X|Macintosh/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : null;
  const browser = /SamsungBrowser/.test(ua)
    ? 'samsung'
    : /Edg\//.test(ua)
      ? 'edge'
      : /Firefox|FxiOS/.test(ua)
        ? 'firefox'
        : /Chrome|CriOS/.test(ua)
          ? 'chrome'
          : /Safari/.test(ua)
            ? 'safari'
            : null;
  if (!browser && !os) return 'other';
  return [browser ?? 'other', os].filter(Boolean).join('-');
}

export const DAYS_TO_ACCEPT_BUCKETS = ['same_day', 'one_day', 'two_to_three', 'four_to_seven', 'eight_to_fourteen', 'fifteen_to_thirty', 'over_thirty'] as const;
export type DaysToAcceptBucket = (typeof DAYS_TO_ACCEPT_BUCKETS)[number];

/** Days from the quote's date to `today`, bucketed for analytics (never the dates themselves). */
export function daysToAcceptBucket(documentDate: string, today: string): DaysToAcceptBucket {
  const days = Math.max(0, dayNumber(today) - dayNumber(documentDate));
  if (days < 1) return 'same_day';
  if (days < 2) return 'one_day';
  if (days <= 3) return 'two_to_three';
  if (days <= 7) return 'four_to_seven';
  if (days <= 14) return 'eight_to_fourteen';
  if (days <= 30) return 'fifteen_to_thirty';
  return 'over_thirty';
}

/** The server's events for quote links (docs/analytics/events.json `serverEvents`): codes and buckets only, no identifiers. */
export interface QuoteLinkEvents {
  viewed(event: { state: QuoteLinkState }): void;
  accepted(event: { days_to_accept_bucket: DaysToAcceptBucket; expired_attempt: boolean }): void;
  /** MUT-2545: a customer asked for changes on the link; which round they were reading, never what they wrote. */
  changesAsked(event: { round: RoundBucket }): void;
}

export function loggedQuoteLinkEvents(logger: { info(obj: object, msg: string): void }): QuoteLinkEvents {
  return {
    viewed: (e) => logger.info({ event: 'quote_link_viewed', ...e }, 'quote_link_viewed'),
    accepted: (e) => logger.info({ event: 'quote_accepted', ...e }, 'quote_accepted'),
    changesAsked: (e) => logger.info({ event: 'quote_changes_asked', ...e }, 'quote_changes_asked'),
  };
}

/** The read's `acceptance` (QuoteAcceptance in the API). */
export const serializeAcceptance = (a: QuoteAcceptanceRecord) => ({ name: a.name, at: a.acceptedAt.toISOString(), on: a.acceptedOn, source: a.source });

/** The quote's log with its ACCEPTED entry in time order: the customer (no person of the profile) or who marked it. */
export function withAcceptedEvent(events: readonly DocumentEvent[], acceptance: QuoteAcceptanceRecord): DocumentEvent[] {
  const accepted: DocumentEvent = { at: acceptance.acceptedAt, kind: 'ACCEPTED', actorUserId: acceptance.recordedByUserId, acceptedName: acceptance.name };
  return [...events, accepted].sort((a, b) => a.at.getTime() - b.at.getTime());
}

export const SILENT_QUOTE_LINK_EVENTS: QuoteLinkEvents = { viewed: () => {}, accepted: () => {}, changesAsked: () => {} };
