import type { DocumentNumber } from '../expenses/identifiers.js';
import { createHash } from 'node:crypto';
import { chequeWindow } from '../books-check/reconcile.js';
import { daysBetween, isIsoDate, type IsoDate } from '../dates.js';
import { foldForMatch } from '../receipts/extract/normalize.js';
import { MATCH_DATE_WINDOW_DAYS, MIN_VENDOR_KEY_FOR_PARTIAL, matchScore, rankMatches, type MatchReason, type MatchResult, type VendorMatch } from '../expenses/similarity.js';
import type { ChequeState } from '../repositories/ports.js';
import { FUZZY_SUGGESTION_FLOOR, scoreVendorName, vendorNameKey } from '../vendors/keys.js';
import { REFUND_WORDS } from './refund-words.js';
import type { StatementKind, StatementReading } from './types.js';
import { readBankText } from '../vendors/bank-text.js';

/**
 * MUT-792 (epic MUT-790): what to suggest for each row of a statement reading. Pure: no I/O, nothing logged, nothing
 * written. The caller (routes/bank-statements.ts) fetches the profile's candidates once and hands them in.
 *
 * Rules, in order (the first that applies wins):
 *   1. the row key was already taken from an earlier statement      SKIP   dup (with that statement's month)
 *   2. a bank row paying a card issuer (the card's own statement
 *      holds the purchases)                                         SKIP   cardTotal
 *   3. a transfer between the profile's own accounts                SKIP   own
 *   4. a row whose sign the reader could not read                   SKIP   sign (payments of its amount listed)
 *   5. another confirmed statement brought a row of the same day,
 *      amount, currency and direction (MUT-2558)                    SKIP   dup, `probable`
 *   6. money out, the same purchase as an entry (MUT-437 matcher)   LINK   match
 *      (an expense first; else, MUT-1831, a To-review receipt no earlier row of the statement took)
 *   7. money out                                                    EXPENSE (category from the vendor's last one)
 *   8. money in, the same vendor and amount as an entry; on a card
 *      statement every money in (MUT-2558)                          EXPENSE refund (negative expense)
 *   9. money in on a Malafat-fed profile                            SKIP   malafat
 *  10. money in, a payment already recorded (MUT-2558, ADR-760)     LINK   match when one clearly fits,
 *                                                                   SKIP   choose when the person must say which
 *  11. money in                                                     INCOME (client from earlier payments or the name)
 */

export type SuggestedChoice = 'EXPENSE' | 'INCOME' | 'LINK' | 'SKIP';
export type SuggestionReason = 'dup' | 'cardTotal' | 'own' | 'sign' | 'refund' | 'malafat' | 'match' | 'choose';
/** MUT-1831: a row links to an expense, or to a To-review receipt (Confirm approves it as the row's expense). MUT-2558: money in, to a recorded payment. */
export type LinkKind = 'expense' | 'receipt' | 'payment';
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
  /** MUT-2558, for `dup`: told by the day, amount, currency and direction alone, not by the row's own key. */
  probable?: true;
  /** MUT-2558, for `refund`: the expense the money came back for, when one fits (also in `matches`). Absent: none found. */
  refundOf?: { kind: 'expense'; id: string };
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
  /** MUT-2764: the number both documents carry, when one decided. */
  sameNumber?: { kind: string; value: string };
  occurredOn: IsoDate;
  /** The expense's or receipt's vendor; a payment's client. */
  vendor: string | null;
}

/** MUT-2558: a recorded payment (POSTED, on no statement yet) money in may already be. */
export interface PaymentCandidate {
  id: string;
  /** What reached the bank, in minor units: the amount less what was withheld at source. */
  amountMinor: bigint;
  currency: string;
  receivedOn: IsoDate;
  customerId: string | null;
  customerName: string | null;
  /** Its reference and note, as `paymentText` gives them. */
  texts: readonly string[];
  cheque: { maturityOn: IsoDate; handedOn: IsoDate; state: ChequeState } | null;
  createdAt: Date;
}

/** MUT-2558: a row of another confirmed statement, as the bank printed its day and money. */
export interface ConfirmedStatementRow {
  readId: string;
  /** YYYY-MM of that statement. */
  statementMonth: string;
  date: string;
  /** Signed, minor units. */
  amountMinor: string;
  currency: string;
}

/** MUT-2558: what the person already chose for a row: it takes the payment it links to and competes for no other. */
export interface DecidedRow {
  choice: SuggestedChoice | null;
  link: EntryLink | null;
  /** The client the person gave the row. */
  customerId?: string | null;
  updatedAt: Date;
}

/** MUT-2768: the vendor behind a row's text. `name` only when certain; `categoryId` the one its last charges here share. */
export interface RowVendor {
  name: string | null;
  /** The name to look categories up by, certain or not; null: the text names no vendor. */
  bare: string | null;
  categoryId: string | null;
}

/** Without the person's history: known billing names only. */
export function rowVendorOf(description: string): RowVendor {
  const read = readBankText(description);
  return { name: read.known ? read.vendorName : null, bare: read.vendorName, categoryId: null };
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
  /** MUT-2764: what is printed on its papers. */
  numbers?: DocumentNumber[];
}

export interface SuggestContext {
  /** MUT-2764: row key → the numbers on the receipt the line came with. A bank row's own reference is not one. */
  rowNumbers?: ReadonlyMap<string, DocumentNumber[]>;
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
  /** MUT-2622: what the person paid themselves from a business (Pay yourself), on their own You: already recorded. */
  ownPaid?: ReadonlyArray<{ amountMinor: bigint; currency: string; occurredOn: IsoDate }>;
  /** MUT-2558: absent: none (an agent's lines, or a caller who may not read payments). */
  recorded?: readonly PaymentCandidate[];
  confirmedRows?: readonly ConfirmedStatementRow[];
  /** MUT-2768: the vendor behind a row's text, from the person's own names and history; absent: `rowVendorOf`. */
  vendorOf?: (description: string) => RowVendor;
}

export interface RowResult {
  rowKey: string;
  suggestion: RowSuggestion;
  matches: RowMatch[];
}

export interface StatementSuggestions {
  transactions: RowResult[];
  undecided: RowResult[];
  /** MUT-2558: rows chosen Income before a payment that fits them was recorded: that choice no longer answers the row. */
  outdated: string[];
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

/** MUT-2558: how a statement whose kind was not read says money back. Never read on a bank's: there a credit is any deposit. */
const MONEY_BACK = REFUND_WORDS.map((w) => foldForMatch(w));

/** MUT-2558: a payment is looked for this many days either side of the row; a cheque in its own window. */
export const PAYMENT_WINDOW_DAYS = 7;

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
    ...(match.sameNumber ? { sameNumber: { kind: match.sameNumber.kind, value: match.sameNumber.value } } : {}),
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

interface PaymentFit {
  item: PaymentCandidate;
  daysApart: number;
  /** The row names this payment's client, or prints its reference. */
  named: boolean;
  /** The row names another client. */
  other: boolean;
  /** Good enough alone: near in time, or a cheque that went to the bank. */
  clear: boolean;
}

const foldedText = (text: string) => foldForMatch(text).replace(/\s+/g, ' ').trim();

function paymentFits(row: RowInput, context: SuggestContext): PaymentFit[] {
  const text = foldedText(row.description);
  const client = clientOf(row.description, context);
  return (context.recorded ?? [])
    .filter((p) => p.currency === row.currency && p.amountMinor === row.amountMinor)
    .flatMap((item): PaymentFit[] => {
      const due = item.cheque && item.cheque.maturityOn > item.cheque.handedOn ? item.cheque.maturityOn : item.receivedOn;
      const daysApart = Math.abs(daysBetween(due, row.date as IsoDate));
      if (item.cheque) {
        const window = chequeWindow({ direction: 'RECEIVED', maturityOn: item.cheque.maturityOn, handedOn: item.cheque.handedOn });
        if (row.date < window.from || row.date > window.to) return [];
      } else if (daysApart > PAYMENT_WINDOW_DAYS) return [];
      const name = item.customerName ? foldedText(item.customerName) : '';
      const named = (client !== null && client === item.customerId) || ([...name].length >= MIN_VENDOR_KEY_FOR_PARTIAL && text.includes(name)) || item.texts.some((t) => t.length >= 4 && text.includes(t));
      const clear = item.cheque ? item.cheque.state === 'DEPOSITED' || item.cheque.state === 'CLEARED' : daysApart <= MATCH_DATE_WINDOW_DAYS;
      return [{ item, daysApart, named, other: !named && client !== null && item.customerId !== null, clear }];
    })
    .sort(betterFit);
}

/** The client named first, then the nearest day; the id keeps the order the same every time. */
const betterFit = (a: PaymentFit, b: PaymentFit) => Number(b.named) - Number(a.named) || a.daysApart - b.daysApart || a.item.id.localeCompare(b.item.id);

/** The one payment a row clearly is, or null: none, or the person must say. */
function clearFit(fits: readonly PaymentFit[]): PaymentFit | null {
  const named = fits.filter((f) => f.named);
  if (named.length === 1) return named[0]!;
  const [only] = fits;
  return fits.length === 1 && only!.clear && !only!.other ? only! : null;
}

function paymentMatches(fits: readonly PaymentFit[]): RowMatch[] {
  return fits.slice(0, MAX_MATCHES).map(({ item, daysApart, named, other }) => ({
    kind: 'payment',
    id: item.id,
    score: Math.round(((named ? 2 : 0) + 1 / (1 + daysApart)) * 1000) / 1000,
    daysApart,
    reasons: ['currency', 'amount', 'date', ...(named ? (['vendor'] as const) : [])],
    vendorMatch: named ? 'similar' : other ? 'different' : 'unknown',
    occurredOn: item.receivedOn,
    vendor: item.customerName,
  }));
}

/** What earlier rows of the statement took, and what other statements already brought. */
interface Taken {
  receipts: Set<string>;
  /** Expenses a card refund was already put against. */
  refunded: Set<string>;
  /** Indexes of `ownPaid` a row already took. */
  ownPaid: Set<number>;
  /** How many rows other confirmed statements still cover, by `sameMoneyKey`. */
  confirmed: Map<string, { left: number; statementMonth: string }>;
}

/** Money in that is income or a payment already recorded: settled once every row of the statement is known. */
interface MoneyInRow {
  rowKey: string;
  description: string;
  fits: PaymentFit[];
}

const sameMoneyKey = (date: string, signedMinor: bigint, currency: string) => `${date}|${signedMinor}|${currency}`;
const signedOf = (row: RowInput) => (row.direction === -1 ? -row.amountMinor : row.amountMinor);

/** The most such rows any one other statement has: two equal purchases in one statement cover two here, one covers one. */
function confirmedRowsOf(rows: readonly RowInput[], context: SuggestContext): Taken['confirmed'] {
  const perRead = new Map<string, { key: string; count: number; statementMonth: string }>();
  for (const r of context.confirmedRows ?? []) {
    const key = sameMoneyKey(r.date, BigInt(r.amountMinor), r.currency);
    const at = `${r.readId}|${key}`;
    const seen = perRead.get(at);
    if (seen) seen.count += 1;
    else perRead.set(at, { key, count: 1, statementMonth: r.statementMonth });
  }
  const out: Taken['confirmed'] = new Map();
  for (const { key, count, statementMonth } of perRead.values()) if (count > (out.get(key)?.left ?? 0)) out.set(key, { left: count, statementMonth });
  // A row known by its own key is one of them already.
  for (const row of rows) {
    const group = row.direction !== null && context.priorKeys.has(rowKeyHash(row.rowKey)) ? out.get(sameMoneyKey(row.date, signedOf(row), row.currency)) : undefined;
    if (group) group.left -= 1;
  }
  return out;
}

/** The expenses a refund may be for: the same vendor at any earlier date; on a card, else any vendor within the matcher's days. */
function refundedExpenses(row: RowInput, isCard: boolean, context: SuggestContext, taken: Taken) {
  const probe = { amountMinor: row.amountMinor, currency: row.currency, occurredOn: row.date as IsoDate, vendor: row.description };
  const scored = context.candidates
    .filter((c) => !isReceipt(c) && c.currency === row.currency && c.amountMinor === row.amountMinor && !(isCard && taken.refunded.has(c.id)))
    .map((item) => ({ item, match: matchScore(probe, item) }))
    .sort((a, b) => b.match.score - a.match.score);
  const similar = scored.filter((r) => r.match.vendorMatch === 'similar' && r.item.occurredOn <= row.date);
  if (similar.length > 0 || !isCard) return { fits: similar, one: similar[0] ?? null };
  const near = scored.filter((r) => r.match.matches);
  return { fits: near, one: near.length === 1 ? near[0]! : null };
}

function suggestRow(row: RowInput, kind: StatementKind, accountTail: string | null, context: SuggestContext, taken: Taken): RowResult | MoneyInRow {
  const done = (suggestion: RowSuggestion, matches: RowMatch[] = []): RowResult => ({ rowKey: row.rowKey, suggestion, matches });
  const prior = context.priorKeys.get(rowKeyHash(row.rowKey));
  if (prior) return done({ choice: 'SKIP', reason: 'dup', statementMonth: prior.statementMonth });
  if (kind === 'bank' && row.direction === -1 && wordsIn(row.description, CARD_PAYMENT)) return done({ choice: 'SKIP', reason: 'cardTotal' });
  if (row.direction !== null && isOwnTransfer(row.description, accountTail, context.ownTails)) return done({ choice: 'SKIP', reason: 'own' });
  if (row.direction === null) return done({ choice: 'SKIP', reason: 'sign' }, context.malafat ? [] : paymentMatches(paymentFits(row, context)));
  const confirmed = taken.confirmed.get(sameMoneyKey(row.date, signedOf(row), row.currency));
  if (confirmed && confirmed.left > 0) {
    confirmed.left -= 1;
    return done({ choice: 'SKIP', reason: 'dup', statementMonth: confirmed.statementMonth, probable: true });
  }

  if (row.direction === -1) {
    const vendor = (context.vendorOf ?? rowVendorOf)(row.description);
    const named = vendor.name ? { vendor: vendor.name } : {};
    const ranked = rankedLinks({ amountMinor: row.amountMinor, currency: row.currency, occurredOn: row.date as IsoDate, vendor: vendor.name ?? row.description, numbers: context.rowNumbers?.get(row.rowKey) }, context, taken.receipts);
    const best = ranked[0];
    if (best) {
      if (isReceipt(best.item)) taken.receipts.add(best.item.id);
      return done({ choice: 'LINK', reason: 'match', link: { kind: best.item.kind ?? 'expense', id: best.item.id }, ...named }, matchesOf(ranked));
    }
    const categoryId = vendor.categoryId ?? (vendor.bare ? vendorCategoryOf(vendor.bare, context.vendors) : null) ?? vendorCategoryOf(row.description, context.vendors);
    return done({ choice: 'EXPENSE', reason: null, ...(categoryId ? { categoryId } : {}), ...named });
  }

  const fits = context.malafat ? [] : paymentFits(row, context);
  const isCard = kind === 'card' || (kind === 'unknown' && wordsIn(row.description, MONEY_BACK));
  const refund = refundedExpenses(row, isCard, context, taken);
  if (isCard || refund.one) {
    const payments = paymentMatches(fits);
    // The same text names an earlier vendor and the client of a payment that fits: the person says which.
    if (!isCard && fits.some((f) => f.named)) return done({ choice: 'SKIP', reason: 'choose' }, payments);
    const one = refund.one?.item;
    if (one) taken.refunded.add(one.id);
    return done(
      { choice: 'EXPENSE', reason: 'refund', ...(one?.categoryId ? { categoryId: one.categoryId } : {}), ...(one ? { refundOf: { kind: 'expense' as const, id: one.id } } : {}) },
      [...matchesOf(refund.fits), ...payments],
    );
  }
  if (context.malafat) return done({ choice: 'SKIP', reason: 'malafat' });
  // MUT-2622: the person's own transfer from their business, recorded as Pay yourself: income already, so not twice.
  if (row.direction === 1) {
    const paid = (context.ownPaid ?? []).findIndex((w, i) => !taken.ownPaid.has(i) && w.currency === row.currency && w.amountMinor === row.amountMinor && Math.abs(daysBetween(w.occurredOn, row.date as IsoDate)) <= PAYMENT_WINDOW_DAYS);
    if (paid >= 0) {
      taken.ownPaid.add(paid);
      return done({ choice: 'SKIP', reason: 'own' });
    }
  }
  return { rowKey: row.rowKey, description: row.description, fits };
}

/**
 * The payments that fit a row, read with the client the person chose for its income: that client's may be this money
 * whoever the bank names, and one of a client neither of them named is somebody else's.
 */
function asChosen(fits: readonly PaymentFit[], d: DecidedRow | undefined): readonly PaymentFit[] {
  if (d?.choice !== 'INCOME' || d.customerId == null) return fits;
  return fits.map((f) => (f.item.customerId === d.customerId ? { ...f, other: false } : f.item.customerId !== null && !f.named ? { ...f, other: true } : f));
}

/** The payments recorded after the person chose Income: they never saw them, so the row asks again. */
const paidSince = (fits: readonly PaymentFit[], d: DecidedRow | undefined) => (d?.choice === 'INCOME' ? asChosen(fits, d).filter((f) => !f.other && f.item.createdAt > d.updatedAt) : []);

/** What an outdated row links to by itself: never a payment the person saw and left, and only their own client's when they chose one. */
function clearSince(fits: readonly PaymentFit[], d: DecidedRow): PaymentFit | null {
  const since = paidSince(fits, d);
  if (d.customerId != null) return since.length === 1 && since[0]!.item.customerId === d.customerId ? { ...since[0]!, named: true } : null;
  const fit = clearFit(fits);
  return fit && since.includes(fit) ? fit : null;
}

/**
 * MUT-2558: money in against the payments already recorded. A payment is one row's: the person's own link takes it first,
 * then the row that fits it best. "Several fit" is judged before anything is taken, so choosing one row's payment never
 * links another row by itself.
 */
function settleMoneyIn(rows: readonly MoneyInRow[], context: SuggestContext, decided: ReadonlyMap<string, DecidedRow>): { results: Map<string, RowResult>; outdated: string[] } {
  const chosen = new Map<string, string>();
  for (const [rowKey, d] of decided) if (d.choice === 'LINK' && d.link?.kind === 'payment') chosen.set(d.link.id, rowKey);
  const free = (row: MoneyInRow) => row.fits.filter((f) => (chosen.get(f.item.id) ?? row.rowKey) === row.rowKey);
  const outdated = new Set(rows.filter((row) => paidSince(free(row), decided.get(row.rowKey)).length > 0).map((row) => row.rowKey));
  const competes = (row: MoneyInRow) => !decided.get(row.rowKey)?.choice || outdated.has(row.rowKey);
  const wants = (row: MoneyInRow) => {
    const fit = outdated.has(row.rowKey) ? clearSince(row.fits, decided.get(row.rowKey)!) : clearFit(row.fits);
    return fit && free(row).some((f) => f.item.id === fit.item.id) ? fit : null;
  };
  const takenBy = new Map<string, string>(chosen);
  const claims = rows.filter(competes).flatMap((row) => {
    const fit = wants(row);
    return fit ? [{ row, fit }] : [];
  });
  // A stable sort: on a tie the earlier row of the statement keeps it.
  for (const { row, fit } of claims.sort((a, b) => Number(b.fit.named) - Number(a.fit.named) || a.fit.daysApart - b.fit.daysApart)) if (!takenBy.has(fit.item.id)) takenBy.set(fit.item.id, row.rowKey);

  const results = new Map<string, RowResult>();
  for (const row of rows) {
    const mine = (f: PaymentFit) => (takenBy.get(f.item.id) ?? row.rowKey) === row.rowKey;
    const matches = paymentMatches(free(row));
    const fit = wants(row);
    const customerId = clientOf(row.description, context);
    const suggestion: RowSuggestion =
      fit && mine(fit)
        ? { choice: 'LINK', reason: 'match', link: { kind: 'payment', id: fit.item.id } }
        : (outdated.has(row.rowKey) ? paidSince(free(row), decided.get(row.rowKey)) : free(row)).some((f) => mine(f) && !f.other)
          ? { choice: 'SKIP', reason: 'choose' }
          : { choice: 'INCOME', reason: null, ...(customerId ? { customerId } : {}) };
    results.set(row.rowKey, { rowKey: row.rowKey, suggestion, matches });
  }
  // Another row took the payment: what the person chose still stands.
  return { results, outdated: [...outdated].filter((key) => results.get(key)!.suggestion.choice !== 'INCOME') };
}

export function suggest(reading: StatementReading, context: SuggestContext, decided: ReadonlyMap<string, DecidedRow> = new Map()): StatementSuggestions {
  const rows = reading.transactions.map((t): RowInput => {
    const signed = BigInt(t.amountMinor);
    return { rowKey: t.rowKey, date: t.date, description: t.description, amountMinor: signed < 0n ? -signed : signed, currency: t.currency, direction: signed < 0n ? -1 : 1 };
  });
  // MUT-1831: a receipt becomes one expense, so it is suggested for one row only (the earliest in the reading's order).
  const taken: Taken = { receipts: new Set(), refunded: new Set(), ownPaid: new Set(), confirmed: confirmedRowsOf(rows, context) };
  const first = rows.map((row) => suggestRow(row, reading.kind, reading.accountTail, context, taken));
  const { results, outdated } = settleMoneyIn(first.filter((r): r is MoneyInRow => 'fits' in r), context, decided);
  const transactions = first.map((r) => ('fits' in r ? results.get(r.rowKey)! : r));
  const unsigned = (reading.undecided ?? []).map((u): RowInput => ({ rowKey: u.rowKey, date: u.date, description: u.description, amountMinor: BigInt(u.amountMinor), currency: u.currency, direction: null }));
  const undecided = unsigned.map((row) => suggestRow(row, reading.kind, reading.accountTail, context, taken) as RowResult);
  const outdatedUnsigned = unsigned.filter((row) => context.malafat !== true && paidSince(paymentFits(row, context), decided.get(row.rowKey)).length > 0);
  return { transactions, undecided, outdated: [...outdated, ...outdatedUnsigned.map((r) => r.rowKey)] };
}

/** The earliest and latest row date of a reading, or null when it has none (the candidates' query window). */
export function dateRangeOf(reading: StatementReading): { from: IsoDate; to: IsoDate } | null {
  const dates = [...reading.transactions.map((t) => t.date), ...(reading.undecided ?? []).map((u) => u.date)].filter((d) => isIsoDate(d)).sort();
  const first = dates[0];
  const last = dates.at(-1);
  return first && last ? { from: first, to: last } : null;
}
