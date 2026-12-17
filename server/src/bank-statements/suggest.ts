import { createHash } from 'node:crypto';
import { isIsoDate, type IsoDate } from '../dates.js';
import { foldForMatch } from '../receipts/extract/normalize.js';
import { MIN_VENDOR_KEY_FOR_PARTIAL, matchScore, rankMatches, type MatchReason, type MatchResult, type VendorMatch } from '../expenses/similarity.js';
import { FUZZY_SUGGESTION_FLOOR, scoreVendorName, vendorNameKey } from '../vendors/keys.js';
import type { StatementKind, StatementReading } from './types.js';

/**
 * MUT-792 (epic MUT-790): what to suggest for each row of a statement reading. Pure: no I/O, nothing logged, nothing
 * written. The caller (routes/bank-statements.ts) fetches the profile's candidates once and hands them in.
 *
 * Rules, in order (the first that applies wins):
 *   1. the row key was already taken from an earlier statement      SKIP   dup (with that statement's month)
 *   2. a bank row paying a card issuer (the card's own statement
 *      holds the purchases)                                         SKIP   cardTotal
 *   3. a transfer between the profile's own accounts                SKIP   own
 *   4. a row whose sign the reader could not read                   SKIP   sign
 *   5. money out, the same purchase as an entry (MUT-437 matcher)   LINK   match
 *      (an expense first; else, MUT-1831, a To-review receipt no earlier row of the statement took)
 *   6. money in, the same vendor and amount as an entry             EXPENSE refund (negative expense)
 *   7. money in on a Malafat-fed profile                            SKIP   malafat
 *   8. money out                                                    EXPENSE (category from the vendor's last one)
 *   9. money in                                                     INCOME (client from earlier payments or the name)
 */

export type SuggestedChoice = 'EXPENSE' | 'INCOME' | 'LINK' | 'SKIP';
export type SuggestionReason = 'dup' | 'cardTotal' | 'own' | 'sign' | 'refund' | 'malafat' | 'match';
/** MUT-1831: a row links to an expense, or to a To-review receipt (Confirm approves it as the row's expense). */
export type LinkKind = 'expense' | 'receipt';
export interface EntryLink {
  kind: LinkKind;
  id: string;
}

export interface RowSuggestion {
  choice: SuggestedChoice;
  reason: SuggestionReason | null;
  categoryId?: string;
  customerId?: string;
  link?: EntryLink;
  /** For `dup`: YYYY-MM of the statement the row was taken from. */
  statementMonth?: string;
  /** MUT-1361: the vendor's clean name, when the AI read one from the bank text (Confirm writes it as the vendor). */
  vendor?: string;
  /** MUT-1361 (ADR-536): the fields the AI chose; absent when the rules chose everything. Clients mark them as AI. */
  ai?: ('vendor' | 'category' | 'link')[];
}

export interface RowMatch {
  kind: LinkKind;
  id: string;
  score: number;
  daysApart: number;
  reasons: MatchReason[];
  vendorMatch: VendorMatch;
  occurredOn: IsoDate;
  vendor: string | null;
}

/** An entry of the profile the statement's rows may already be: an expense, or (MUT-1831) a To-review receipt as read. */
export interface SuggestCandidate {
  /** Absent: an expense. */
  kind?: 'receipt';
  id: string;
  /** Positive, in minor units. */
  amountMinor: bigint;
  currency: string;
  occurredOn: IsoDate;
  vendor: string | null;
  categoryId: string | null;
}

export interface SuggestContext {
  /** SHA-256 of a row key → the earlier statement it came from. */
  priorKeys: ReadonlyMap<string, { statementMonth: string }>;
  /** The last four digits of the profile's other accounts (earlier uploads). */
  ownTails: ReadonlySet<string>;
  candidates: readonly SuggestCandidate[];
  /** The profile's vendors with a default category that is still live. */
  vendors: readonly { name: string; categoryId: string }[];
  /** Customers by name, and earlier payments' reference or note: how an income finds its client. */
  customers: readonly { id: string; name: string }[];
  payments: readonly { customerId: string; text: string }[];
  /** Malafat feeds this profile's income: a statement row can't become one. */
  malafat: boolean;
}

export interface RowResult {
  rowKey: string;
  suggestion: RowSuggestion;
  matches: RowMatch[];
}

export interface StatementSuggestions {
  transactions: RowResult[];
  undecided: RowResult[];
}

/** The most matches listed per row. */
export const MAX_MATCHES = 5;

/** A row key's SHA-256: what `bank_statement_row_keys` stores, never the key or the row. */
export function rowKeyHash(rowKey: string): string {
  return createHash('sha256').update(rowKey).digest('hex');
}

/** A card issuer's name or the words of a card's monthly payment, as a bank statement prints them. */
const CARD_PAYMENT = [
  'ישראכרט', 'מאסטרקארד', 'מאסטרקרד', 'כאל', 'מקס', 'דיינרס', 'אמריקן אקספרס', 'חיוב כרטיס אשראי', 'חיוב אשראי', 'חיוב כרטיס',
  'isracard', 'visa cal', 'cal credit', 'max it', 'diners', 'american express', 'credit card payment', 'card payment', 'credit card',
  'سداد بطاقة', 'تسديد بطاقة', 'دفعة بطاقة', 'بطاقة ائتمان',
].map((w) => foldForMatch(w));

const OWN_TRANSFER = [
  'העברה בין חשבונות', 'העברה לחשבון עצמי', 'between own accounts', 'own account', 'transfer between accounts', 'تحويل بين حساباتي', 'تحويل بين الحسابات',
].map((w) => foldForMatch(w));

function wordsIn(text: string, list: readonly string[]): boolean {
  const folded = ` ${foldForMatch(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  return list.some((w) => folded.includes(` ${w.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `));
}

function isOwnTransfer(description: string, accountTail: string | null, ownTails: ReadonlySet<string>): boolean {
  if (wordsIn(description, OWN_TRANSFER)) return true;
  for (const tail of ownTails) {
    if (tail === accountTail) continue;
    if (new RegExp(`(?<![0-9])${tail}(?![0-9])`).test(description)) return true;
  }
  return false;
}

/**
 * MUT-1804 (R18): whether a confirmed row is one no books record stands for by design: a bank row paying a card issuer
 * (the card's own statement holds the purchases) or a transfer between the profile's own accounts. Rules 2 and 3 above.
 */
export function noBooksRecordExpected(row: { description: string; direction: 1 | -1 }, kind: StatementKind, accountTail: string | null, ownTails: ReadonlySet<string>): boolean {
  if (kind === 'bank' && row.direction === -1 && wordsIn(row.description, CARD_PAYMENT)) return true;
  return isOwnTransfer(row.description, accountTail, ownTails);
}

/** The vendor's last category by a fuzzy name match (vendor memory). MUT-1361 also runs it on the AI's clean name. */
export function vendorCategoryOf(description: string, vendors: SuggestContext['vendors']): string | null {
  const key = vendorNameKey(description);
  if (!key) return null;
  let best: { score: number; categoryId: string } | null = null;
  for (const vendor of vendors) {
    const vendorKey = vendorNameKey(vendor.name);
    if ([...vendorKey].length < MIN_VENDOR_KEY_FOR_PARTIAL) continue;
    const score = Math.max(scoreVendorName(vendorKey, key), scoreVendorName(key, vendorKey));
    if (score >= FUZZY_SUGGESTION_FLOOR && (!best || score > best.score)) best = { score, categoryId: vendor.categoryId };
  }
  return best?.categoryId ?? null;
}

function clientOf(description: string, context: SuggestContext): string | null {
  const folded = foldForMatch(description).replace(/\s+/g, ' ').trim();
  // Earlier payments: the same text as their reference or note.
  const paid = new Set(context.payments.filter((p) => p.text.length >= 4 && (folded === p.text || folded.includes(p.text))).map((p) => p.customerId));
  if (paid.size === 1) return [...paid][0]!;
  if (paid.size > 1) return null;
  // Else exactly one client whose name the row names.
  const named = context.customers.filter((c) => {
    const key = foldForMatch(c.name).replace(/\s+/g, ' ').trim();
    return [...key].length >= MIN_VENDOR_KEY_FOR_PARTIAL && folded.includes(key);
  });
  return named.length === 1 ? named[0]!.id : null;
}

/** The text of an earlier payment as `clientOf` compares it. */
export function paymentText(reference: string | null, notes: string | null): string[] {
  return [reference, notes].flatMap((t) => (t ? [foldForMatch(t).replace(/\s+/g, ' ').trim()] : []));
}

function matchesOf(rows: Array<{ item: SuggestCandidate; match: MatchResult }>): RowMatch[] {
  return rows.slice(0, MAX_MATCHES).map(({ item, match }) => ({
    kind: item.kind ?? 'expense',
    id: item.id,
    score: Math.round(match.score * 1000) / 1000,
    daysApart: match.daysApart,
    reasons: match.reasons,
    vendorMatch: match.vendorMatch,
    occurredOn: item.occurredOn,
    vendor: item.vendor,
  }));
}

interface RowInput {
  rowKey: string;
  date: string;
  description: string;
  /** Unsigned. */
  amountMinor: bigint;
  currency: string;
  /** 1 money in, -1 money out, null when the reader could not tell. */
  direction: 1 | -1 | null;
}

const isReceipt = (c: SuggestCandidate) => c.kind === 'receipt';

/** Expenses ranked first, then the receipts no earlier row took: a receipt that is also an expense must not make it twice. */
function rankedLinks(probe: Parameters<typeof rankMatches>[0], context: SuggestContext, taken: ReadonlySet<string>) {
  const expenses = rankMatches(probe, context.candidates.filter((c) => !isReceipt(c)));
  const receipts = rankMatches(probe, context.candidates.filter((c) => isReceipt(c) && !taken.has(c.id)));
  return [...expenses, ...receipts];
}

function suggestRow(row: RowInput, kind: StatementKind, accountTail: string | null, context: SuggestContext, taken: Set<string>): RowResult {
  const done = (suggestion: RowSuggestion, matches: RowMatch[] = []): RowResult => ({ rowKey: row.rowKey, suggestion, matches });
  const prior = context.priorKeys.get(rowKeyHash(row.rowKey));
  if (prior) return done({ choice: 'SKIP', reason: 'dup', statementMonth: prior.statementMonth });
  if (kind === 'bank' && row.direction === -1 && wordsIn(row.description, CARD_PAYMENT)) return done({ choice: 'SKIP', reason: 'cardTotal' });
  if (row.direction !== null && isOwnTransfer(row.description, accountTail, context.ownTails)) return done({ choice: 'SKIP', reason: 'own' });
  if (row.direction === null) return done({ choice: 'SKIP', reason: 'sign' });

  const probe = { amountMinor: row.amountMinor, currency: row.currency, occurredOn: row.date as IsoDate, vendor: row.description };
  if (row.direction === -1) {
    const ranked = rankedLinks(probe, context, taken);
    const best = ranked[0];
    if (best) {
      if (isReceipt(best.item)) taken.add(best.item.id);
      return done({ choice: 'LINK', reason: 'match', link: { kind: best.item.kind ?? 'expense', id: best.item.id } }, matchesOf(ranked));
    }
    const categoryId = vendorCategoryOf(row.description, context.vendors);
    return done({ choice: 'EXPENSE', reason: null, ...(categoryId ? { categoryId } : {}) });
  }

  // Money in: a refund of an earlier expense of the same vendor and amount (any earlier date in the statement's window).
  const refunded = context.candidates
    .filter((c) => !isReceipt(c) && c.currency === row.currency && c.amountMinor === row.amountMinor && c.occurredOn <= row.date)
    .map((item) => ({ item, match: matchScore(probe, item) }))
    .filter((r) => r.match.vendorMatch === 'similar')
    .sort((a, b) => b.match.score - a.match.score);
  if (refunded[0]) {
    const { item } = refunded[0];
    return done({ choice: 'EXPENSE', reason: 'refund', ...(item.categoryId ? { categoryId: item.categoryId } : {}) });
  }
  if (context.malafat) return done({ choice: 'SKIP', reason: 'malafat' });
  const customerId = clientOf(row.description, context);
  return done({ choice: 'INCOME', reason: null, ...(customerId ? { customerId } : {}) });
}

export function suggest(reading: StatementReading, context: SuggestContext): StatementSuggestions {
  // MUT-1831: a receipt becomes one expense, so it is suggested for one row only (the earliest in the reading's order).
  const taken = new Set<string>();
  const transactions = reading.transactions.map((t) => {
    const signed = BigInt(t.amountMinor);
    return suggestRow({ rowKey: t.rowKey, date: t.date, description: t.description, amountMinor: signed < 0n ? -signed : signed, currency: t.currency, direction: signed < 0n ? -1 : 1 }, reading.kind, reading.accountTail, context, taken);
  });
  const undecided = (reading.undecided ?? []).map((u) =>
    suggestRow({ rowKey: u.rowKey, date: u.date, description: u.description, amountMinor: BigInt(u.amountMinor), currency: u.currency, direction: null }, reading.kind, reading.accountTail, context, taken),
  );
  return { transactions, undecided };
}

/** The earliest and latest row date of a reading, or null when it has none (the candidates' query window). */
export function dateRangeOf(reading: StatementReading): { from: IsoDate; to: IsoDate } | null {
  const dates = [...reading.transactions.map((t) => t.date), ...(reading.undecided ?? []).map((u) => u.date)].filter((d) => isIsoDate(d)).sort();
  const first = dates[0];
  const last = dates.at(-1);
  return first && last ? { from: first, to: last } : null;
}
