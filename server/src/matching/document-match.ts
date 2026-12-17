import { daysBetween, type IsoDate } from '../dates.js';

/**
 * MUT-2177 / MUT-2176 (epic MUT-2175, ADR-643): the one matcher that orders choices for a person. Supplier credits
 * (MUT-1800) and the "Matches" group of both link pickers read it. Pure. It never links anything and is never shown
 * unprompted: it only ranks, best first, and says why.
 *
 *  1. `number`: both name a document number and the digits are equal (leading zeros ignored); the parties agree when both
 *     name one;
 *  2. `party_amount`: the same party, and the same amount in the same currency;
 *  3. `recent`: the same party, dated within `windowDays` of the other.
 */
export type MatchedBy = 'number' | 'party_amount' | 'recent';

export interface MatchSide {
  /** A supplier's or customer's name. */
  party: string | null;
  number: string | null;
  amountMinor: bigint | null;
  currency: string | null;
  date: IsoDate | null;
}

/** Only the digits of a document number ("INV-0012345" → "0012345"); empty when it has none. */
export function digitsOf(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

/** Equal by digits, leading zeros ignored, and never on an empty number. */
export function sameNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = digitsOf(a).replace(/^0+/, '');
  const y = digitsOf(b).replace(/^0+/, '');
  return x !== '' && x === y;
}

/** Names compared as a person would: trimmed, case-folded, inner spaces collapsed. Never on an empty name. */
export function sameParty(a: string | null | undefined, b: string | null | undefined): boolean {
  const fold = (v: string | null | undefined) => (v ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  return fold(a) !== '' && fold(a) === fold(b);
}

const hasParty = (s: MatchSide) => (s.party ?? '').trim() !== '';

export function matchedBy(a: MatchSide, b: MatchSide, windowDays: number): MatchedBy | null {
  const partyOk = hasParty(a) && hasParty(b) ? sameParty(a.party, b.party) : true;
  if (sameNumber(a.number, b.number) && partyOk) return 'number';
  if (!sameParty(a.party, b.party)) return null;
  if (a.amountMinor !== null && a.amountMinor === b.amountMinor && (a.currency ?? '') === (b.currency ?? '')) return 'party_amount';
  if (a.date && b.date && Math.abs(daysBetween(a.date, b.date)) <= windowDays) return 'recent';
  return null;
}

const TIER: Record<MatchedBy, number> = { number: 0, party_amount: 1, recent: 2 };

export interface Ranked<T> {
  item: T;
  matchedBy: MatchedBy;
}

/** The candidates that match `target`, best first (tier, then nearest in time, then id); at most `limit`. */
export function rankMatches<T>(target: MatchSide, candidates: readonly T[], side: (item: T) => MatchSide & { id: string }, windowDays: number, limit = 20): Ranked<T>[] {
  const hits = candidates.flatMap((item) => {
    const s = side(item);
    const by = matchedBy(target, s, windowDays);
    return by ? [{ item, matchedBy: by, gap: target.date && s.date ? Math.abs(daysBetween(target.date, s.date)) : Number.MAX_SAFE_INTEGER, id: s.id }] : [];
  });
  hits.sort((x, y) => TIER[x.matchedBy] - TIER[y.matchedBy] || x.gap - y.gap || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return hits.slice(0, limit).map(({ item, matchedBy: by }) => ({ item, matchedBy: by }));
}
