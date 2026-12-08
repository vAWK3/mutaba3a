import { getLocale } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { CLOCK_24H, todayInZone } from '../format/dates';

/**
 * MUT-1384 (AC8, AC11): the support desk's times, as words the drawer fills in. The reply-by time is the desk's own
 * clock (Asia/Jerusalem, ADR-470); a question's date in the list is the viewer's. Always 24-hour, Levantine month names
 * through `getLocale`. Pure: `now` and the zone come in.
 */

export const DESK_ZONE = 'Asia/Jerusalem';
const WEEK_DAYS = 7;
const DAY_MS = 86_400_000;

export interface ReplyByWhen {
  kind: 'today' | 'tomorrow' | 'weekday' | 'date';
  time: string;
  /** The weekday or the day and month; empty for today and tomorrow. */
  day: string;
}

/** A calendar day (`YYYY-MM-DD`) as a day count, to tell today, tomorrow and a week apart. */
function dayNumber(isoDay: string): number {
  return Date.parse(`${isoDay}T00:00:00Z`) / DAY_MS;
}

function daysApart(at: Date, now: Date, zone: string): number {
  return dayNumber(todayInZone(zone, at)) - dayNumber(todayInZone(zone, now));
}

function clock(at: Date, language: Language, zone: string): string {
  return new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', timeZone: zone, ...CLOCK_24H }).format(at);
}

export function replyByWhen(iso: string, language: Language, now: Date = new Date(), zone: string = DESK_ZONE): ReplyByWhen {
  const at = new Date(iso);
  const time = clock(at, language, zone);
  const apart = daysApart(at, now, zone);
  if (apart <= 0) return { kind: 'today', time, day: '' };
  if (apart === 1) return { kind: 'tomorrow', time, day: '' };
  if (apart < WEEK_DAYS) return { kind: 'weekday', time, day: new Intl.DateTimeFormat(getLocale(language), { weekday: 'long', timeZone: zone }).format(at) };
  return { kind: 'date', time, day: new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', timeZone: zone }).format(at) };
}

export interface ListWhen {
  kind: 'time' | 'yesterday' | 'date';
  text: string;
}

export function listWhen(iso: string, language: Language, now: Date = new Date(), zone?: string): ListWhen {
  const at = new Date(iso);
  const viewerZone = zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const apart = daysApart(at, now, viewerZone);
  if (apart >= 0) return { kind: 'time', text: clock(at, language, viewerZone) };
  if (apart === -1) return { kind: 'yesterday', text: '' };
  return { kind: 'date', text: new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', timeZone: viewerZone }).format(at) };
}
