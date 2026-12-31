import { addDays, daysBetween, type IsoDate } from '../dates.js';
import { FUZZY_SUGGESTION_FLOOR, scoreVendorName, vendorNameKey } from '../vendors/keys.js';
import { compareNumbers, invoiceAndReceipt, normalizeDocumentNumber, vendorOwnNumbers, type DocumentNumber } from './identifiers.js';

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
  /** MUT-2764: the invoice number a credit note names, when the two are those. Such a pair never `matches`. */
  linked?: DocumentNumber;
  /** MUT-2764: an invoice and its receipt, or a credit note and its invoice. */
  relation?: 'invoice_receipt' | 'credit_note';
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
  // MUT-2764: what the two are to each other, when their numbers say: said, never counted as a second purchase.
  const linked = numbers?.says === 'linked' ? numbers.on : null;
  const relation = linked ? 'credit_note' : matches && invoiceAndReceipt(probe.numbers ?? [], candidate.numbers ?? []) ? 'invoice_receipt' : null;
  return { matches, score, daysApart, reasons: sameAmount && matches ? reasons : [], vendorMatch, sameNumber, ...(linked ? { linked } : {}), ...(relation ? { relation } : {}) };
}

/**
 * MUT-2764: both sides without the numbers that are the vendor's own (MUT-2093), told by the probe and every candidate
 * of a similar vendor. The candidates handed in should hold every record that carries one of the probe's numbers.
 */
export function withoutVendorOwn(probe: MatchProbe, candidates: readonly MatchCandidate[]): { probe: MatchProbe; candidates: MatchCandidate[] } {
  const similar = (c: MatchCandidate) => (vendorSimilarity(probe.vendor, c.vendor) ?? 0) >= FUZZY_SUGGESTION_FLOOR;
  const records = [probe, ...candidates.filter(similar)].map((r) => ({ vendor: '', currency: r.currency, amountMinor: r.amountMinor, numbers: r.numbers ?? [] }));
  const own = vendorOwnNumbers(records);
  const rest = (numbers: readonly DocumentNumber[] | undefined) => numbers?.filter((n) => !own.has(`|${normalizeDocumentNumber(n.value)}`));
  return { probe: { ...probe, numbers: rest(probe.numbers) }, candidates: candidates.map((c) => (similar(c) ? { ...c, numbers: rest(c.numbers) } : c)) };
}

/** Each candidate with how it compares to the probe, the vendor's own numbers set aside. */
export function compareAll<T extends MatchCandidate>(probe: MatchProbe, candidates: readonly T[]): Array<{ item: T; match: MatchResult }> {
  const cleaned = probe.numbers?.length ? withoutVendorOwn(probe, candidates) : { probe, candidates };
  return candidates.map((item, i) => ({ item, match: matchScore(cleaned.probe, cleaned.candidates[i]!) }));
}

/** The candidates that match, best first. */
export function rankMatches<T extends MatchCandidate>(probe: MatchProbe, candidates: readonly T[]): Array<{ item: T; match: MatchResult }> {
  return compareAll(probe, candidates)
    .filter((r) => r.match.matches)
    .sort((a, b) => b.match.score - a.match.score);
}
