import type { IsoDate } from '../dates.js';
import { WEEKDAYS, type Weekday } from './prefs.js';

/**
 * MUT-1002: the wall clock in a timezone at an instant, and the instants a local day starts and ends. Intl only (the
 * runtime's tz database), so daylight saving moves with it.
 */
export interface LocalClock {
  date: IsoDate;
  /** Minutes since local midnight, 0..1439. */
  minutes: number;
  weekday: Weekday;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
    formatters.set(timezone, f);
  }
  return f;
}

function parts(timezone: string, at: Date): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of formatterFor(timezone).formatToParts(at)) out[p.type] = p.value;
  return out;
}

export function localClock(timezone: string, at: Date): LocalClock {
  const p = parts(timezone, at);
  const weekday = (p.weekday ?? '').slice(0, 3).toLowerCase() as Weekday;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: WEEKDAYS.includes(weekday) ? weekday : 'sun' };
}

/** The zone's offset from UTC at `at`, in milliseconds (local = UTC + offset). */
function offsetAt(timezone: string, at: Date): number {
  const p = parts(timezone, at);
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant local midnight of `date` falls on (twice refined, for a day whose offset changes). */
export function startOfLocalDay(timezone: string, date: IsoDate): Date {
  const midnightUtc = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
  let guess = midnightUtc - offsetAt(timezone, new Date(midnightUtc));
  guess = midnightUtc - offsetAt(timezone, new Date(guess));
  return new Date(guess);
}

/** [start, end) of the local day `date`. */
export function localDayBounds(timezone: string, date: IsoDate): { from: Date; to: Date } {
  const next = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + 1)).toISOString().slice(0, 10);
  return { from: startOfLocalDay(timezone, date), to: startOfLocalDay(timezone, next) };
}
