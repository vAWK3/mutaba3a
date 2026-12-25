import { addMonths, monthOf, type IsoDate, type IsoMonth } from '../dates.js';
import { currencyExponent, type Currency } from '../money.js';

/**
 * MUT-2456 (ADR-750; `.claude/designs/mut-2445/brief.md` "Rules the screens follow"): the maths behind goals. Pure: the
 * entries are the truth and nothing here is stored.
 *
 * Months. The month a goal is due in is not one of the months that save for it (a trip in August is paid for by July), and
 * the current month is. So in December a goal due in August has eight months: December to July.
 */

/** A suggested amount is rounded to this many whole units of its currency. */
const STEP_UNITS = 10;

export const GOAL_ENTRY_KINDS = ['MONTH', 'ADD', 'TAKE_OUT', 'SKIP'] as const;
/**
 * MONTH: the month's amount, confirmed. ADD: money added besides. TAKE_OUT: money taken back (a negative amount).
 * SKIP (MUT-2458): the person passed on the month; it carries no money (0). A month holds a MONTH or a SKIP, not both.
 */
export type GoalEntryKind = (typeof GOAL_ENTRY_KINDS)[number];

/** A month holds one of these at most. */
export const MONTH_ANSWERS = ['MONTH', 'SKIP'] as const satisfies readonly GoalEntryKind[];
export const answersMonth = (kind: GoalEntryKind): boolean => (MONTH_ANSWERS as readonly GoalEntryKind[]).includes(kind);
/** Setting the month's money aside takes a skip's place; nothing takes the place of a confirmed month. */
export const takesPlaceOf = (kind: GoalEntryKind, there: GoalEntryKind): boolean => kind === 'MONTH' && there === 'SKIP';

export interface GoalInput {
  currency: Currency;
  targetMinor: bigint;
  openingMinor: bigint;
  /** At most one of the two is set: the person gives a date or a monthly amount, and the other is computed. */
  targetDate: IsoDate | null;
  monthlyMinor: bigint | null;
  /** The month the current plan was made in: where the line of what is expected starts. */
  planFrom: IsoMonth;
  active: boolean;
}

export interface PlanEntry {
  month: IsoMonth;
  kind: GoalEntryKind;
  /** Signed, in the goal's currency. */
  amountMinor: bigint;
}

export interface GoalPlan {
  savedMinor: bigint;
  remainingMinor: bigint;
  reached: boolean;
  /** 0 to 100; 100 only once reached. */
  percent: number;
  /** Months that still save, the current one included; null without a plan. */
  monthsLeft: number | null;
  monthlyMinor: bigint | null;
  finishMonth: IsoMonth | null;
  /** What the plan had set aside by the end of the last full month, skipped months left out; null without a plan. */
  expectedMinor: bigint | null;
  /** Below that line after a month that closed with nothing set aside and was not skipped; else 0. */
  behindMinor: bigint;
  /** Net set aside in the current month. */
  setAsideMinor: bigint;
  /** The month's amount was confirmed. */
  monthDone: boolean;
  /** The person skipped the current month: it asks for nothing. */
  monthSkipped: boolean;
  /** What the current month's amount still asks for, before looking at what the person has left. */
  dueNowMinor: bigint;
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const sum = (rows: ReadonlyArray<{ amountMinor: bigint }>) => rows.reduce((n, r) => n + r.amountMinor, 0n);
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
export const stepOf = (currency: Currency) => BigInt(STEP_UNITS * 10 ** currencyExponent(currency));

export function monthsBetween(from: IsoMonth, to: IsoMonth): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}

/** Remaining ÷ months, rounded up to the step; the last month takes the difference. */
function monthlyFor(remainingMinor: bigint, months: number, currency: Currency): bigint {
  const step = stepOf(currency);
  return min(ceilDiv(ceilDiv(remainingMinor, BigInt(months)), step) * step, remainingMinor);
}

/** The amount a month and the months it takes, from `month` on with `remainingMinor` to go. */
function schedule(goal: Pick<GoalInput, 'currency' | 'targetDate' | 'monthlyMinor'>, remainingMinor: bigint, month: IsoMonth): { monthlyMinor: bigint; months: number } | null {
  if (goal.targetDate !== null) {
    const months = Math.max(1, monthsBetween(month, monthOf(goal.targetDate)));
    return { monthlyMinor: monthlyFor(remainingMinor, months, goal.currency), months };
  }
  if (goal.monthlyMinor === null) return null;
  return { monthlyMinor: min(goal.monthlyMinor, remainingMinor), months: Number(ceilDiv(remainingMinor, goal.monthlyMinor)) };
}

export function planGoal(goal: GoalInput, entries: readonly PlanEntry[], currentMonth: IsoMonth): GoalPlan {
  const { targetMinor, openingMinor } = goal;
  const savedMinor = openingMinor + sum(entries);
  const remainingMinor = max(targetMinor - savedMinor, 0n);
  const reached = remainingMinor === 0n;
  const thisMonth = entries.filter((e) => e.month >= currentMonth);
  const setAsideMinor = sum(thisMonth);
  const monthDone = thisMonth.some((e) => e.kind === 'MONTH');
  const monthSkipped = thisMonth.some((e) => e.kind === 'SKIP');
  const facts = { savedMinor, remainingMinor, reached, percent: percentOf(savedMinor, targetMinor), setAsideMinor, monthDone, monthSkipped };

  // From what was saved when the month began, so the amount doesn't move as the month's money is set aside.
  const toGo = max(targetMinor - (savedMinor - setAsideMinor), 0n);
  const plan = goal.active && toGo > 0n ? schedule(goal, toGo, currentMonth) : null;
  if (!plan) return { ...facts, monthsLeft: null, monthlyMinor: null, finishMonth: goal.active && goal.targetDate ? monthOf(goal.targetDate) : null, expectedMinor: null, behindMinor: 0n, dueNowMinor: 0n };

  const expectedMinor = expectedBy(goal, entries, currentMonth);
  const closed = addMonths(currentMonth, -1);
  const inClosed = entries.filter((e) => e.month === closed);
  // Confirmed or skipped, the person answered for that month, even if they took money out in it.
  const answered = inClosed.some((e) => answersMonth(e.kind));
  const missed = closed >= goal.planFrom && !answered && sum(inClosed) <= 0n;
  return {
    ...facts,
    monthsLeft: plan.months,
    monthlyMinor: plan.monthlyMinor,
    finishMonth: goal.targetDate ? monthOf(goal.targetDate) : addMonths(currentMonth, plan.months),
    expectedMinor,
    behindMinor: missed ? max(expectedMinor - savedMinor, 0n) : 0n,
    dueNowMinor: monthDone || monthSkipped ? 0n : min(max(plan.monthlyMinor - setAsideMinor, 0n), remainingMinor),
  };
}

/**
 * MUT-2463: what a goal asks for in each of `months` months from `from` on, with `remainingMinor` to go then: its amount
 * until it is reached, and nothing in the month it is due in.
 */
export function monthsAhead(goal: Pick<GoalInput, 'currency' | 'targetDate' | 'monthlyMinor'>, remainingMinor: bigint, from: IsoMonth, months: number): bigint[] {
  let left = remainingMinor;
  const plan = left > 0n ? schedule(goal, left, from) : null;
  return Array.from({ length: months }, () => {
    const amount = plan ? min(plan.monthlyMinor, left) : 0n;
    left -= amount;
    return amount;
  });
}

/** What was saved when the plan was made, and its amount for each month that has closed since and was not skipped. */
function expectedBy(goal: GoalInput, entries: readonly PlanEntry[], currentMonth: IsoMonth): bigint {
  const startMinor = goal.openingMinor + sum(entries.filter((e) => e.month < goal.planFrom));
  const toGo = goal.targetMinor - startMinor;
  const plan = toGo > 0n ? schedule(goal, toGo, goal.planFrom) : null;
  const skipped = entries.filter((e) => e.kind === 'SKIP' && e.month >= goal.planFrom && e.month < currentMonth).length;
  const closed = Math.max(0, monthsBetween(goal.planFrom, currentMonth) - skipped);
  return plan ? min(startMinor + plan.monthlyMinor * BigInt(closed), goal.targetMinor) : startMinor;
}

function percentOf(savedMinor: bigint, targetMinor: bigint): number {
  if (savedMinor >= targetMinor) return 100;
  return Math.min(99, Math.round((Number(savedMinor) / Number(targetMinor)) * 100));
}

/** Units of a currency per 1 of the base currency; null when there is no rate for it. */
export type PerBase = (currency: Currency) => number | null;

export interface GoalShare {
  minor: bigint;
  /** Less than the goal's own amount, because no more remains. */
  limited: boolean;
}

/**
 * What to suggest now for each goal, in the order given (the main goal first): its own amount while that much remains,
 * else what remains, rounded down to the step. `leftMinor` null (unknown) limits nothing. Together never past `leftMinor`.
 */
export function shareLeft(goals: ReadonlyArray<{ id: string; currency: Currency; dueNowMinor: bigint }>, leftMinor: bigint | null, base: Currency, perBase: PerBase): Map<string, GoalShare> {
  const out = new Map<string, GoalShare>();
  let left = leftMinor === null ? null : max(leftMinor, 0n);
  for (const g of goals) {
    const scale = g.currency === base ? 1 : (perBase(g.currency) ?? 0) * 10 ** (currencyExponent(g.currency) - currencyExponent(base));
    const cost = (minor: bigint) => (g.currency === base ? minor : BigInt(Math.ceil(Number(minor) / scale)));
    if (left === null || cost(g.dueNowMinor) <= left) {
      out.set(g.id, { minor: g.dueNowMinor, limited: false });
      if (left !== null) left -= cost(g.dueNowMinor);
      continue;
    }
    const step = stepOf(g.currency);
    let minor = ((g.currency === base ? left : BigInt(Math.floor(Number(left) * scale))) / step) * step;
    // Two roundings can meet the wrong way: one step less is always inside.
    if (cost(minor) > left) minor = max(minor - step, 0n);
    out.set(g.id, { minor, limited: true });
    left -= cost(minor);
  }
  return out;
}

export interface Flow {
  currency: string;
  amountMinor: bigint;
}
export interface MonthFlow extends Flow {
  month: IsoMonth;
}

export const OUTLOOK_REASONS = ['NO_HISTORY', 'THIN_HISTORY', 'NO_INCOME', 'NO_SPENDING', 'NO_RATE'] as const;
/** Why what remains is not known. */
export type OutlookReason = (typeof OUTLOOK_REASONS)[number];

/** Full months read for a usual month, and the fewest that make one. */
export const USUAL_MONTHS = 6;
export const MIN_USUAL_MONTHS = 3;

export interface OutlookInput {
  month: IsoMonth;
  base: Currency;
  income: readonly MonthFlow[];
  /** What goals paid for is already taken off (it was set aside in its own month). */
  spending: readonly MonthFlow[];
  /** Set aside in `month`, over every goal; money taken out is negative. */
  setAside: readonly Flow[];
  /** What the approved budget plans for `month`; null without one. */
  budget: { income: readonly Flow[]; spending: readonly Flow[] } | null;
  /** The goals' own currencies: what remains is only known when it can be told in each of them. */
  goalCurrencies: readonly Currency[];
  perBase: PerBase;
}

export interface MonthOutlook {
  /** What the figures come from; null when what remains is not known, and `reason` says why. */
  basis: 'budget' | 'history' | null;
  reason: OutlookReason | null;
  /** Full months behind `history`; 0 when none were used. */
  monthsUsed: number;
  incomeMinor: bigint | null;
  spendingMinor: bigint | null;
  setAsideMinor: bigint | null;
  /** Income less spending less what is set aside; negative when more goes out than comes in. */
  leftMinor: bigint | null;
}

/** What remains of the month, in the base currency: the approved budget's figures, else the person's usual month. */
export function monthOutlook(input: OutlookInput): MonthOutlook {
  const { budget, month } = input;
  const setAsideMinor = inBase(input.setAside, input);
  const unknown = (reason: OutlookReason): MonthOutlook => ({ basis: null, reason, monthsUsed: 0, incomeMinor: null, spendingMinor: null, setAsideMinor, leftMinor: null });
  const known = (basis: 'budget' | 'history', incomeMinor: bigint, spendingMinor: bigint, monthsUsed: number): MonthOutlook =>
    setAsideMinor === null ? unknown('NO_RATE') : { basis, reason: null, monthsUsed, incomeMinor, spendingMinor, setAsideMinor, leftMinor: incomeMinor - spendingMinor - setAsideMinor };

  if (input.goalCurrencies.some((c) => c !== input.base && !input.perBase(c))) return unknown('NO_RATE');
  const planned = budget && budget.spending.length > 0 ? { income: inBase(budget.income, input), spending: inBase(budget.spending, input) } : null;
  if (planned && (planned.income === null || planned.spending === null)) return unknown('NO_RATE');
  if (planned && planned.income! > 0n) return known('budget', planned.income!, planned.spending!, 0);

  const first = [...input.income, ...input.spending].reduce<IsoMonth>((m, r) => (r.month < m ? r.month : m), month);
  const full = Math.min(monthsBetween(first, month), USUAL_MONTHS);
  if (full === 0) return unknown('NO_HISTORY');
  if (full < MIN_USUAL_MONTHS) return unknown('THIN_HISTORY');
  const window = Array.from({ length: full }, (_, i) => addMonths(month, -1 - i));
  const income = usual(input.income, window, input);
  if (income === null) return unknown('NO_RATE');
  if (income === 'rare') return unknown('NO_INCOME');
  if (planned) return known('budget', income, planned.spending!, full);
  const spending = usual(input.spending, window, input);
  if (spending === null) return unknown('NO_RATE');
  if (spending === 'rare') return unknown('NO_SPENDING');
  return known('history', income, spending, full);
}

/** The median of the window's months; 'rare' when half of them or fewer have any; null when a currency has no rate. */
function usual(rows: readonly MonthFlow[], window: readonly IsoMonth[], conversion: Pick<OutlookInput, 'base' | 'perBase'>): bigint | 'rare' | null {
  const totals = window.map((m) => inBase(rows.filter((r) => r.month === m), conversion));
  if (totals.some((t) => t === null)) return null;
  const sorted = (totals as bigint[]).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (sorted.filter((t) => t > 0n).length * 2 <= window.length) return 'rare';
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2n;
}

/** One total in the base currency; null when a currency has no rate. */
export function inBase(rows: readonly Flow[], { base, perBase }: Pick<OutlookInput, 'base' | 'perBase'>): bigint | null {
  let total = 0;
  for (const { currency, amountMinor } of rows) {
    const rate = currency === base ? 1 : perBase(currency as Currency);
    if (rate === null || rate <= 0) return null;
    total += (Number(amountMinor) * 10 ** (currencyExponent(base) - currencyExponent(currency as Currency))) / rate;
  }
  return BigInt(Math.round(total));
}

/** The current month so far, in one currency. */
export interface MonthSoFar {
  currency: Currency;
  cameInMinor: bigint;
  /** Without what goals paid for: that money was set aside before, so it isn't taken from what is left a second time. */
  spentMinor: bigint;
  setAsideMinor: bigint;
  leftMinor: bigint;
}

/** What came in, was spent and was set aside in `month`, per currency and never converted; `base` first, though all of it is 0 (ADR-775 d5). */
export function monthSoFar(input: { month: IsoMonth; base: Currency; income: MonthFlow[]; spending: MonthFlow[]; setAside: Flow[] }): MonthSoFar[] {
  const inMonth = (f: MonthFlow) => f.month === input.month;
  const totals = (flows: Flow[], currency: string) => sum(flows.filter((f) => f.currency === currency));
  const income = input.income.filter(inMonth);
  const spending = input.spending.filter(inMonth);
  const others = [...new Set([...income, ...spending, ...input.setAside].map((f) => f.currency))].filter((c) => c !== input.base).sort();
  return [input.base, ...(others as Currency[])].map((currency) => {
    const [cameInMinor, spentMinor, setAsideMinor] = [totals(income, currency), totals(spending, currency), totals(input.setAside, currency)];
    return { currency, cameInMinor, spentMinor, setAsideMinor, leftMinor: cameInMinor - spentMinor - setAsideMinor };
  });
}
