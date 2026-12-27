import type { Schemas } from '../../api/client';

/**
 * MUT-2576 (ADR-780, epic MUT-1747): the month of hours an HR app filed to the accountant, as pure rules. These are
 * employees' health data: nothing here keeps, logs or counts a figure, and analytics gets bands and an enum only.
 */
export type HoursAnswer = Schemas['PayrollHoursAnswer'];
export type HoursItem = Extract<HoursAnswer, { access: 'full' }>['items'][number];
export type HoursFigures = HoursItem['figures'];
export type HoursSession = NonNullable<HoursFigures['perDay'][number]['sessions']>[number];

/** The server's feature: named only to somebody who opens a client's payroll (MUT-2575). */
export const PAYROLL_HOURS_FEATURE = 'payroll_hours';

export type FigureKey = 'days' | 'hours' | 'overtime1' | 'overtime2' | 'restDay' | 'vacation' | 'sick' | 'unpaid' | 'other' | 'holidays';
export const FIGURE_KEYS: readonly FigureKey[] = ['days', 'hours', 'overtime1', 'overtime2', 'restDay', 'vacation', 'sick', 'unpaid', 'other', 'holidays'];
/** Always a column, whatever their value. */
const CORE: ReadonlySet<FigureKey> = new Set(['days', 'hours']);
const IN_MINUTES: ReadonlySet<FigureKey> = new Set(['hours', 'overtime1', 'overtime2', 'restDay']);

/** The overtime rates of each country's two bands (the country pack's names; Israel's are 125% and 150%). */
const OVERTIME_RATES: Readonly<Record<string, readonly [number, number]>> = { IL: [125, 150] };
export const overtimeRates = (jurisdiction: string): readonly [number, number] => OVERTIME_RATES[jurisdiction] ?? OVERTIME_RATES.IL!;

type Totals = Pick<HoursFigures, 'days' | 'minutes' | 'overtimeMinutes' | 'vacationDays' | 'sickDays' | 'unpaidLeaveDays' | 'otherLeaveDays' | 'paidHolidayDays'>;

/** One figure out of the totals; null = not known. Undefined only for a partial set (the earlier values). */
function pick(totals: Partial<Totals>, key: FigureKey): number | null | undefined {
  const overtime = totals.overtimeMinutes;
  const band = (name: 'band1' | 'band2' | 'rest') => (overtime === undefined ? undefined : overtime === null ? null : overtime[name]);
  switch (key) {
    case 'days':
      return totals.days;
    case 'hours':
      return totals.minutes;
    case 'overtime1':
      return band('band1');
    case 'overtime2':
      return band('band2');
    case 'restDay':
      return band('rest');
    case 'vacation':
      return totals.vacationDays;
    case 'sick':
      return totals.sickDays;
    case 'unpaid':
      return totals.unpaidLeaveDays;
    case 'other':
      return totals.otherLeaveDays;
    case 'holidays':
      return totals.paidHolidayDays;
  }
}

export const figureOf = (item: HoursItem, key: FigureKey): number | null => pick(item.figures, key) ?? null;

/** What the figure was before the current version; undefined where it didn't change, null where it was not known. */
export function earlierOf(item: HoursItem, key: FigureKey): number | null | undefined {
  if (!item.changed) return undefined;
  const was = pick(item.changed as Partial<Totals>, key);
  return was === figureOf(item, key) ? undefined : was;
}

/** The columns the month needs: a figure nobody has a value in (all zero or not known, none changed) is left out. */
export function figureColumns(items: readonly HoursItem[]): FigureKey[] {
  return FIGURE_KEYS.filter((key) => CORE.has(key) || items.some((item) => Boolean(figureOf(item, key)) || earlierOf(item, key) !== undefined));
}

export const formatMinutes = (minutes: number): string => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;

/** A figure as it reads and copies: hours as h:mm, a plain 0 for none. Not known is the caller's word, never 0. */
export const formatFigure = (key: FigureKey, value: number): string => (value === 0 ? '0' : IN_MINUTES.has(key) ? formatMinutes(value) : String(value));

/** Day 0 of the following month is this month's last. */
const daysIn = (month: string) => {
  const day = new Date(`${month}-01T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() + 1, 0);
  return day.getUTCDate();
};
const dayOf = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`;

/** The month's days inside a sick period (one still going on runs to the month's end). */
export function sickDaysOfMonth(month: string, periods: HoursFigures['sickPeriods']): Set<string> {
  const days = Array.from({ length: daysIn(month) }, (_, i) => dayOf(month, i + 1));
  return new Set(days.filter((day) => periods.some((p) => p.from <= day && (p.to === null || day <= p.to))));
}

const WEEK = 7;

/** The month in weeks from Sunday; null = a cell of another month. */
export function monthWeeks(month: string): Array<Array<string | null>> {
  const lead = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const cells: Array<string | null> = [...Array<null>(lead).fill(null), ...Array.from({ length: daysIn(month) }, (_, i) => dayOf(month, i + 1))];
  while (cells.length % WEEK) cells.push(null);
  return Array.from({ length: cells.length / WEEK }, (_, i) => cells.slice(i * WEEK, (i + 1) * WEEK));
}

/** A shift's start and end in the business's time zone, exactly as sent: the text of the instant, never this device's clock. */
export function clockRange({ start, end }: HoursSession): string {
  const nights = Math.round((Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 86_400_000);
  return `${start.slice(11, 16)} – ${end.slice(11, 16)}${nights > 0 ? ` (+${nights})` : ''}`;
}

export type EmployeesBand = 'one' | 'up_to_10' | 'up_to_50' | 'over_50';
export const employeesBand = (count: number): EmployeesBand => (count <= 1 ? 'one' : count <= 10 ? 'up_to_10' : count <= 50 ? 'up_to_50' : 'over_50');

export type AfterHours = 'none' | 'first' | 'changed';
/** What an uploaded payslip answers: no hours, the month's hours, or hours that changed after the last payslip. */
export const afterHoursOf = (item: HoursItem | undefined): AfterHours => (!item ? 'none' : item.payslipOutdated ? 'changed' : 'first');
