import { alike, byMonth, grouped, lastMonths, LOOKBACK_MONTHS, monthsBetween, RICH_MONTHS, rounded, suggestBudget, WINDOW_MONTHS, type DatedReceived, type DatedSpent } from '../budgets/suggest.js';
import { addMonths, monthOf, type IsoMonth } from '../dates.js';
import type { MonthFlow } from '../savings-goals/plan.js';

/**
 * MUT-2462 (epic MUT-2447, ADR-777): what comes in and goes out regularly on You. Pure. Suggestions are read from full
 * months only and stored only when the person adds one; an item is answered by what was really logged, so a plan never
 * counts both. Per currency (ADR-004).
 */
export const REGULAR_KINDS = ['COST', 'INCOME', 'PAY_YOURSELF'] as const;
export type RegularKind = (typeof REGULAR_KINDS)[number];
/** Months between two turns. */
export const REGULAR_INTERVALS = [1, 2, 3, 4, 6, 12] as const;

/** What the rules read of an item, stored or suggested. */
export interface RegularFacts {
  kind: RegularKind;
  currency: string;
  /** Null until the person adds it: a yearly cost is offered without one. */
  amountMinor: bigint | null;
  /** The top of a usual range, whose bottom may be 0; null for a single amount. */
  upToMinor: bigint | null;
  intervalMonths: number;
  /** A month it falls in; the others follow from the interval. */
  startMonth: IsoMonth;
  /** The last month it may fall in. */
  endMonth: IsoMonth | null;
  categoryId: string | null;
  vendorId: string | null;
  customerId: string | null;
  id?: string;
  /** MUT-2622: money in asked about month by month is answered by its own months only, never by the pooled income. */
  moneyKind?: string | null;
}

export const SUGGESTION_BASES = ['SUPPLIER', 'CATEGORY', 'CUSTOMER', 'RECEIVED', 'PAY_YOURSELF'] as const;
export interface RegularSuggestion extends RegularFacts {
  /** The same thing has the same key each time, so one put away stays away. */
  key: string;
  basedOn: { kind: (typeof SUGGESTION_BASES)[number]; months: IsoMonth[] };
}

export interface RegularInput {
  /** Never read itself: it isn't over. */
  currentMonth: IsoMonth;
  spent: readonly DatedSpent[];
  received: readonly DatedReceived[];
  paidToYou: readonly MonthFlow[];
  presetKeyOf(categoryId: string): string | null;
}

/** Costs within 10% of each other are one amount; income within 15%, else it is a range. */
const COST_SPREAD = 10;
const INCOME_SPREAD = 15;

export function suggestRegular(input: RegularInput): RegularSuggestion[] {
  const { currentMonth } = input;
  const from = addMonths(currentMonth, -LOOKBACK_MONTHS);
  const full = (m: IsoMonth) => m < currentMonth && m >= from;
  const spent = input.spent.filter((r) => full(monthOf(r.occurredOn)));
  const none = { categoryId: null, vendorId: null, customerId: null, upToMinor: null, endMonth: null } as const;
  const out: RegularSuggestion[] = [];

  // The same supplier at about the same amount, then a category that is about the same amount without one (a rent).
  const suppliers = new Set<string>();
  for (const rows of grouped(spent.filter((r) => r.vendorId !== null), (r) => `${r.vendorId}|${r.currency}`)) {
    const { vendorId, currency } = rows[0]!;
    const seen = steady(byMonth(rows, (r) => r.occurredOn), currentMonth);
    if (!seen) continue;
    suppliers.add(`${vendorId}|${currency}`);
    const categories = new Set(rows.map((r) => r.categoryId));
    out.push({ ...none, key: `cost:supplier:${vendorId}:${currency}`, kind: 'COST', currency, amountMinor: rounded(seen.values, currency), intervalMonths: 1, startMonth: currentMonth, vendorId, categoryId: categories.size === 1 ? rows[0]!.categoryId : null, basedOn: { kind: 'SUPPLIER', months: seen.months } });
  }
  const others = spent.filter((r) => r.vendorId === null || !suppliers.has(`${r.vendorId}|${r.currency}`));
  const steadyCategories = new Set<string>();
  for (const rows of grouped(others.filter((r) => r.categoryId !== null), (r) => `${r.categoryId}|${r.currency}`)) {
    const { categoryId, currency } = rows[0]!;
    const seen = steady(byMonth(rows, (r) => r.occurredOn), currentMonth);
    // Several purchases a month that happen to add up alike are everyday spending, not one regular cost.
    if (!seen || rows.filter((r) => seen.months.includes(monthOf(r.occurredOn))).length > seen.months.length) continue;
    steadyCategories.add(`${categoryId}|${currency}`);
    out.push({ ...none, key: `cost:category:${categoryId}:${currency}`, kind: 'COST', currency, amountMinor: rounded(seen.values, currency), intervalMonths: 1, startMonth: currentMonth, categoryId, basedOn: { kind: 'CATEGORY', months: seen.months } });
  }

  // What comes every few months or once a year: the budget's own rhythm rules (MUT-1516), looking a year ahead.
  const ahead = Array.from({ length: 12 }, (_, i) => addMonths(currentMonth, i));
  const rhythms = suggestBudget({ currentMonth, budgetMonths: ahead, spent: others, received: [], agreed: [], presetKeyOf: input.presetKeyOf }).suggestions;
  for (const s of rhythms) {
    if (s.cadence === 'monthly' || s.categoryId === null || steadyCategories.has(`${s.categoryId}|${s.currency}`)) continue;
    const startMonth = ahead.find((m) => (s.amounts[m] ?? 0n) > 0n);
    if (!startMonth) continue;
    const months = [...byMonth(others.filter((r) => r.categoryId === s.categoryId && r.currency === s.currency), (r) => r.occurredOn)].filter(([, v]) => v > 0n).map(([m]) => m).sort().slice(-4);
    out.push({ ...none, key: `cost:category:${s.categoryId}:${s.currency}`, kind: 'COST', currency: s.currency, amountMinor: s.amounts[startMonth]!, intervalMonths: s.intervalMonths, startMonth, categoryId: s.categoryId, basedOn: { kind: 'CATEGORY', months } });
  }

  // Income: what they pay themselves, each customer or employer who pays most months, then all the rest together.
  const received = input.received.filter((r) => full(monthOf(r.receivedOn))).map((r) => ({ month: monthOf(r.receivedOn), currency: r.currency, amountMinor: r.amountMinor, customerId: r.customerId }));
  const named = new Set<string>();
  const income = (key: string, kind: RegularKind, rows: readonly MonthFlow[], basis: RegularSuggestion['basedOn']['kind'], customerId: string | null) => {
    const { currency } = rows[0]!;
    const usual = usualIncome(rows, currentMonth);
    if (usual) out.push({ ...none, key, kind, currency, amountMinor: usual.low, upToMinor: usual.high, intervalMonths: 1, startMonth: currentMonth, customerId, basedOn: { kind: basis, months: usual.months } });
    return usual !== null;
  };
  for (const rows of grouped(input.paidToYou.filter((r) => full(r.month)), (r) => r.currency)) income(`pay:${rows[0]!.currency}`, 'PAY_YOURSELF', rows, 'PAY_YOURSELF', null);
  for (const rows of grouped(received.filter((r) => r.customerId !== null), (r) => `${r.customerId}|${r.currency}`)) {
    const { customerId, currency } = rows[0]!;
    if (income(`income:customer:${customerId}:${currency}`, 'INCOME', rows, 'CUSTOMER', customerId)) named.add(`${customerId}|${currency}`);
  }
  for (const rows of grouped(received.filter((r) => !named.has(`${r.customerId}|${r.currency}`)), (r) => r.currency)) income(`income:other:${rows[0]!.currency}`, 'INCOME', rows, 'RECEIVED', null);
  return out;
}

/** The last three full months, when each has a cost and they are about the same. */
function steady(sums: ReadonlyMap<IsoMonth, bigint>, currentMonth: IsoMonth): { months: IsoMonth[]; values: bigint[] } | null {
  const months = lastMonths(currentMonth, RICH_MONTHS);
  const values = months.map((m) => sums.get(m) ?? 0n);
  return values.every((v) => v > 0n) && alike(values, COST_SPREAD) ? { months, values } : null;
}

/** The last months it was received in, up to six, when that is most of them and at least three: one figure, or the least and the most. */
function usualIncome(rows: readonly MonthFlow[], currentMonth: IsoMonth): { low: bigint; high: bigint | null; months: IsoMonth[] } | null {
  const sums = new Map<IsoMonth, bigint>();
  for (const r of rows) sums.set(r.month, (sums.get(r.month) ?? 0n) + r.amountMinor);
  const first = [...sums.keys()].sort()[0]!;
  const window = lastMonths(currentMonth, Math.min(monthsBetween(first, currentMonth), WINDOW_MONTHS));
  const months = window.filter((m) => (sums.get(m) ?? 0n) > 0n);
  if (months.length < RICH_MONTHS || months.length * 2 <= window.length) return null;
  // It stopped: nothing in the last two full months.
  if (monthsBetween(months[months.length - 1]!, currentMonth) > 2) return null;
  const values = months.map((m) => sums.get(m)!).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const { currency } = rows[0]!;
  if (months.length === window.length && alike(values, INCOME_SPREAD)) return { low: rounded(values, currency), high: null, months };
  // A month with none in it is part of what is usual, so the range starts at 0.
  return { low: months.length === window.length ? values[0]! : 0n, high: values[values.length - 1]!, months };
}

/** Whether it falls in `month`. */
export function dueIn(item: Pick<RegularFacts, 'intervalMonths' | 'startMonth' | 'endMonth'>, month: IsoMonth): boolean {
  const gap = monthsBetween(item.startMonth, month);
  return gap >= 0 && gap % item.intervalMonths === 0 && (item.endMonth === null || month <= item.endMonth);
}

/** The first month from `from` on that it falls in; null once it has ended. */
export function nextDue(item: Pick<RegularFacts, 'intervalMonths' | 'startMonth' | 'endMonth'>, from: IsoMonth): IsoMonth | null {
  const gap = monthsBetween(item.startMonth, from);
  const next = gap <= 0 ? item.startMonth : addMonths(item.startMonth, Math.ceil(gap / item.intervalMonths) * item.intervalMonths);
  return item.endMonth !== null && next > item.endMonth ? null : next;
}

export interface LoggedMoney {
  spent: readonly DatedSpent[];
  received: readonly DatedReceived[];
  paidToYou: readonly MonthFlow[];
  /** MUT-2622: the months answered. */
  answers?: ReadonlyArray<{ itemId: string; month: IsoMonth; amountMinor: bigint; paymentId: string | null }>;
}

/**
 * What was logged for each item's turn in `month`, by its place in `items`; no entry for one not due, null for one due with
 * nothing logged. Each expense answers one item only: a supplier's item takes its supplier's, then a category's item takes
 * the one nearest its amount (within 30%, or the largest while it has none). A cost with neither takes an expense of exactly its
 * amount. A cost that comes every three months or more may be paid a month early or late; a shorter one may not, or one
 * expense would answer two turns.
 */
export function loggedFor(items: readonly RegularFacts[], money: LoggedMoney, month: IsoMonth): Map<number, { minor: bigint; expenseIds: string[] } | null> {
  const out = new Map<number, { minor: bigint; expenseIds: string[] } | null>();
  const due = items.map((item, at) => ({ item, at })).filter(({ item }) => dueIn(item, month));
  for (const { at } of due) out.set(at, null);
  const free = new Map(money.spent.flatMap((r) => (r.id && !r.credit && r.amountMinor > 0n ? [[r.id, { ...r, id: r.id }] as const] : [])));
  const near = (item: RegularFacts, m: IsoMonth) => (item.intervalMonths < 3 ? m === month : Math.abs(monthsBetween(month, m)) <= 1);
  const take = (at: number, rows: Array<{ id: string; amountMinor: bigint }>) => {
    if (rows.length === 0) return;
    for (const r of rows) free.delete(r.id);
    out.set(at, { minor: rows.reduce((n, r) => n + r.amountMinor, 0n), expenseIds: rows.map((r) => r.id) });
  };
  const costs = due.filter(({ item }) => item.kind === 'COST');
  const candidates = (item: RegularFacts) => [...free.values()].filter((r) => r.currency === item.currency && near(item, monthOf(r.occurredOn)));
  for (const { item, at } of costs.filter((c) => c.item.vendorId !== null)) take(at, candidates(item).filter((r) => r.vendorId === item.vendorId));
  for (const { item, at } of costs.filter((c) => c.item.vendorId === null && c.item.categoryId !== null)) {
    const own = candidates(item).filter((r) => r.categoryId === item.categoryId);
    const [low, high] = [item.amountMinor, item.upToMinor ?? item.amountMinor];
    const fits = low === null || high === null ? own : own.filter((r) => r.amountMinor * 100n >= low * 70n && r.amountMinor * 100n <= high * 130n);
    const off = (v: bigint) => (low === null || high === null ? -v : v < low ? low - v : v > high ? v - high : 0n);
    const [best] = fits.sort((a, b) => (off(a.amountMinor) < off(b.amountMinor) ? -1 : off(a.amountMinor) > off(b.amountMinor) ? 1 : a.id < b.id ? -1 : 1));
    if (best) take(at, [best]);
  }
  for (const { item, at } of costs.filter((c) => c.item.vendorId === null && c.item.categoryId === null && c.item.amountMinor !== null)) take(at, candidates(item).filter((r) => r.amountMinor === item.amountMinor).slice(0, 1));

  // Income is everything of its kind in the month: each customer's own item first, then one item for the rest.
  const asked = due.filter(({ item }) => item.moneyKind);
  for (const { item, at } of asked) {
    const answer = money.answers?.find((a) => a.itemId === item.id && a.month === month);
    if (answer) out.set(at, { minor: answer.amountMinor, expenseIds: [] });
  }
  const theirs = new Set(money.answers?.flatMap((a) => a.paymentId ?? []));
  const received = money.received.filter((r) => monthOf(r.receivedOn) === month && !(r.id && theirs.has(r.id)));
  const incomes = due.filter(({ item }) => item.kind === 'INCOME' && !item.moneyKind);
  const named = new Set(incomes.filter(({ item }) => item.customerId !== null).map(({ item }) => `${item.customerId}|${item.currency}`));
  const answered = new Set<string>();
  const add = (at: number, once: string, rows: ReadonlyArray<{ amountMinor: bigint }>) => {
    const minor = rows.reduce((n, r) => n + r.amountMinor, 0n);
    if (minor <= 0n || answered.has(once)) return;
    answered.add(once);
    out.set(at, { minor, expenseIds: [] });
  };
  for (const { item, at } of incomes) {
    const key = `${item.customerId}|${item.currency}`;
    add(at, key, received.filter((r) => r.currency === item.currency && (item.customerId !== null ? r.customerId === item.customerId : !named.has(`${r.customerId}|${r.currency}`))));
  }
  for (const { item, at } of due.filter((d) => d.item.kind === 'PAY_YOURSELF' && !d.item.moneyKind)) add(at, `pay|${item.currency}`, money.paidToYou.filter((r) => r.month === month && r.currency === item.currency));
  return out;
}

