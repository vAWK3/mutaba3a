import { addDays, addMonthsToMonth } from '../../../lib/dateGrid';
import { parseAmountToMinor } from '../../../lib/utils';
import type { Currency, Schemas } from '../../api/client';
import { wholeNumber } from '../invoicing/setupSteps';

/** MUT-1518, 1519 (epic MUT-1513, ADR-743): the Budget page's pure rules. The server owns the figures; nothing here adds money. */
export type Budget = Schemas['Budget'];
export type BudgetLine = Schemas['BudgetLine'];
export type BudgetList = Schemas['BudgetList'];
export type BudgetMonth = Schemas['BudgetMonth'];
export type BudgetSuggestion = Schemas['BudgetSuggestion'];
export type BudgetQuestionSet = Schemas['BudgetQuestionSet'];
export type NewBudgetLine = Schemas['NewBudgetLine'];
export type Amounts = Record<string, string>;

export const BUDGET_FEATURE = 'budget';
/** The plan data's "no limit" (server billing/plans.ts). */
const OPEN_CAP = 1_000_000;

export interface BudgetSearch {
  year?: number;
  month?: string;
  /** The open line's drawer. */
  budgetLine?: string;
  /** `1` keeps the builder open, `0` keeps it closed (a profile with no budget opens it by itself). */
  budgetBuilder?: '1' | '0';
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function parseBudgetSearch(raw: Record<string, unknown>): BudgetSearch {
  const year = wholeNumber(String(raw.year));
  const builder = raw.budgetBuilder === undefined ? undefined : String(raw.budgetBuilder);
  return {
    ...(year !== null && year >= 2000 && year <= 2200 ? { year } : {}),
    ...(typeof raw.month === 'string' && MONTH.test(raw.month) ? { month: raw.month } : {}),
    ...(typeof raw.budgetLine === 'string' && /^[0-9a-f-]{36}$/i.test(raw.budgetLine) ? { budgetLine: raw.budgetLine } : {}),
    ...(builder === '1' || builder === '0' ? { budgetBuilder: builder } : {}),
  };
}

export interface BudgetYear {
  fiscalYear: number;
  months: string[];
  allowed: boolean;
  budget: Budget | null;
}

/** The years to choose from: the ones with a budget, this financial year and the next. */
export function yearsOf(list: BudgetList): BudgetYear[] {
  const years = new Map<number, BudgetYear>(list.years.map((y) => [y.fiscalYear, { ...y, budget: null }]));
  for (const budget of list.budgets) years.set(budget.fiscalYear, { fiscalYear: budget.fiscalYear, months: budget.months, allowed: true, budget });
  return [...years.values()].sort((a, b) => a.fiscalYear - b.fiscalYear);
}

/** With this many months or fewer left, a profile with no budget starts on the next year (ux.md §3.1). */
const LATE_MONTHS = 3;

/** The year the page opens on: the asked one, else this year's, else (late in the year, where the plan has it) the next. */
export function yearShown(years: readonly BudgetYear[], asked: number | undefined, currentYear: number, today: string): BudgetYear {
  const find = (year: number) => years.find((y) => y.fiscalYear === year);
  const current = find(currentYear)!;
  const next = find(currentYear + 1);
  const left = current.months.filter((m) => m >= today.slice(0, 7)).length;
  return (asked !== undefined ? find(asked) : undefined) ?? (current.budget ? current : next?.budget || (next?.allowed && left <= LATE_MONTHS) ? next! : current);
}

/** The month the page opens on: the asked one when the budget has it, else today's, else the first. */
export function monthShown(months: readonly string[], asked: string | undefined, today: string): string {
  if (asked && months.includes(asked)) return asked;
  return months.includes(today.slice(0, 7)) ? today.slice(0, 7) : months[0]!;
}

export const finiteCap = (cap: number | null): number | null => (cap === null || cap >= OPEN_CAP ? null : cap);

const TYPED = /^\d{1,13}(\.\d{1,3})?$/;
const DECIMALS: Record<Currency, number> = { ILS: 2, USD: 2, EUR: 2, JOD: 3, GBP: 2, EGP: 2, LBP: 2, KWD: 3 };

/** What was typed as the wire's canonical amount, or null: digits, a dot, thousands commas; Arabic-Indic digits too. */
export function amountOf(typed: string, currency: Currency): string | null {
  const text = typed.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/٫/g, '.').replace(/[,٬\s]/g, '');
  if (!TYPED.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > DECIMALS[currency]) return null;
  return `${whole!.replace(/^0+(?=\d)/, '')}.${fraction.padEnd(DECIMALS[currency], '0')}`;
}

export const isZero = (amount: string): boolean => /^-?0*(\.0*)?$/.test(amount);
/** The amount as a person types it back: no thousands, no empty decimals. */
export const typedOf = (amount: string): string => amount.replace(/\.0+$/, '');

// ---- when a line is paid ------------------------------------------------------------------------------------------

export type Timing = 'every' | 'chosen' | 'once' | 'each';
export interface TimingDraft {
  timing: Timing;
  /** The one amount of `every`, `chosen` and `once`. */
  amount: string;
  /** The months of `chosen` (any) and `once` (the first). */
  chosen: string[];
  /** `each`: what every month says, as typed. */
  each: Record<string, string>;
}

/** How a stored line reads back in the drawer, from month `from` on (an approved budget's earlier months are apart). */
export function timingOf(amounts: Amounts, months: readonly string[], from: string | null): TimingDraft {
  const scope = from === null ? months : months.filter((m) => m >= from);
  const paid = scope.filter((m) => amounts[m] !== undefined);
  const values = new Set(paid.map((m) => amounts[m]));
  const first = paid[0];
  const base = { amount: first ? typedOf(amounts[first]!) : '', chosen: paid, each: Object.fromEntries(scope.map((m) => [m, amounts[m] ? typedOf(amounts[m]!) : ''])) };
  if (values.size > 1) return { ...base, timing: 'each', amount: '' };
  if (paid.length === scope.length) return { ...base, timing: 'every' };
  return { ...base, timing: paid.length === 1 ? 'once' : 'chosen' };
}

/** The months and amounts a draft means; null while an amount is missing or not a number. */
export function amountsFrom(draft: TimingDraft, months: readonly string[], currency: Currency): Amounts | null {
  if (draft.timing === 'each') {
    const typed = months.filter((m) => (draft.each[m] ?? '').trim() !== '');
    const entries = typed.map((m) => [m, amountOf(draft.each[m]!, currency)] as const);
    if (entries.length === 0 || entries.some(([, a]) => a === null)) return null;
    const some = entries.filter(([, a]) => !isZero(a!));
    return some.length === 0 ? null : (Object.fromEntries(some) as Amounts);
  }
  const amount = amountOf(draft.amount, currency);
  if (amount === null || isZero(amount)) return null;
  const chosen = draft.timing === 'every' ? months : draft.timing === 'once' ? draft.chosen.slice(0, 1) : months.filter((m) => draft.chosen.includes(m));
  return chosen.length === 0 ? null : Object.fromEntries(chosen.map((m) => [m, amount]));
}

/** Runs of neighbouring months with the same amount, for "Jan – Feb · ₪1,100"; months with nothing are left out. */
export function amountRuns(amounts: Amounts, months: readonly string[]): Array<{ from: string; to: string; amount: string }> {
  const runs: Array<{ from: string; to: string; amount: string }> = [];
  let previous = -2;
  months.forEach((m, i) => {
    const amount = amounts[m];
    if (amount === undefined) return;
    const last = runs[runs.length - 1];
    if (last && previous === i - 1 && last.amount === amount) last.to = m;
    else runs.push({ from: m, to: m, amount });
    previous = i;
  });
  return runs;
}

// ---- the builder --------------------------------------------------------------------------------------------------

export interface BuilderRow {
  key: string;
  suggestion: BudgetSuggestion;
  checked: boolean;
  typed: string;
}

const keyOf = (l: { direction: string; categoryId?: string | null; customerId?: string | null; currency: string }) => `${l.direction}|${l.categoryId ?? ''}|${l.customerId ?? ''}|${l.currency}`;

/** The suggestions as rows, all ticked, or as many as the plan has room for. */
export function builderRows(suggestions: readonly BudgetSuggestion[], room: number | null): BuilderRow[] {
  return suggestions.map((suggestion, i) => ({ key: keyOf(suggestion), suggestion, checked: room === null || i < room, typed: typedOf(Object.values(suggestion.amounts)[0] ?? '') }));
}

export interface Answer {
  typed: string;
  currency: Currency;
}

/** Nothing is asked twice: a question whose category (or income) is already suggested is left out, and an empty set with it. */
export function questionsLeft(sets: readonly BudgetQuestionSet[], suggestions: readonly BudgetSuggestion[]): BudgetQuestionSet[] {
  const known = new Set(suggestions.filter((s) => s.customerId === null).map((s) => `${s.direction}|${s.categoryId ?? ''}`));
  return sets.map((s) => ({ ...s, questions: s.questions.filter((q) => !known.has(`${q.direction}|${q.categoryId ?? ''}`)) })).filter((s) => s.questions.length > 0);
}

/** The lines the builder adds; null when something ticked or typed isn't an amount. */
export function linesOf(rows: readonly BuilderRow[], answers: ReadonlyArray<{ question: { direction: 'IN' | 'OUT'; categoryId: string | null }; answer: Answer }>, months: readonly string[]): NewBudgetLine[] | null {
  const lines: Array<NewBudgetLine | null> = [
    ...rows.filter((r) => r.checked).map(({ suggestion: s, typed }): NewBudgetLine | null => {
      const amount = amountOf(typed, s.currency);
      if (amount === null || isZero(amount)) return null;
      // An untouched amount keeps the suggestion's own months, which may differ (a retainer that changes in June).
      const untouched = typed === typedOf(Object.values(s.amounts)[0] ?? '');
      return { direction: s.direction, currency: s.currency, amounts: untouched ? s.amounts : Object.fromEntries(Object.keys(s.amounts).map((m) => [m, amount])), categoryId: s.categoryId, customerId: s.customerId, source: s.source };
    }),
    ...answers.map(({ question, answer }): NewBudgetLine | null => {
      const amount = amountOf(answer.typed, answer.currency);
      return amount === null || isZero(amount) ? null : { direction: question.direction, currency: answer.currency, amounts: Object.fromEntries(months.map((m) => [m, amount])), categoryId: question.categoryId, source: 'QUESTION' };
    }),
  ];
  return lines.some((l) => l === null) ? null : (lines as NewBudgetLine[]);
}

// ---- the month ----------------------------------------------------------------------------------------------------

export const GROUPS = ['income', 'everyMonth', 'someMonths', 'transfers'] as const;
export type Group = (typeof GROUPS)[number];
export type MonthRow = BudgetMonth['lines'][number];

/** Each group's rows with their lines, in the page's order; `currency` narrows to one. */
export function groupRows(month: BudgetMonth, lines: readonly BudgetLine[], currency: Currency | null): Array<{ group: Group; rows: Array<{ row: MonthRow; line: BudgetLine }> }> {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const rows = month.lines.flatMap((row) => {
    const line = byId.get(row.lineId);
    return line && (currency === null || line.currency === currency) ? [{ row, line }] : [];
  });
  return GROUPS.map((group) => ({ group, rows: rows.filter(({ row }) => row.group === group) })).filter((g) => g.rows.length > 0);
}

/** A bar's width, 0–100. For drawing only: the amounts beside it are the exact ones. */
export function shareOf(actual: string, budgeted: string, currency: Currency): number {
  const of = parseAmountToMinor(budgeted, currency);
  return of > 0 ? Math.max(0, Math.min(100, (parseAmountToMinor(actual, currency) / of) * 100)) : 0;
}

const dayOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDate();
/** The last day of a month, as a date. */
export const monthLastDay = (month: string): string => addDays(`${addMonthsToMonth(month, 1)}-01`, -1);

/** Where an even pace would be today, 0–100; null outside this month. */
export function paceOf(month: string, today: string): number | null {
  if (today.slice(0, 7) !== month) return null;
  return (dayOf(today) / dayOf(monthLastDay(month))) * 100;
}

/** A remaining figure on screen never goes below zero: the "Over by" chip says the rest. */
export const remainingShown = (remaining: string): string => (remaining.startsWith('-') ? remaining.replace(/^-/, '').replace(/[1-9]/g, '0').replace(/^0+(?=\d)/, '') : remaining);
export const overBy = (remaining: string): string => remaining.replace(/^-/, '');
