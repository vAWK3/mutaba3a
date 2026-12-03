import { isValidTimezone, type IsoDate } from '../dates.js';
import { localClock } from './local-time.js';
import { WEEKDAYS, type Weekday } from './prefs.js';

/**
 * MUT-1002 (ADR-384): the opt-in daily check-in, "Anything to log from today?", at the person's time on their days.
 * Stored under `users.reminderPrefs.dailyCheckin`. Both channels are off until the person turns one on.
 */
export const CHECKIN_TIMES = ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30'] as const;
export type CheckinTime = (typeof CHECKIN_TIMES)[number];
export const DEFAULT_CHECKIN_TIME: CheckinTime = '19:30';
export const DEFAULT_CHECKIN_DAYS: readonly Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu'];
/** The sweep runs every 15 minutes; a slot is due in the window that ends at the run. */
export const CHECKIN_SWEEP_MINUTES = 15;
export const DEFAULT_CHECKIN_TIMEZONE = 'Asia/Jerusalem';

export interface DailyCheckinPrefs {
  push: boolean;
  email: boolean;
  time: CheckinTime;
  days: Weekday[];
  timezone: string;
}

export interface DailyCheckinPatch {
  push?: boolean | undefined;
  email?: boolean | undefined;
  time?: CheckinTime | undefined;
  days?: Weekday[] | undefined;
  timezone?: string | undefined;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** `users.reminderPrefs` read back to the check-in's settings; `fallbackTimezone` until the person's device names one. */
export function resolveDailyCheckin(storedPrefs: unknown, fallbackTimezone: string): DailyCheckinPrefs {
  const value = record(record(storedPrefs).dailyCheckin);
  const time = typeof value.time === 'string' && (CHECKIN_TIMES as readonly string[]).includes(value.time) ? (value.time as CheckinTime) : DEFAULT_CHECKIN_TIME;
  const days = Array.isArray(value.days) ? WEEKDAYS.filter((d) => (value.days as unknown[]).includes(d)) : [...DEFAULT_CHECKIN_DAYS];
  const timezone = typeof value.timezone === 'string' && isValidTimezone(value.timezone) ? value.timezone : fallbackTimezone;
  return { push: value.push === true, email: value.email === true, time, days, timezone };
}

/** The stored `reminderPrefs` with `patch` applied to its check-in; every other key is kept. */
export function mergeDailyCheckin(storedPrefs: unknown, patch: DailyCheckinPatch, fallbackTimezone: string): Record<string, unknown> {
  const current = resolveDailyCheckin(storedPrefs, fallbackTimezone);
  const next: DailyCheckinPrefs = {
    push: patch.push ?? current.push,
    email: patch.email ?? current.email,
    time: patch.time ?? current.time,
    days: patch.days ? WEEKDAYS.filter((d) => patch.days!.includes(d)) : current.days,
    timezone: patch.timezone ?? current.timezone,
  };
  return { ...record(storedPrefs), dailyCheckin: next };
}

export function minutesOf(time: CheckinTime): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/**
 * The local day whose slot is due at `now`, or null: the slot is in the window (now - 15 min, now] of the person's
 * zone, on one of their days. A run that comes later than that never sends the slot (a missed slot is not sent late).
 */
export function dueCheckinDay(prefs: Pick<DailyCheckinPrefs, 'time' | 'days' | 'timezone'>, now: Date): IsoDate | null {
  const clock = localClock(prefs.timezone, now);
  const since = clock.minutes - minutesOf(prefs.time);
  if (since < 0 || since >= CHECKIN_SWEEP_MINUTES) return null;
  return prefs.days.includes(clock.weekday) ? clock.date : null;
}

/** Which of the deck's three wordings (MUT-602: v1..v3) a day uses: they take turns, the same for push and mail. */
export function checkinVariant(localDate: IsoDate): 1 | 2 | 3 {
  const day = Math.floor(Date.UTC(Number(localDate.slice(0, 4)), Number(localDate.slice(5, 7)) - 1, Number(localDate.slice(8, 10))) / 86_400_000);
  return ((day % 3) + 1) as 1 | 2 | 3;
}
