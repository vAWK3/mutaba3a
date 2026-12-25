/**
 * MUT-2545 (epic MUT-2445, ADR-764): a quote is negotiated in rounds until the customer says yes. An issued quote never
 * changes: a new round is a new issued quote that names the one before it (`quoteReplacesId`), so the chain is stored,
 * never guessed. A quote that names none is round 1. Only the latest round can be accepted, answered or invoiced.
 *
 * The rules here are asked by both stores under the replaced quote's lock (Postgres: its row, FOR UPDATE), so a new round
 * and an acceptance of the old one can't both land.
 */
import type { QuoteStatus } from './quote.js';

/** What the quotes page sorts a quote into. `draft` is a quote not sent yet (its own table, no number). */
export const QUOTE_PLACE_STATES = ['draft', 'with_customer', 'changes_asked', 'confirmed', 'closed'] as const;
export type QuotePlaceState = (typeof QUOTE_PLACE_STATES)[number];
export type SentQuoteState = Exclude<QuotePlaceState, 'draft'>;
export const SENT_QUOTE_STATES = ['with_customer', 'changes_asked', 'confirmed', 'closed'] as const satisfies readonly SentQuoteState[];

/** The customer's note, after trimming; how many one round takes. */
export const CHANGE_NOTE_MIN = 2;
export const CHANGE_NOTE_MAX = 500;
export const CHANGE_REQUESTS_PER_ROUND = 5;
/** Quotes kept unsent per profile. */
export const QUOTE_DRAFTS_MAX = 100;

/** One round of a chain, as every reader of the chain gets it. */
export interface QuoteRoundRow {
  id: string;
  number: number;
  /** 1, 2, 3, … */
  round: number;
  documentDate: string;
  issuedAt: Date;
  currency: string;
  grossMinor: bigint;
}

/**
 * Where a chain stands, read from its latest round. Closed: cancelled, invoiced in full, or past its date without a yes.
 * Confirmed: accepted, or part of it is invoiced already. Postgres mirrors this in `quotePlaceSql`.
 */
export function quotePlaceStateOf(latest: { status: QuoteStatus; accepted: boolean; asked: boolean }): SentQuoteState {
  if (latest.status === 'CANCELLED' || latest.status === 'CONVERTED') return 'closed';
  if (latest.status === 'PARTLY_CONVERTED' || latest.accepted) return 'confirmed';
  if (latest.asked) return 'changes_asked';
  return latest.status === 'EXPIRED' ? 'closed' : 'with_customer';
}

/** Why a quote can't be replaced by a new round. An expired quote can: that is what a new round is for. */
export type RoundRefusal = 'QUOTE_NOT_FOUND' | 'ROUND_CUSTOMER' | 'ROUND_CURRENCY' | 'QUOTE_REPLACED' | 'QUOTE_CANCELLED' | 'QUOTE_ACCEPTED' | 'QUOTE_INVOICED';

export function roundRefusal(
  previous: { customerId: string | null; currency: string; replaced: boolean; cancelled: boolean; accepted: boolean; convertedMinor: bigint },
  next: { customerId: string | null; currency: string },
): RoundRefusal | null {
  if (previous.customerId !== next.customerId) return 'ROUND_CUSTOMER';
  if (previous.currency !== next.currency) return 'ROUND_CURRENCY';
  if (previous.replaced) return 'QUOTE_REPLACED';
  if (previous.cancelled) return 'QUOTE_CANCELLED';
  if (previous.convertedMinor > 0n) return 'QUOTE_INVOICED';
  if (previous.accepted) return 'QUOTE_ACCEPTED';
  return null;
}

/** Why an acceptance is not recorded, asked under the quote's lock. */
export type AcceptRefusal = 'QUOTE_REPLACED' | 'QUOTE_CANCELLED';
export function acceptRefusal(quote: { replaced: boolean; cancelled: boolean }): AcceptRefusal | null {
  return quote.replaced ? 'QUOTE_REPLACED' : quote.cancelled ? 'QUOTE_CANCELLED' : null;
}

/** Why a request for changes is not recorded, asked under the quote's lock. */
export type ChangeRequestRefusal = AcceptRefusal | 'QUOTE_ACCEPTED' | 'QUOTE_INVOICED' | 'TOO_MANY_REQUESTS';
/** A request is always later than the one before it, though both arrive in one millisecond: the newest is the one shown. */
export function afterLast(before: ReadonlyArray<{ createdAt: Date }>, at: Date): Date {
  const last = before.at(-1)?.createdAt.getTime() ?? -Infinity;
  return at.getTime() > last ? at : new Date(last + 1);
}

export function changeRequestRefusal(quote: { replaced: boolean; cancelled: boolean; accepted: boolean; convertedMinor: bigint; requests: number }): ChangeRequestRefusal | null {
  const refused = acceptRefusal(quote);
  if (refused) return refused;
  if (quote.accepted) return 'QUOTE_ACCEPTED';
  if (quote.convertedMinor > 0n) return 'QUOTE_INVOICED';
  return quote.requests >= CHANGE_REQUESTS_PER_ROUND ? 'TOO_MANY_REQUESTS' : null;
}

/** The note, trimmed, its spaces and empty lines collapsed; null when out of bounds. */
export function changeNote(raw: string): string | null {
  const note = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim().replace(/[^\S\n]+/g, ' '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return note.length >= CHANGE_NOTE_MIN && note.length <= CHANGE_NOTE_MAX ? note : null;
}

/** The lines a round added and dropped against the one before it, by their words (a price change is in the total). */
export function roundLineChanges(previous: ReadonlyArray<{ description: string }>, next: ReadonlyArray<{ description: string }>): { added: string[]; removed: string[] } {
  const key = (l: { description: string }) => l.description.trim().toLocaleLowerCase();
  const left = (from: ReadonlyArray<{ description: string }>, against: ReadonlyArray<{ description: string }>) => {
    const have = new Map<string, number>();
    for (const l of against) have.set(key(l), (have.get(key(l)) ?? 0) + 1);
    return from.flatMap((l) => {
      const n = have.get(key(l)) ?? 0;
      if (n > 0) have.set(key(l), n - 1);
      return n > 0 ? [] : [l.description.trim()];
    });
  };
  return { added: left(next, previous), removed: left(previous, next) };
}

/** Where one quote stands in its chain (rounds oldest first). */
export function positionOf(quoteId: string, rounds: readonly QuoteRoundRow[]): { round: number; rounds: number; latestId: string; replacedById: string | null } {
  const i = rounds.findIndex((r) => r.id === quoteId);
  return { round: rounds[i]?.round ?? 1, rounds: Math.max(1, rounds.length), latestId: rounds.at(-1)?.id ?? quoteId, replacedById: i >= 0 ? (rounds[i + 1]?.id ?? null) : null };
}

export const ROUND_BUCKETS = ['first', 'second', 'third', 'later'] as const;
export type RoundBucket = (typeof ROUND_BUCKETS)[number];
export const roundBucketOf = (round: number): RoundBucket => ROUND_BUCKETS[Math.min(round, ROUND_BUCKETS.length) - 1] ?? 'first';
