/**
 * Calendar-grid arithmetic for DateField (MUT-588): pure functions on `YYYY-MM-DD` / `YYYY-MM` strings, computed in
 * UTC so no time zone can move a day. Nothing here formats text; names come from Intl with getLocale(language).
 */

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** `YYYY-MM-DD` that names a real day (2026-02-30 is not one). */
export function isRealDay(value: string): boolean {
  const match = DAY.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d);
}

/** `YYYY-MM` with a month from 01 to 12. */
export function isRealMonth(value: string): boolean {
  const match = MONTH.exec(value);
  return Boolean(match) && Number(match![2]) >= 1 && Number(match![2]) <= 12;
}

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (date: Date) => `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

export const addDays = (day: string, n: number): string => {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + n);
  return toDay(date);
};

/** Same day-of-month `n` months on, held to the end of a shorter month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(day: string, n: number): string {
  const date = toDate(day);
  const dom = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + n);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(dom, last));
  return toDay(date);
}

/** Months on a `YYYY-MM` value. */
export function addMonthsToMonth(month: string, n: number): string {
  return addMonths(`${month}-01`, n).slice(0, 7);
}

/** 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (day: string): number => toDate(day).getUTCDay();

/** The first day of the week holding `day`, for a week that starts on `weekStart` (0 Sunday, 6 Saturday). */
export function startOfWeek(day: string, weekStart: number): string {
  return addDays(day, -((weekdayOf(day) - weekStart + 7) % 7));
}

export const endOfWeek = (day: string, weekStart: number): string => addDays(startOfWeek(day, weekStart), 6);

/** The weeks of `month` (`YYYY-MM`) as rows of seven days, padded with the neighbouring months' days. */
export function monthGrid(month: string, weekStart: number): string[][] {
  const first = `${month}-01`;
  const last = addDays(addMonths(first, 1), -1);
  const rows: string[][] = [];
  for (let start = startOfWeek(first, weekStart); start <= last; start = addDays(start, 7)) {
    rows.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return rows;
}

/** Keeps `day` inside the optional `min` / `max` (both `YYYY-MM-DD`). */
export function clampDay(day: string, min?: string, max?: string): string {
  if (min && isRealDay(min) && day < min) return min;
  if (max && isRealDay(max) && day > max) return max;
  return day;
}

export const inRange = (value: string, min?: string, max?: string): boolean => !((min && value < min) || (max && value > max));

/**
 * What a person types into a day field, to `YYYY-MM-DD`: the ISO form itself, or day / month / year with `/`, `.` or
 * `-` between (Latin digits, or Arabic-Indic and Persian ones typed on an Arabic keyboard). Null when it is no real day.
 */
export function parseTypedDay(text: string): string | null {
  const latin = text.trim().replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
  if (DAY.test(latin)) return isRealDay(latin) ? latin : null;
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(latin);
  if (!match) return null;
  const iso = `${match[3]}-${pad(Number(match[2]))}-${pad(Number(match[1]))}`;
  return isRealDay(iso) ? iso : null;
}

/** A day as a person reads and types it: `YYYY-MM-DD` to `dd/MM/yyyy`, Latin digits in every language. */
export const typedDay = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** A month as a person types it: `YYYY-MM` to `MM/yyyy`. */
export const typedMonth = (month: string): string => `${month.slice(5, 7)}/${month.slice(0, 4)}`;

/** The month field's typed text, to `YYYY-MM`: the ISO form, or month / year (`11/2026`). */
export function parseTypedMonth(text: string): string | null {
  const latin = text.trim().replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
  if (MONTH.test(latin)) return isRealMonth(latin) ? latin : null;
  const match = /^(\d{1,2})[/.-](\d{4})$/.exec(latin);
  if (!match) return null;
  const iso = `${match[2]}-${pad(Number(match[1]))}`;
  return isRealMonth(iso) ? iso : null;
}
