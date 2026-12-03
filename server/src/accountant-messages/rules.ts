import { addDays, type IsoDate } from '../dates.js';
import { localClock, startOfLocalDay } from '../reminders/local-time.js';
import { isQuietMinutes, QUIET_END_MINUTES } from '../reminders/quiet-hours.js';
import { monthPlus, USAGE_TIMEZONE, usageMonthOf } from '../usage/month.js';

/**
 * MUT-981 (epic MUT-977, plan §4, ADR draft D): the rules of sending accountant messages, as named numbers and pure
 * time maths. Every day, week and month here is an Asia/Jerusalem one (the usage month's zone).
 *
 * Cadence (pending Basel, decision mut-977-1203092751-mac-2, option A): one accountant reaches a client book at most once
 * a day and 3 times a week (Sunday to Saturday). Accountant messages are outside the system reminders' cap (MUT-601).
 */
export const MESSAGE_TIMEZONE = USAGE_TIMEZONE;
export const CADENCE_PER_DAY = 1;
export const CADENCE_PER_WEEK = 3;
/** Abuse limit: sends one accountant may create in a day (the mailer's per-recipient cap still applies on top). */
export const DAILY_SEND_CAP = 20;
/** Scheduling is offered 08:30 to 20:30 (push and email never go 21:00 to 08:30; they wait until 08:30). */
export const SCHEDULE_FIRST_MINUTES = QUIET_END_MINUTES;
export const SCHEDULE_LAST_MINUTES = 20 * 60 + 30;
/** A scheduled time this far in the past still counts as now (a slow form, a clock a little behind). */
export const PAST_GRACE_MS = 60_000;
/** The dispatcher: deliveries a run sends, sends a run claims, when a SENDING send is taken again, and a delivery's hold. */
export const DELIVERIES_PER_RUN = 200;
export const SENDS_PER_RUN = 20;
export const STALE_SEND_MS = 10 * 60_000;
export const DELIVERY_LEASE_MS = 5 * 60_000;
/** Sends and their deliveries are kept 13 months (the messages clients read stay). */
export const SEND_RETENTION_MONTHS = 13;

/** The instant the wall clock in `timezone` shows `minutes` after midnight on `date` (daylight saving included). */
export function localInstant(timezone: string, date: IsoDate, minutes: number): Date {
  const midnight = startOfLocalDay(timezone, date);
  let guess = new Date(midnight.getTime() + minutes * 60_000);
  // A day whose offset changed before `minutes` (the spring or autumn move): correct by what the clock shows.
  const shown = localClock(timezone, guess);
  if (shown.date === date && shown.minutes !== minutes) guess = new Date(guess.getTime() + (minutes - shown.minutes) * 60_000);
  return guess;
}

/** When push and email may go: `at` itself outside quiet hours, else the next 08:30. */
export function nextSendableAt(at: Date, timezone: string = MESSAGE_TIMEZONE): Date {
  const clock = localClock(timezone, at);
  if (!isQuietMinutes(clock.minutes)) return at;
  const day = clock.minutes < QUIET_END_MINUTES ? clock.date : addDays(clock.date, 1);
  return localInstant(timezone, day, QUIET_END_MINUTES);
}

/** A time a send may be scheduled for: 08:30 to 20:30 (both included) in Jerusalem. */
export function isSchedulable(at: Date): boolean {
  const { minutes } = localClock(MESSAGE_TIMEZONE, at);
  return minutes >= SCHEDULE_FIRST_MINUTES && minutes <= SCHEDULE_LAST_MINUTES;
}

export interface Window {
  from: Date;
  to: Date;
}

/** The Jerusalem day holding `at`. */
export function dayWindow(at: Date): Window {
  const { date } = localClock(MESSAGE_TIMEZONE, at);
  return { from: startOfLocalDay(MESSAGE_TIMEZONE, date), to: startOfLocalDay(MESSAGE_TIMEZONE, addDays(date, 1)) };
}

const WEEKDAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 } as const;

/** The Jerusalem week (Sunday to Saturday) holding `at`. */
export function weekWindow(at: Date): Window {
  const { date, weekday } = localClock(MESSAGE_TIMEZONE, at);
  const sunday = addDays(date, -WEEKDAY_INDEX[weekday]);
  return { from: startOfLocalDay(MESSAGE_TIMEZONE, sunday), to: startOfLocalDay(MESSAGE_TIMEZONE, addDays(sunday, 7)) };
}

/** The usage month holding `at` (YYYY-MM) and its bounds. */
export function monthWindow(at: Date): Window & { month: string } {
  const month = usageMonthOf(at);
  return { month, from: startOfLocalDay(MESSAGE_TIMEZONE, `${month}-01`), to: startOfLocalDay(MESSAGE_TIMEZONE, `${monthPlus(month, 1)}-01`) };
}

/** Whether a client book with these counts in the send's day and week can take one more. */
export function cadenceExclusion(counts: { day: number; week: number } | undefined): 'CADENCE_DAY' | 'CADENCE_WEEK' | null {
  if (!counts) return null;
  if (counts.day >= CADENCE_PER_DAY) return 'CADENCE_DAY';
  if (counts.week >= CADENCE_PER_WEEK) return 'CADENCE_WEEK';
  return null;
}
