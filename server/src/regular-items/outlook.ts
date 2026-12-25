import { addMonths, type IsoMonth } from '../dates.js';
import type { Currency } from '../money.js';
import { inBase, monthsAhead, monthsBetween, stepOf, type MonthFlow, type PerBase } from '../savings-goals/plan.js';
import { dueIn, loggedFor, type LoggedMoney, type RegularFacts, type RegularSuggestion } from './rules.js';

/**
 * MUT-2463 (epic MUT-2447, ADR-778): the 12 months after this one, and the income they need. Pure and computed on read.
 * What is not known exactly is a range, with the reasons beside it; a range with no top says "at least". Figures are per
 * currency, then once in the base currency.
 */
export const YEAR_MONTHS = 12;
/** Full months read for everyday spending. */
const WINDOW = 6;
/** Fewer full months than this say nothing about a usual month; fewer than USUAL give a range. */
const FEWEST = 2;
const USUAL = 3;
/** Months further apart than this share of the middle one are irregular, in percent. */
const STEADY_SPREAD = 30n;

export interface Range {
  from: bigint;
  /** Null: at least `from`. */
  to: bigint | null;
}
export interface Parts {
  currency: string;
  /** Everyday spending and what is paid every month. */
  everyday: Range;
  /** What comes less often than every month. */
  yearly: Range;
  goals: Range;
  total: Range;
}
export interface MonthParts extends Parts {
  /** Null: nothing says what comes in. */
  comesIn: Range | null;
  /** Null when either side is not known; below 0 when more goes out than comes in. */
  left: { from: bigint; to: bigint } | null;
}
export interface PlannedCost {
  /** Null for a suggestion that was not added. */
  itemId: string | null;
  suggestionKey: string | null;
  currency: string;
  amountMinor: bigint | null;
  /** Paid early, so it is in no figure of the month. */
  paid: boolean;
}
export interface YearMonth {
  month: IsoMonth;
  currencies: MonthParts[];
  base: MonthParts | null;
  /** What comes less often than every month and falls here. */
  costs: PlannedCost[];
  goalsDue: string[];
  /** More may go out than comes in. */
  tight: boolean;
}
export const YEAR_REASONS = ['NO_HISTORY', 'THIN_HISTORY', 'IRREGULAR_SPENDING', 'IRREGULAR_INCOME', 'NO_INCOME', 'UNCONFIRMED', 'NO_AMOUNT', 'NO_RATE'] as const;
export type YearReason = (typeof YEAR_REASONS)[number];

export interface YearInput {
  /** The current month; the outlook starts with the next. */
  month: IsoMonth;
  base: Currency;
  items: ReadonlyArray<RegularFacts & { id: string }>;
  suggestions: readonly RegularSuggestion[];
  logged: LoggedMoney;
  /** What goals paid of purchases: that money was set aside before, so it is not everyday spending. */
  covered: readonly MonthFlow[];
  /** With what is left to save once this month's amount is in. */
  goals: ReadonlyArray<{ id: string; currency: Currency; targetDate: string | null; monthlyMinor: bigint | null; remainingMinor: bigint }>;
  /** The person owns a business they can take money from. */
  owner: boolean;
  perBase: PerBase;
}
export interface YearOutlook {
  months: YearMonth[];
  reasons: YearReason[];
  /** Full months behind everyday spending. */
  monthsUsed: number;
  /** The year's income needed. */
  needed: { currencies: Parts[]; base: Parts | null; month: Range | null };
  /** What to take from the business each month, in the base currency, and what they take now; null for who owns none. */
  payYourself: { needed: Range; usual: Range } | null;
}

type Money = Map<string, Range>;
const ZERO: Range = { from: 0n, to: 0n };
const plus = (a: Range, b: Range): Range => ({ from: a.from + b.from, to: a.to === null || b.to === null ? null : a.to + b.to });
const add = (money: Money, currency: string, range: Range) => void money.set(currency, plus(money.get(currency) ?? ZERO, range));
const all = (...parts: Range[]) => parts.reduce(plus, ZERO);
const planned = (f: RegularFacts): Range => ({ from: f.amountMinor ?? 0n, to: f.upToMinor ?? f.amountMinor ?? 0n });

export function yearOutlook(input: YearInput): YearOutlook {
  const { month, items, suggestions, goals, base } = input;
  const reasons = new Set<YearReason>();
  const months = Array.from({ length: YEAR_MONTHS }, (_, i) => addMonths(month, i + 1));

  // Suggested costs that aren't monthly are taken out of everyday spending and make the top of the range until confirmed.
  // Monthly ones stay in it: they were paid in every month it is read from.
  const maybe = suggestions.filter((s) => s.kind === 'COST' && s.intervalMonths > 1);
  const costs = items.filter((i) => i.kind === 'COST');
  const income = [...items, ...suggestions].filter((f) => f.kind !== 'COST');
  if (maybe.length > 0 || suggestions.some((s) => s.kind !== 'COST')) reasons.add('UNCONFIRMED');
  if (costs.some((i) => i.amountMinor === null && months.some((m) => dueIn(i, m)))) reasons.add('NO_AMOUNT');
  if (income.length === 0) reasons.add('NO_INCOME');
  if (income.some((f) => f.upToMinor !== null)) reasons.add('IRREGULAR_INCOME');

  const usual = everyday(input, [...costs, ...maybe]);
  for (const r of usual.reasons) reasons.add(r);

  // Paid a month early: not counted a second time.
  const early = loggedFor(items, input.logged, months[0]!);
  const saving = goals.map((g) => monthsAhead(g, g.remainingMinor, months[0]!, YEAR_MONTHS));

  const year = { everyday: new Map() as Money, yearly: new Map() as Money, goals: new Map() as Money };
  const readings = months.map((m, at) => {
    const parts = { in: new Map() as Money, everyday: new Map(usual.spending) as Money, yearly: new Map() as Money, goals: new Map() as Money };
    const falling: PlannedCost[] = [];
    items.forEach((item, i) => {
      if (item.kind !== 'COST' || !dueIn(item, m)) return;
      const paid = at === 0 && item.intervalMonths > 1 && Boolean(early.get(i));
      if (!paid) add(item.intervalMonths === 1 ? parts.everyday : parts.yearly, item.currency, planned(item));
      if (item.intervalMonths > 1) falling.push({ itemId: item.id, suggestionKey: null, currency: item.currency, amountMinor: item.amountMinor, paid });
    });
    for (const s of maybe.filter((x) => dueIn(x, m))) {
      add(parts.yearly, s.currency, { from: 0n, to: s.amountMinor });
      falling.push({ itemId: null, suggestionKey: s.key, currency: s.currency, amountMinor: s.amountMinor, paid: false });
    }
    goals.forEach((g, i) => add(parts.goals, g.currency, { from: saving[i]![at]!, to: saving[i]![at]! }));
    for (const f of income.filter((x) => dueIn(x, m))) add(parts.in, f.currency, planned(f));
    for (const key of ['everyday', 'yearly', 'goals'] as const) for (const [currency, range] of parts[key]) add(year[key], currency, range);
    return { month: m, parts, falling, goalsDue: goals.filter((g, i) => reachedIn(g, saving[i]!, months) === m).map((g) => g.id) };
  });

  const known = income.length > 0;
  const currencies = [base as string, ...[...new Set([...readings.flatMap((r) => Object.values(r.parts)), ...Object.values(year)].flatMap((p) => [...p.keys()]))].filter((c) => c !== base).sort()];
  const convert = (money: Money): Range | null => {
    /** Undefined: no rate. Null: no top. */
    const side = (end: 'from' | 'to'): bigint | null | undefined => {
      const rows = [...money].flatMap(([currency, r]) => (r[end] === null ? [] : [{ currency, amountMinor: r[end] }]));
      return rows.length < money.size ? null : (inBase(rows, { base, perBase: input.perBase }) ?? undefined);
    };
    const [from, to] = [side('from'), side('to')];
    return from === null || from === undefined || to === undefined ? null : { from, to };
  };
  const partsOf = (p: { everyday: Money; yearly: Money; goals: Money }, currency: string): Parts => {
    const [e, y, g] = [p.everyday.get(currency) ?? ZERO, p.yearly.get(currency) ?? ZERO, p.goals.get(currency) ?? ZERO];
    return { currency, everyday: e, yearly: y, goals: g, total: all(e, y, g) };
  };
  const inBaseParts = (p: { everyday: Money; yearly: Money; goals: Money }): Parts | null => {
    const [e, y, g] = [convert(p.everyday), convert(p.yearly), convert(p.goals)];
    return e && y && g ? { currency: base, everyday: e, yearly: y, goals: g, total: all(e, y, g) } : null;
  };
  const withIncome = (parts: Parts, comesIn: Range | null): MonthParts => {
    const { total } = parts;
    return { ...parts, comesIn, left: comesIn === null || comesIn.to === null || total.to === null ? null : { from: comesIn.from - total.to, to: comesIn.to - total.from } };
  };
  const holds = (p: Parts) => p.currency === base || p.total.from !== 0n || p.total.to !== 0n;

  const out = readings.map(({ month: m, parts, falling, goalsDue }): YearMonth => {
    const baseParts = inBaseParts(parts);
    const baseIn = known ? convert(parts.in) : null;
    const total = baseParts && (!known || baseIn) ? withIncome(baseParts, baseIn) : null;
    const rows = currencies.map((c) => withIncome(partsOf(parts, c), known ? (parts.in.get(c) ?? ZERO) : null)).filter((r) => holds(r) || (r.comesIn !== null && r.comesIn.to !== 0n));
    return { month: m, currencies: rows, base: total, costs: falling, goalsDue, tight: total?.left ? total.left.from < 0n : false };
  });

  const yearBase = inBaseParts(year);
  if (yearBase === null || out.some((m) => m.base === null)) reasons.add('NO_RATE');
  const step = stepOf(base);
  const aMonth = (minor: bigint) => (minor <= 0n ? 0n : ((minor + step * BigInt(YEAR_MONTHS) - 1n) / (step * BigInt(YEAR_MONTHS))) * step);

  // Whatever else comes in pays first; the business's own profit is never read.
  const sumIncome = (kind: RegularFacts['kind']) => {
    const money: Money = new Map();
    for (const f of income.filter((x) => x.kind === kind)) for (const m of months) if (dueIn(f, m)) add(money, f.currency, planned(f));
    return convert(money);
  };
  const [other, own] = [sumIncome('INCOME'), sumIncome('PAY_YOURSELF')];
  const payYourself = input.owner && yearBase && other && own ? { needed: { from: aMonth(yearBase.total.from - other.to!), to: yearBase.total.to === null ? null : aMonth(yearBase.total.to - other.from) }, usual: { from: own.from / BigInt(YEAR_MONTHS), to: own.to! / BigInt(YEAR_MONTHS) } } : null;

  return {
    months: out,
    reasons: YEAR_REASONS.filter((r) => reasons.has(r)),
    monthsUsed: usual.months,
    needed: { currencies: currencies.map((c) => partsOf(year, c)).filter(holds), base: yearBase, month: yearBase && { from: aMonth(yearBase.total.from), to: yearBase.total.to === null ? null : aMonth(yearBase.total.to) } },
    payYourself,
  };
}

/** A usual month's spending per currency, without what `costs` stand for or goals paid. */
function everyday({ month, logged, covered, base }: YearInput, costs: readonly RegularFacts[]): { spending: Money; months: number; reasons: YearReason[] } {
  const first = [...logged.spent.map((r) => r.occurredOn.slice(0, 7)), ...logged.received.map((r) => r.receivedOn.slice(0, 7)), ...logged.paidToYou.map((r) => r.month)].reduce((a, b) => (b < a ? b : a), month);
  const full = Math.min(monthsBetween(first, month), WINDOW);
  if (full < FEWEST) return { spending: new Map([[base, { from: 0n, to: null }]]), months: full, reasons: [full === 0 ? 'NO_HISTORY' : 'THIN_HISTORY'] };
  const window = Array.from({ length: full }, (_, i) => addMonths(month, -1 - i));

  // An item added today stands for what was paid before it too, and one that ended won't be paid again.
  const oldest = addMonths(window[window.length - 1]!, -1);
  const always = costs.map((c) => {
    const ahead = monthsBetween(oldest, c.startMonth);
    return { ...c, endMonth: null, startMonth: ahead > 0 ? addMonths(c.startMonth, -Math.ceil(ahead / c.intervalMonths) * c.intervalMonths) : c.startMonth };
  });
  const theirs = new Set([oldest, ...window, month].flatMap((m) => [...loggedFor(always, logged, m).values()].flatMap((v) => v?.expenseIds ?? [])));
  const rows: MonthFlow[] = [
    ...logged.spent.filter((r) => !r.id || !theirs.has(r.id)).map((r) => ({ month: r.occurredOn.slice(0, 7), currency: r.currency, amountMinor: r.amountMinor })),
    ...covered.map((r) => ({ ...r, amountMinor: -r.amountMinor })),
  ];

  const spending: Money = new Map();
  const reasons = new Set<YearReason>(full < USUAL ? ['THIN_HISTORY'] : []);
  for (const currency of new Set(rows.map((r) => r.currency))) {
    const values = window.map((m) => rows.filter((r) => r.month === m && r.currency === currency).reduce((n, r) => n + r.amountMinor, 0n)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const middle = Math.floor(full / 2);
    const median = full % 2 === 1 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2n;
    // From four months on, one unusual month at each end says nothing.
    const [low, high] = full > USUAL ? [values[1]!, values[full - 2]!] : [values[0]!, values[full - 1]!];
    const irregular = full >= USUAL && (high - low) * 100n > median * STEADY_SPREAD;
    const range = full < USUAL || irregular ? { from: low, to: high } : { from: median, to: median };
    if (range.to <= 0n) continue;
    if (irregular) reasons.add('IRREGULAR_SPENDING');
    spending.set(currency, { from: range.from > 0n ? range.from : 0n, to: range.to });
  }
  return { spending, months: full, reasons: [...reasons] };
}

/** The month a goal stands at: the one it is due in, else the one after its last amount. */
function reachedIn(goal: YearInput['goals'][number], saving: readonly bigint[], months: readonly IsoMonth[]): IsoMonth | null {
  if (goal.targetDate !== null) return goal.targetDate.slice(0, 7);
  const saved = saving.filter((s) => s > 0n).length;
  return saved > 0 && saving.reduce((n, s) => n + s, 0n) === goal.remainingMinor ? (months[saved] ?? null) : null;
}
