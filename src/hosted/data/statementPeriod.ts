import type { LedgerPeriod } from './filters';

/**
 * MUT-803 (ADR-355 point 9): the Statement drawer's own period. A month, a run of months (across years), this year, all
 * of it, or exact days. Pure: days are `YYYY-MM-DD` in the viewer's calendar, months `YYYY-MM`, `today` always passed in.
 * One selection feeds the PDFs and the CSV alike.
 */

export type PeriodMode = 'all' | 'year' | 'month' | 'range' | 'custom';

export interface StatementSelection {
  mode: PeriodMode;
  /** Empty while the person is still typing a day; `all` has none. */
  from: string;
  to: string;
  /** Range mode: the first month tapped, waiting for the second. */
  anchor: string | null;
  /** The year the month grid shows. */
  viewYear: number;
}

/** How far back the grid goes (AC2): 10 years. */
export const GRID_YEARS_BACK = 10;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const pad = (n: number) => String(n).padStart(2, '0');
export const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const monthKey = (year: number, month: number) => `${year}-${pad(month)}`;
const yearOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCFullYear();
const monthOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCMonth() + 1;

export const isDay = (value: string) => DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/** The first day of a `YYYY-MM`. */
export const monthStart = (month: string) => `${month}-01`;
/** The last day of a `YYYY-MM`, but never after today (the current month runs to today). */
export function monthEnd(month: string, today: string): string {
  const end = `${month}-${pad(lastDayOf(yearOf(month), monthOf(month)))}`;
  return end > today ? today : end;
}

/** Whether a month is offered: not after the current one. */
export const monthOffered = (month: string, today: string) => month <= today.slice(0, 7);

/** The grid's first and last year for a given today. */
export const gridYears = (today: string) => ({ min: yearOf(today) - GRID_YEARS_BACK, max: yearOf(today) });

export function selectAll(today: string): StatementSelection {
  return { mode: 'all', from: '', to: '', anchor: null, viewYear: yearOf(today) };
}

export function selectYear(today: string): StatementSelection {
  const year = yearOf(today);
  return { mode: 'year', from: `${year}-01-01`, to: today, anchor: null, viewYear: year };
}

export function selectMonth(month: string, today: string): StatementSelection {
  return { mode: 'month', from: monthStart(month), to: monthEnd(month, today), anchor: null, viewYear: yearOf(month) };
}

/** The drawer opens on the ledger card's Period (AC1): month → that month, quarter → the 3 months, year → This year. */
export function selectionFromCard(period: LedgerPeriod, today: string): StatementSelection {
  const here = today.slice(0, 7);
  if (period === 'month') return selectMonth(here, today);
  if (period === 'quarter') return { ...selectMonths(monthBack(here, 2), here, today), mode: 'range' };
  if (period === 'year') return selectYear(today);
  return selectAll(today);
}

/** `YYYY-MM` a number of months before another. */
export function monthBack(month: string, count: number): string {
  const index = yearOf(month) * 12 + (monthOf(month) - 1) - count;
  return monthKey(Math.floor(index / 12), (index % 12) + 1);
}

/** Two months in either order: the earlier one's first day to the later one's last day. */
export function selectMonths(a: string, b: string, today: string): StatementSelection {
  const [first, last] = a <= b ? [a, b] : [b, a];
  return { mode: 'range', from: monthStart(first), to: monthEnd(last, today), anchor: null, viewYear: yearOf(last) };
}

/** Range on: the first tap starts, the second extends (either order), the third starts again. Range off: one tap is one month. */
export function tapMonth(selection: StatementSelection, month: string, today: string, ranging: boolean): StatementSelection {
  if (!ranging) return selectMonth(month, today);
  if (selection.anchor === null) return { ...selectMonth(month, today), mode: 'range', anchor: month };
  return selectMonths(selection.anchor, month, today);
}

/** Editing a day (B): any day, any year; a future To is capped at today. Empty is allowed while typing. */
export function editDay(selection: StatementSelection, which: 'from' | 'to', value: string, today: string): StatementSelection {
  const capped = which === 'to' && DAY.test(value) && value > today ? today : value;
  const next = { ...selection, mode: 'custom' as const, anchor: null, [which]: capped };
  // A lone From means "from then until today".
  if (which === 'from' && next.to === '' && isDay(capped)) next.to = today;
  return next;
}

export type PeriodProblem = 'reversed' | 'incomplete' | null;

/** `reversed` is the one the person sees ("Start is after end"); `incomplete` only keeps Download off. */
export function periodProblem(selection: StatementSelection): PeriodProblem {
  if (selection.mode === 'all') return null;
  if (!isDay(selection.from) || !isDay(selection.to)) return 'incomplete';
  return selection.from > selection.to ? 'reversed' : null;
}

/** What the server is asked for (`from`/`to` of GET statement and POST statement/pdf); all is no bounds. */
export function rangeOf(selection: StatementSelection): { from?: string; to?: string } {
  if (selection.mode === 'all' || periodProblem(selection)) return {};
  return { from: selection.from, to: selection.to };
}

export type PeriodTelemetry = 'all' | 'year' | 'month' | 'months' | 'custom';

/** The statement event's `period` (AC10). A hand-edited range that happens to equal a month is still `custom`. */
export function telemetryPeriod(selection: StatementSelection): PeriodTelemetry {
  if (selection.mode === 'range') return selection.from.slice(0, 7) === selection.to.slice(0, 7) ? 'month' : 'months';
  return selection.mode;
}

/** The query key part for a selection. */
export const rangeKey = (range: { from?: string; to?: string }) => (range.from && range.to ? `${range.from}_${range.to}` : 'all');
