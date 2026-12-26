import { addMonths, monthOf, type IsoMonth } from '../dates.js';
import { currencyExponent, type Currency } from '../money.js';
import type { ReceivedRow, SpentRow } from './vs-actual.js';

/**
 * MUT-1516 (ADR-743): budget lines proposed from what the profile already has. Pure; nothing is stored until the person
 * adds them. Per currency (ADR-004). Only full months count, so a half-finished month never drags a suggestion down.
 *
 * A category spent on in more than half of the last (up to) six full months is a monthly line at the median of those
 * months: the median, so one big purchase doesn't inflate it. Anything rarer is a line only when its months repeat
 * (every 2, 3, 4, 6 or 12), or when it is a cost that is yearly by nature (insurance). A one-off is never suggested.
 */
export const WINDOW_MONTHS = 6;
/** How far back a rhythm is looked for: a yearly cost needs last year's. */
export const LOOKBACK_MONTHS = 24;
/** Below this many full months of expenses the question sets open (the history is thin). */
export const RICH_MONTHS = 3;

/** Paid once a year by nature: one payment in the last twelve months is enough. Preset keys. */
const YEARLY_BY_NATURE: ReadonlySet<string> = new Set(['insurance', 'professional_liability_insurance', 'professional_association_fees']);

export interface DatedSpent extends SpentRow {
  /** The expense it is; a supplier credit has none. */
  id?: string;
  occurredOn: string;
  vendorId: string | null;
}

export interface DatedReceived extends ReceivedRow {
  receivedOn: string;
  /** MUT-2622: the payment, so one a month's answer took is not counted again. */
  id?: string;
}

/** A retainer's charge per month of the budget's year, in the customer's currency. */
export interface AgreedIncome {
  customerId: string;
  currency: string;
  amounts: Readonly<Record<IsoMonth, bigint>>;
}

export type Cadence = 'monthly' | 'everyMonths' | 'yearly';

export interface BudgetSuggestion {
  direction: 'IN' | 'OUT';
  currency: string;
  categoryId: string | null;
  customerId: string | null;
  cadence: Cadence;
  /** Months between two payments (1 for monthly, 12 for yearly). */
  intervalMonths: number;
  amounts: Record<IsoMonth, bigint>;
  source: 'SUGGESTED' | 'FROM_AGREEMENT';
  /** The same supplier at about the same amount, three months running or more. */
  repeating: boolean;
}

export interface BudgetSuggestions {
  history: 'none' | 'thin' | 'rich';
  /** Full months the monthly amounts were read from, at most WINDOW_MONTHS. */
  monthsUsed: number;
  suggestions: BudgetSuggestion[];
}

export interface SuggestInput {
  /** The current month in the profile's timezone; never read itself (it isn't over). */
  currentMonth: IsoMonth;
  budgetMonths: readonly IsoMonth[];
  spent: readonly DatedSpent[];
  received: readonly DatedReceived[];
  agreed: readonly AgreedIncome[];
  /** The preset a category came from, or null. */
  presetKeyOf(categoryId: string): string | null;
}

export function suggestBudget(input: SuggestInput): BudgetSuggestions {
  const { currentMonth, budgetMonths } = input;
  const full = (month: IsoMonth) => month < currentMonth && month >= addMonths(currentMonth, -LOOKBACK_MONTHS);
  const spent = input.spent.filter((r) => full(monthOf(r.occurredOn)));
  const received = input.received.filter((r) => full(monthOf(r.receivedOn)));
  const spentMonths = monthsSince(spent.map((r) => monthOf(r.occurredOn)), currentMonth);
  const spentWindow = lastMonths(currentMonth, Math.min(spentMonths, WINDOW_MONTHS));
  const repeats = new Set(repeatingCosts(spent, currentMonth).map((r) => `${r.categoryId}|${r.currency}`));

  const out: BudgetSuggestion[] = [];
  for (const rows of grouped(spent, (r) => `${r.categoryId}|${r.currency}`)) {
    const { categoryId, currency } = rows[0]!;
    const line = lineFrom(byMonth(rows, (r) => r.occurredOn), currency, spentWindow, budgetMonths, currentMonth, categoryId !== null && YEARLY_BY_NATURE.has(input.presetKeyOf(categoryId) ?? ''));
    if (line) out.push({ direction: 'OUT', currency, categoryId, customerId: null, source: 'SUGGESTED', repeating: repeats.has(`${categoryId}|${currency}`), ...line });
  }

  const income: BudgetSuggestion[] = input.agreed
    .filter((a) => Object.values(a.amounts).some((v) => v > 0n))
    .map((a) => ({ direction: 'IN', currency: a.currency, categoryId: null, customerId: a.customerId, source: 'FROM_AGREEMENT', repeating: false, amounts: { ...a.amounts }, ...cadenceOf(a.amounts, budgetMonths) }));
  // What an agreement already names isn't counted again in the general line.
  const agreed = new Set(input.agreed.map((a) => `${a.customerId}|${a.currency}`));
  const others = received.filter((r) => r.customerId === null || !agreed.has(`${r.customerId}|${r.currency}`));
  const receivedWindow = lastMonths(currentMonth, Math.min(monthsSince(received.map((r) => monthOf(r.receivedOn)), currentMonth), WINDOW_MONTHS));
  for (const rows of grouped(others, (r) => r.currency)) {
    const { currency } = rows[0]!;
    const line = lineFrom(byMonth(rows, (r) => r.receivedOn), currency, receivedWindow, budgetMonths, currentMonth, false);
    // Income is suggested only as a monthly figure: a rhythm seen in a few payments is a guess about customers.
    if (line?.cadence === 'monthly') income.push({ direction: 'IN', currency, categoryId: null, customerId: null, source: 'SUGGESTED', repeating: false, ...line });
  }

  return {
    history: spentMonths === 0 ? 'none' : spentMonths < RICH_MONTHS ? 'thin' : 'rich',
    monthsUsed: spentWindow.length,
    suggestions: [...out.sort(bySize), ...income.sort(bySize)],
  };
}

const total = (amounts: Readonly<Record<IsoMonth, bigint>>) => Object.values(amounts).reduce((a, b) => a + b, 0n);

function bySize(a: BudgetSuggestion, b: BudgetSuggestion): number {
  const rank = (s: BudgetSuggestion) => (s.cadence === 'monthly' ? 0 : 1);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  const [x, y] = [total(a.amounts), total(b.amounts)];
  if (x !== y) return x > y ? -1 : 1;
  return `${a.categoryId}|${a.customerId}|${a.currency}` < `${b.categoryId}|${b.customerId}|${b.currency}` ? -1 : 1;
}

type LineShape = Pick<BudgetSuggestion, 'cadence' | 'intervalMonths' | 'amounts'>;

function lineFrom(sums: Map<IsoMonth, bigint>, currency: string, window: readonly IsoMonth[], budgetMonths: readonly IsoMonth[], currentMonth: IsoMonth, yearlyByNature: boolean): LineShape | null {
  const inWindow = window.map((m) => sums.get(m) ?? 0n).filter((v) => v > 0n);
  if (inWindow.length > 0 && inWindow.length * 2 > window.length) {
    const minor = rounded(inWindow, currency);
    return { cadence: 'monthly', intervalMonths: 1, amounts: Object.fromEntries(budgetMonths.map((m) => [m, minor])) };
  }
  const paid = [...sums].filter(([, v]) => v > 0n).sort(([a], [b]) => (a < b ? -1 : 1));
  if (paid.length === 0) return null;
  const last = paid[paid.length - 1]![0];
  const interval = intervalOf(paid) ?? (yearlyByNature && last >= addMonths(currentMonth, -12) ? 12 : null);
  if (interval === null) return null;
  // A rhythm that stopped (its next turn passed with nothing paid) is over.
  if (addMonths(last, interval) < addMonths(currentMonth, -1)) return null;
  const minor = rounded(paid.slice(-3).map(([, v]) => v), currency);
  const due = budgetMonths.filter((m) => monthsBetween(last, m) % interval === 0);
  return due.length === 0 ? null : { cadence: interval === 12 ? 'yearly' : 'everyMonths', intervalMonths: interval, amounts: Object.fromEntries(due.map((m) => [m, minor])) };
}

const INTERVALS: ReadonlySet<number> = new Set([2, 3, 4, 6, 12]);

/** The steady gap between payments. Two payments prove a gap only when it is long and the amounts are alike (±15%). */
function intervalOf(paid: ReadonlyArray<[IsoMonth, bigint]>): number | null {
  if (paid.length < 2) return null;
  const recent = paid.slice(-4);
  const gaps = recent.slice(1).map(([m], i) => monthsBetween(recent[i]![0], m));
  const gap = gaps[0]!;
  if (!INTERVALS.has(gap) || gaps.some((g) => g !== gap)) return null;
  if (recent.length >= 3) return gap;
  return gap >= 4 && alike(recent.map(([, v]) => v), 15) ? gap : null;
}

/** Every value within `percent` of the largest. */
export function alike(values: readonly bigint[], percent: number): boolean {
  const max = values.reduce((a, b) => (a > b ? a : b));
  return values.every((v) => v * 100n >= max * BigInt(100 - percent));
}

export interface RepeatingCost {
  vendorId: string;
  categoryId: string | null;
  currency: string;
  minor: bigint;
  lastMonth: IsoMonth;
}

/** The same supplier at about the same amount (±10%), three full months running up to last month. MUT-2292 reads it too. */
export function repeatingCosts(spent: readonly DatedSpent[], currentMonth: IsoMonth): RepeatingCost[] {
  const out: RepeatingCost[] = [];
  const months = lastMonths(currentMonth, RICH_MONTHS);
  for (const rows of grouped(spent.filter((r) => r.vendorId !== null && !r.credit), (r) => `${r.vendorId}|${r.categoryId}|${r.currency}`)) {
    const sums = byMonth(rows, (r) => r.occurredOn);
    const values = months.map((m) => sums.get(m) ?? 0n);
    if (values.some((v) => v <= 0n) || !alike(values, 10)) continue;
    const { vendorId, categoryId, currency } = rows[0]!;
    out.push({ vendorId: vendorId!, categoryId, currency, minor: median(values), lastMonth: months[months.length - 1]! });
  }
  return out;
}

export function grouped<T>(rows: readonly T[], key: (row: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return [...groups.values()];
}

export function byMonth<T extends { amountMinor: bigint }>(rows: readonly T[], date: (row: T) => string): Map<IsoMonth, bigint> {
  const sums = new Map<IsoMonth, bigint>();
  for (const row of rows) sums.set(monthOf(date(row)), (sums.get(monthOf(date(row))) ?? 0n) + row.amountMinor);
  return sums;
}

export function monthsBetween(from: IsoMonth, to: IsoMonth): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}

/** Full months since the first record, counting its own. */
function monthsSince(months: readonly IsoMonth[], currentMonth: IsoMonth): number {
  return months.length === 0 ? 0 : monthsBetween(months.reduce((a, b) => (a < b ? a : b)), currentMonth);
}

/** The `n` full months before `currentMonth`, oldest first. */
export function lastMonths(currentMonth: IsoMonth, n: number): IsoMonth[] {
  return Array.from({ length: n }, (_, i) => addMonths(currentMonth, i - n));
}

export function median(values: readonly bigint[]): bigint {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2n;
}

/** The median as a person would say it: exact when every month is the same, else to the nearest 10 (1 below 100). */
export function rounded(values: readonly bigint[], currency: string): bigint {
  const middle = median(values);
  if (values.every((v) => v === middle)) return middle;
  const unit = 10n ** BigInt(currencyExponent(currency as Currency));
  const step = middle >= 100n * unit ? 10n * unit : unit;
  const result = ((middle + step / 2n) / step) * step;
  return result > 0n ? result : middle;
}

function cadenceOf(amounts: Readonly<Record<IsoMonth, bigint>>, budgetMonths: readonly IsoMonth[]): Pick<BudgetSuggestion, 'cadence' | 'intervalMonths'> {
  const paid = budgetMonths.filter((m) => (amounts[m] ?? 0n) > 0n);
  if (paid.length < 2) return { cadence: 'yearly', intervalMonths: 12 };
  const gap = monthsBetween(paid[0]!, paid[1]!);
  return gap === 1 ? { cadence: 'monthly', intervalMonths: 1 } : { cadence: 'everyMonths', intervalMonths: gap };
}
