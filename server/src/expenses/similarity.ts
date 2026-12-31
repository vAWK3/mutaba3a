import { addDays, daysBetween, type IsoDate } from '../dates.js';
import { FUZZY_SUGGESTION_FLOOR, scoreVendorName, vendorNameKey } from '../vendors/keys.js';
import { compareNumbers, type DocumentNumber } from './identifiers.js';

/**
 * MUT-435 (AC2, epic MUT-432 decision 4): the one rule for "this is probably the same purchase" — same currency, same
 * amount, dated within MATCH_DATE_WINDOW_DAYS either side, and a similar vendor ranking it higher. A missing vendor on
 * either side never excludes a candidate (a receipt or a statement line often has none); it only ranks lower.
 * `find_similar_expenses` and, since MUT-437, every agent expense write (`findLookAlikes`) use it; nothing redefines it.
 */
export const MATCH_DATE_WINDOW_DAYS = 3;

export interface MatchProbe {
  amountMinor: bigint;
  currency: string;
  occurredOn: IsoDate;
  vendor?: string | null | undefined;
  /** MUT-2764: the numbers its document prints; absent keeps today's rule. */
  numbers?: readonly DocumentNumber[] | undefined;
}

export interface MatchCandidate {
  amountMinor: bigint;
  currency: string;
  occurredOn: IsoDate;
  vendor: string | null;
  numbers?: readonly DocumentNumber[] | undefined;
}

export type MatchReason = 'currency' | 'amount' | 'date' | 'vendor';
/** MUT-437 (D2): how the two vendors compare. Reported only: a different vendor never excludes a match. */
export type VendorMatch = 'similar' | 'different' | 'unknown';

export interface MatchResult {
  matches: boolean;
  /** Higher is a better match: a similar vendor first, then the nearest date. Meaningless when `matches` is false. */
  score: number;
  daysApart: number;
  reasons: MatchReason[];
  vendorMatch: VendorMatch;
  /** MUT-2764: the number that made these one document, whatever the amount, currency or date. */
  sameNumber: DocumentNumber | null;
}

/** The inclusive date range a candidate must fall in: the store's `from`/`to` filter for a probe. */
export function dateWindow(occurredOn: IsoDate): { from: IsoDate; to: IsoDate } {
  return { from: addDays(occurredOn, -MATCH_DATE_WINDOW_DAYS), to: addDays(occurredOn, MATCH_DATE_WINDOW_DAYS) };
}

/** Below this, a prefix or a substring says nothing ("a" starts "amazon"): only the same name counts. */
export const MIN_VENDOR_KEY_FOR_PARTIAL = 3;

/** Typeahead scoring is one-directional (query prefix of a name); a match reads both ways. Null when either side has none. */
function vendorSimilarity(a: string | null | undefined, b: string | null | undefined): number | null {
  const ka = a ? vendorNameKey(a) : '';
  const kb = b ? vendorNameKey(b) : '';
  if (!ka || !kb) return null;
  if (ka === kb) return 1;
  if (Math.min([...ka].length, [...kb].length) < MIN_VENDOR_KEY_FOR_PARTIAL) return 0;
  return Math.max(scoreVendorName(ka, kb), scoreVendorName(kb, ka));
}

export function matchScore(probe: MatchProbe, candidate: MatchCandidate): MatchResult {
  const daysApart = Math.abs(daysBetween(probe.occurredOn, candidate.occurredOn));
  const sameAmount = probe.currency === candidate.currency && probe.amountMinor === candidate.amountMinor && daysApart <= MATCH_DATE_WINDOW_DAYS;
  const vendor = vendorSimilarity(probe.vendor, candidate.vendor);
  const similar = vendor !== null && vendor >= FUZZY_SUGGESTION_FLOOR;
  // MUT-2764: numbers speak only between two documents of one vendor.
  const numbers = similar ? compareNumbers(probe.numbers ?? [], candidate.numbers ?? []) : null;
  const sameNumber = numbers?.says === 'same' ? numbers.on : null;
  const matches = sameNumber !== null || (sameAmount && numbers?.says !== 'different' && numbers?.says !== 'linked');
  const reasons: MatchReason[] = ['currency', 'amount', 'date'];
  if (similar) reasons.push('vendor');
  // Vendor similarity dominates; a nearer date breaks ties (0..1 over the window).
  const score = (sameNumber ? 3 : 0) + (similar ? 1 + vendor : 0) + Math.max(0, MATCH_DATE_WINDOW_DAYS + 1 - daysApart) / (MATCH_DATE_WINDOW_DAYS + 1);
  const vendorMatch: VendorMatch = vendor === null ? 'unknown' : similar ? 'similar' : 'different';
  return { matches, score, daysApart, reasons: sameAmount && matches ? reasons : [], vendorMatch, sameNumber };
}

/** The candidates that match, best first. */
export function rankMatches<T extends MatchCandidate>(probe: MatchProbe, candidates: readonly T[]): Array<{ item: T; match: MatchResult }> {
  return candidates
    .map((item) => ({ item, match: matchScore(probe, item) }))
    .filter((r) => r.match.matches)
    .sort((a, b) => b.match.score - a.match.score);
}
