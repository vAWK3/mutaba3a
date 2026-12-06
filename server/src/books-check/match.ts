import { daysBetween, type IsoDate } from '../dates.js';
import { MIN_VENDOR_KEY_FOR_PARTIAL } from '../expenses/similarity.js';
import { registrationKey, scoreVendorName, vendorNameKey } from '../vendors/keys.js';
import type { AmountMatch, Candidate, SnapConversion, SnapExpense, SnapVendor } from './types.js';

/**
 * MUT-1060 (plan D3, D4): how a receipt is matched to an expense. Pure; no I/O, no clock. The index buckets candidates
 * by (currency, amount) and keeps each currency's expenses sorted by amount, so a probe costs a few map reads and two
 * binary searches, never a scan of the profile (plan D17).
 */

/** The window: expense date − receipt date ∈ [−3, +10] days (paid a little before, or typed in up to ten days late). */
export const WINDOW_BEFORE_DAYS = 3;
export const WINDOW_AFTER_DAYS = 10;
/** No date read off the receipt: anchored on its upload day, −30 to +3 days, and never EXACT. */
export const UNDATED_BEFORE_DAYS = 30;
export const UNDATED_AFTER_DAYS = 3;
/** Both sides carry a time (MUT-1059): further apart than this is not the same payment. */
export const TIME_WINDOW_MINUTES = 90;
/** A conversion counts for an expense when it is this many days from it, or fewer. */
export const CONVERSION_DAYS = 3;
/** A typing slip: |Δ| at most 1% (or transposed digits, a dropped decimal). */
export const SLIP_RATIO_PERCENT = 1n;
/** FX: the converted total within ±2% of the expense. */
export const FX_TOLERANCE = 0.02;
/** `scoreVendorName` at or above this is the same vendor (a prefix of a name, both ways); below is only similar. */
export const VENDOR_EQUAL_SCORE = 0.9;
/** MUT-1306 (ADR-432 Amendment 2): with no vendor to compare, an exact match is sure only this many days apart, or fewer. */
export const UNKNOWN_VENDOR_MAX_DAYS = 1;

const EXPONENT: Readonly<Record<string, number>> = { ILS: 2, USD: 2, EUR: 2, GBP: 2, JOD: 3 };
const exponentOf = (currency: string): number => EXPONENT[currency] ?? 2;

/** Document numbers compare on letters and digits, upper case, without a leading `INV-`, `Receipt-`, `Invoice-`… */
export function normalizeDocumentNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.normalize('NFKC').toUpperCase().trim();
  s = s.replace(/^(?:TAX\s*INVOICE|INVOICE|RECEIPT|INV|RCPT|NO\.?|#)[\s.#:-]*/u, '');
  s = s.replace(/[^\p{L}\p{N}]/gu, '');
  return s.length >= 3 ? s : null;
}

const SYMBOL: Readonly<Record<string, string>> = { $: 'USD', '€': 'EUR', '£': 'GBP' };
const CODE = '(USD|EUR|GBP|JOD|ILS|\\$|€|£)';
const NUMBER = '(\\d+(?:[.,]\\d{1,3})?)';
const CODE_FIRST = new RegExp(`${CODE}\\s?${NUMBER}`, 'giu');
const NUMBER_FIRST = new RegExp(`${NUMBER}\\s?${CODE}`, 'giu');

function toMinor(text: string, currency: string): bigint | null {
  const [whole, frac = ''] = text.replace(',', '.').split('.');
  const exp = exponentOf(currency);
  if (frac.length > exp) return null;
  return BigInt(whole!) * 10n ** BigInt(exp) + BigInt((frac + '0'.repeat(exp)).slice(0, exp) || '0');
}

/** Original amounts written in an expense's notes ("USD 20.00", "$20", "20 USD"), as minor units of their currency. */
export function notesAmounts(notes: string | null): Array<{ currency: string; minor: bigint }> {
  if (!notes) return [];
  const out = new Map<string, { currency: string; minor: bigint }>();
  const add = (code: string, number: string) => {
    const currency = SYMBOL[code] ?? code.toUpperCase();
    const minor = toMinor(number, currency);
    if (minor !== null && minor > 0n) out.set(`${currency}|${minor}`, { currency, minor });
  };
  for (const m of notes.matchAll(CODE_FIRST)) add(m[1]!, m[2]!);
  for (const m of notes.matchAll(NUMBER_FIRST)) add(m[2]!, m[1]!);
  return [...out.values()];
}

/** Two adjacent digits swapped (153.30 for 153.03), a dropped decimal (×10, ×100), or within 1%. Equal is not a slip. */
export function isTypingSlip(a: bigint, b: bigint): boolean {
  if (a === b || a <= 0n || b <= 0n) return false;
  if (a === b * 10n || a === b * 100n || b === a * 10n || b === a * 100n) return true;
  const diff = a > b ? a - b : b - a;
  const big = a > b ? a : b;
  if (diff * 100n <= big * SLIP_RATIO_PERCENT) return true;
  const sa = a.toString();
  const sb = b.toString();
  if (sa.length !== sb.length) return false;
  const differ: number[] = [];
  for (let i = 0; i < sa.length; i += 1) if (sa[i] !== sb[i]) differ.push(i);
  return differ.length === 2 && differ[1] === differ[0]! + 1 && sa[differ[0]!] === sb[differ[1]!] && sa[differ[1]!] === sb[differ[0]!];
}

/** The probe's side of a vendor comparison. */
export interface ProbeVendor {
  name: string | null;
  registrationNo: string | null;
}

/**
 * How sure the vendors are the same, 0..1; null when either side has none (unknown never excludes, plan D2). 1 for a
 * registration number or a name of the expense's linked vendor; otherwise `scoreVendorName` both ways (a key under 3
 * letters only counts when equal, as similarity.ts).
 */
export function vendorScore(probe: ProbeVendor, expense: Pick<SnapExpense, 'vendor' | 'vendorId'>, vendors: ReadonlyMap<string, SnapVendor>): number | null {
  const linked = expense.vendorId ? vendors.get(expense.vendorId) : undefined;
  const reg = registrationKey(probe.registrationNo);
  if (reg && linked?.registrationKey === reg) return 1;
  const key = probe.name ? vendorNameKey(probe.name) : '';
  if (key && linked?.nameKeys.includes(key)) return 1;
  const other = expense.vendor ? vendorNameKey(expense.vendor) : '';
  if (!key || !other) return reg && linked?.registrationKey ? 0 : null;
  if (key === other) return 1;
  if (Math.min([...key].length, [...other].length) < MIN_VENDOR_KEY_FOR_PARTIAL) return 0;
  return Math.max(scoreVendorName(key, other), scoreVendorName(other, key));
}

/** What a receipt (or a pair of receipts of one payment) brings to the search. */
export interface Probe {
  date: IsoDate | null;
  receivedOn: IsoDate;
  time: string | null;
  totalMinor: bigint;
  currency: string;
  vendor: ProbeVendor;
}

export interface ScoredCandidate extends Candidate {
  daysApart: number;
  vendorScore: number | null;
}

const AMOUNT_RANK: Readonly<Record<AmountMatch, number>> = { exact: 5, conversion: 4, notes: 4, slip: 2, fx: 1 };
export const EXACT_AMOUNT_MATCHES: ReadonlySet<AmountMatch> = new Set<AmountMatch>(['exact', 'conversion', 'notes']);

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Candidates for receipts: every expense the caller allows (live, no receipt, not posted by a bill), bucketed once per run. */
export class ExpenseIndex {
  readonly #byAmount = new Map<string, SnapExpense[]>();
  readonly #byCurrency = new Map<string, SnapExpense[]>();
  readonly #byNotes = new Map<string, SnapExpense[]>();
  readonly #conversionsByLeg = new Map<string, Array<{ conversion: SnapConversion; other: { currency: string; minor: bigint } }>>();
  readonly #currencies: string[];
  /** MUT-1306: expenses that already have their receipt (never candidates), by (currency, amount), for `hasFiledTwin`. */
  readonly #filedByAmount = new Map<string, SnapExpense[]>();

  constructor(
    expenses: readonly SnapExpense[],
    conversions: readonly SnapConversion[],
    private readonly vendors: ReadonlyMap<string, SnapVendor>,
    private readonly fxRates: ReadonlyMap<string, number>,
    filed: readonly SnapExpense[] = [],
  ) {
    const push = <T>(map: Map<string, T[]>, key: string, value: T) => {
      const list = map.get(key);
      if (list) list.push(value);
      else map.set(key, [value]);
    };
    for (const e of expenses) {
      push(this.#byAmount, `${e.currency}|${e.amountMinor}`, e);
      push(this.#byCurrency, e.currency, e);
      for (const n of notesAmounts(e.notes)) if (n.currency !== e.currency) push(this.#byNotes, `${n.currency}|${n.minor}`, e);
    }
    for (const list of this.#byCurrency.values()) list.sort((a, b) => (a.amountMinor < b.amountMinor ? -1 : a.amountMinor > b.amountMinor ? 1 : a.id.localeCompare(b.id)));
    for (const c of conversions) {
      push(this.#conversionsByLeg, `${c.currency}|${c.amountMinor}`, { conversion: c, other: { currency: c.toCurrency, minor: c.toAmountMinor } });
      push(this.#conversionsByLeg, `${c.toCurrency}|${c.toAmountMinor}`, { conversion: c, other: { currency: c.currency, minor: c.amountMinor } });
    }
    this.#currencies = [...this.#byCurrency.keys()].sort();
    for (const e of filed) push(this.#filedByAmount, `${e.currency}|${e.amountMinor}`, e);
  }

  /**
   * MUT-1306: an expense that already has its receipt carries the probe's exact amount and currency inside its window.
   * Then the probe may be a second photo of that receipt, not the open expense's: with no vendor to tell, never sure.
   */
  hasFiledTwin(probe: Probe): boolean {
    return (this.#filedByAmount.get(`${probe.currency}|${probe.totalMinor}`) ?? []).some((e) => this.#inWindow(probe, e) !== null);
  }

  /** The (date, from, to) FX pairs a probe would need: one per other currency the profile's expenses are in. */
  fxPairsFor(probe: Pick<Probe, 'date' | 'receivedOn' | 'currency'>): Array<{ date: IsoDate; from: string; to: string }> {
    const date = probe.date ?? probe.receivedOn;
    return this.#currencies.filter((c) => c !== probe.currency).map((to) => ({ date, from: probe.currency, to }));
  }

  #inWindow(probe: Probe, e: SnapExpense): number | null {
    const anchor = probe.date ?? probe.receivedOn;
    const d = daysBetween(anchor, e.occurredOn);
    const [before, after] = probe.date ? [WINDOW_BEFORE_DAYS, WINDOW_AFTER_DAYS] : [UNDATED_BEFORE_DAYS, UNDATED_AFTER_DAYS];
    if (d < -before || d > after) return null;
    if (probe.date && probe.time && e.occurredTime) {
      const minutes = d * 1440 + minutesOf(e.occurredTime) - minutesOf(probe.time);
      if (Math.abs(minutes) > TIME_WINDOW_MINUTES) return null;
    }
    return d;
  }

  /** Expenses of `currency` with an amount in [lo, hi], by binary search. */
  #range(currency: string, lo: bigint, hi: bigint): SnapExpense[] {
    const list = this.#byCurrency.get(currency);
    if (!list) return [];
    let a = 0;
    let b = list.length;
    while (a < b) {
      const mid = (a + b) >> 1;
      if (list[mid]!.amountMinor < lo) a = mid + 1;
      else b = mid;
    }
    const out: SnapExpense[] = [];
    for (let i = a; i < list.length && list[i]!.amountMinor <= hi; i += 1) out.push(list[i]!);
    return out;
  }

  /** Every candidate for a probe, best first (amount kind, then nearest date, then vendor), one per expense. */
  candidates(probe: Probe): ScoredCandidate[] {
    const found = new Map<string, { expense: SnapExpense; match: AmountMatch; days: number }>();
    const offer = (e: SnapExpense, match: AmountMatch) => {
      const days = this.#inWindow(probe, e);
      if (days === null) return;
      const prev = found.get(e.id);
      if (!prev || AMOUNT_RANK[match] > AMOUNT_RANK[prev.match]) found.set(e.id, { expense: e, match, days });
    };
    const { currency, totalMinor } = probe;
    for (const e of this.#byAmount.get(`${currency}|${totalMinor}`) ?? []) offer(e, 'exact');
    for (const { conversion, other } of this.#conversionsByLeg.get(`${currency}|${totalMinor}`) ?? []) {
      for (const e of this.#byAmount.get(`${other.currency}|${other.minor}`) ?? []) {
        if (Math.abs(daysBetween(conversion.occurredOn, e.occurredOn)) <= CONVERSION_DAYS) offer(e, 'conversion');
      }
    }
    for (const e of this.#byNotes.get(`${currency}|${totalMinor}`) ?? []) offer(e, 'notes');
    // Slips: within 1% by range, then ×10/×100 and ÷10/÷100 and two adjacent digits swapped, each by exact amount.
    const onePercent = totalMinor / 100n;
    for (const e of this.#range(currency, totalMinor - onePercent, totalMinor + onePercent)) if (isTypingSlip(totalMinor, e.amountMinor)) offer(e, 'slip');
    for (const scaled of [totalMinor * 10n, totalMinor * 100n, totalMinor % 10n === 0n ? totalMinor / 10n : -1n, totalMinor % 100n === 0n ? totalMinor / 100n : -1n]) {
      if (scaled > 0n) for (const e of this.#byAmount.get(`${currency}|${scaled}`) ?? []) offer(e, 'slip');
    }
    for (const swapped of transpositions(totalMinor)) for (const e of this.#byAmount.get(`${currency}|${swapped}`) ?? []) offer(e, 'slip');
    // FX at the receipt's day's rate, ±2%, into every other currency the profile spends in.
    for (const pair of this.fxPairsFor(probe)) {
      const rate = this.fxRates.get(`${pair.date}|${pair.from}|${pair.to}`);
      if (rate === undefined) continue;
      const major = Number(totalMinor) / 10 ** exponentOf(currency);
      const expected = major * rate * 10 ** exponentOf(pair.to);
      const lo = BigInt(Math.ceil(expected * (1 - FX_TOLERANCE)));
      const hi = BigInt(Math.floor(expected * (1 + FX_TOLERANCE)));
      for (const e of this.#range(pair.to, lo, hi)) offer(e, 'fx');
    }
    return [...found.values()]
      .map(({ expense, match, days }) => {
        const v = vendorScore(probe.vendor, expense, this.vendors);
        const score = Math.round((AMOUNT_RANK[match] * 1000 + (100 - Math.min(Math.abs(days), 99)) + (v ?? 0) * 0.99) * 1000) / 1000;
        return { expenseId: expense.id, score, amountMatch: match, daysApart: days, vendorScore: v };
      })
      .sort((a, b) => b.score - a.score || a.expenseId.localeCompare(b.expenseId));
  }
}

/** Every amount with two adjacent digits swapped (no leading zero), for the transposition slip. */
export function transpositions(amount: bigint): bigint[] {
  const s = amount.toString();
  const out = new Set<bigint>();
  for (let i = 0; i + 1 < s.length; i += 1) {
    if (s[i] === s[i + 1]) continue;
    const t = s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2);
    if (t[0] !== '0') out.add(BigInt(t));
  }
  return [...out];
}
