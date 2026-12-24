import { getLocale } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { formatDay } from '../../lib/dates';

/**
 * Two kinds of time on the wire (M6): calendar dates (`YYYY-MM-DD`, already in
 * the organization's calendar) and instants (ISO date-times). A calendar date is
 * formatted as that same day in UTC, so no zone can move it to the day before;
 * an instant is shown in the viewer's own (device) time zone, never the profile's.
 */

const MISSING = '—';

/**
 * The browser's local calendar date, `YYYY-MM-DD` — used only as the expense
 * drawer's default `occurredOn` (MUT-44). Deliberately not `toISOString()`,
 * which reads the UTC date: a user in Asia/Jerusalem recording an expense at
 * 01:00 local time would otherwise get it dated yesterday — the exact bug
 * `src/lib/dates.ts`'s `todayLocalISO()` was written to fix on the local app.
 */
export function todayLocalISO(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** A calendar date as the portal shows it (one helper for the portal and the shared date input, src/lib/dates.ts). */
export { formatDay } from '../../lib/dates';

/**
 * MUT-1975: a calendar date as its day and month name ("13 January"; «13 كانون الثاني» through getLocale, ADR-253), for
 * a quote's "Until …". The day as written, never moved by a zone.
 */
export function formatDayMonth(value: string | null | undefined, language: Language): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return MISSING;
  return new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
}

/** MUT-2539: a month's name alone ("December"; «كانون الأول» through getLocale, ADR-253), from `YYYY-MM` or any day in it. */
export function formatMonthName(value: string, language: Language): string {
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', timeZone: 'UTC' }).format(new Date(`${value.slice(0, 7)}-01T00:00:00Z`));
}

/** An instant as a day in the viewer's local time zone (Basel, 2026-11-29: never the profile's zone). */
export function formatInstant(value: string | null | undefined, language: Language): string {
  if (!value) return MISSING;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return MISSING;
  return new Intl.DateTimeFormat(getLocale(language), { dateStyle: 'medium' }).format(date);
}

/** Always 24-hour (Basel, 2026-11-28): never an am/pm period, in any language. Spread into every Intl time format. */
export const CLOCK_24H = { hourCycle: 'h23' } as const;

/** MUT-1297: an instant as its day and time ("6 Dec 2026, 21:40"), in the viewer's local zone (Recent emails). */
export function formatInstantTime(value: string | null | undefined, language: Language): string {
  if (!value) return MISSING;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return MISSING;
  return new Intl.DateTimeFormat(getLocale(language), { dateStyle: 'medium', timeStyle: 'short', ...CLOCK_24H }).format(date);
}

/** MUT-753: an instant as "27 January 2027" (Levantine month names in Arabic, ADR-253), in the viewer's local zone. */
export function formatLongDay(value: string | null | undefined, language: Language): string {
  if (!value) return MISSING;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return MISSING;
  return new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

/**
 * MUT-1647: a calendar date as its weekday and day ("Sunday 21 December"; «الأحد 21 كانون الأول», Levantine months and
 * Western digits through `getLocale`), for a reset day within the next week or month. Read as that day in UTC, like
 * every calendar date.
 */
export function formatWeekdayDay(value: string | null | undefined, language: Language): string {
  if (!value) return MISSING;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return MISSING;
  return new Intl.DateTimeFormat(getLocale(language), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date);
}

const KIB = 1024;
const MIB = KIB * KIB;

/** A file size for people: KB below a megabyte, MB with one decimal above. */
export function formatSize(bytes: number, language: Language): string {
  const locale = getLocale(language);
  if (bytes < MIB) {
    return new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 0 }).format(Math.max(1, Math.round(bytes / KIB)));
  }
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(bytes / MIB);
}

/**
 * Today's calendar date in an IANA zone, `YYYY-MM-DD` (MUT-133, R3). The server
 * refuses a future `occurredOn`/`paidAt` against the profile's zone
 * (`todayIn(organization.timezone)`), so a date default or `max` that predicts
 * that check must use the same zone, not the browser's. An unknown zone falls
 * back to the browser calendar rather than throwing inside a form.
 */
/** MUT-227: the server refuses a money date more than this many days before the profile's today (ADR-086). */
export const MONEY_DATE_FLOOR_DAYS = 3660;

/** The earliest money date the server accepts, given the profile's today (YYYY-MM-DD). */
export function moneyDateFloor(today: string): string {
  return shiftDays(today, -MONEY_DATE_FLOOR_DAYS);
}

/** MUT-392: the server refuses an Owed or expense date more than this many days after the profile's today (ADR-169). */
export const MONEY_DATE_CEILING_DAYS = 3660;

/** The latest date the server accepts for an Owed or an expense, given the profile's today (YYYY-MM-DD). */
export function moneyDateCeiling(today: string): string {
  return shiftDays(today, MONEY_DATE_CEILING_DAYS);
}

/** MUT-392 (D3): the server's default Owed due date, EOM_15 — the 15th of the month after `occurredOn`. */
export function owedDefaultDueDate(occurredOn: string): string {
  const [y, m] = occurredOn.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 15)).toISOString().slice(0, 10);
}

function shiftDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

export function todayInZone(timeZone: string, now: Date = new Date()): string {
  try {
    // en-CA formats a calendar date as YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return todayLocalISO(now);
  }
}

/**
 * MUT-1353 (ADR-469, plan T15): the trial's last covered day for the live preview in Add client and Change length.
 * Days are Asia/Jerusalem calendar days and day 1 is `startDay` (today, for a new trial), as on the server
 * (`trialLastDayOf`); the server's own `lastDay` wins once it answers.
 */
export const TRIAL_TIMEZONE = 'Asia/Jerusalem';

export function trialTodayOf(now: Date = new Date()): string {
  return todayInZone(TRIAL_TIMEZONE, now);
}

export function trialLastDayOf(startDay: string, days: number): string {
  return shiftDays(startDay, days - 1);
}

/** Whole days from `today` to `lastDay`: 0 on the last day itself, negative once it passed. */
export function daysUntil(today: string, lastDay: string): number {
  const at = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y!, m! - 1, d!);
  };
  return Math.round((at(lastDay) - at(today)) / 86_400_000);
}


/**
 * MUT-2214: when a quote was accepted, "6 December 2026, 21:40", 24-hour, in the viewer's own zone. When the business
 * marked it for a day it gave (`source` OWNER, `on` not the day of `at` there), only that day: the recording time is not
 * when the customer said yes.
 */
export function formatAcceptedAt(acceptance: { on: string; at: string; source?: 'CUSTOMER' | 'OWNER' }, language: Language): string {
  const at = new Date(acceptance.at);
  const locale = getLocale(language);
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(at);
  const localIso = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  if (Number.isNaN(at.getTime()) || (acceptance.source === 'OWNER' && localIso !== acceptance.on)) return formatDay(acceptance.on, language);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', ...CLOCK_24H }).format(at);
  return `${day}, ${time}`;
}
