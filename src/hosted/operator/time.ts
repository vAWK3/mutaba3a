import { getLocale } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { waitingOf } from '../data/signupReviews';

/**
 * MUT-460/461: the operator console's times, with Western digits in both languages, as the rest of the portal's
 * figures. "3 hours ago" for how long since (a signup, a last sign-in); a date and time for an instant (a link's expiry).
 */
export function agoText(iso: string, now: Date, language: Language): string {
  const since = waitingOf(iso, now);
  return new Intl.RelativeTimeFormat(getLocale(language), { numeric: 'always' }).format(-since.count, since.unit);
}

/** Always 24-hour (Basel, 2026-11-28): never an am/pm period, in either language. */
const CLOCK_24H = { hourCycle: 'h23' } as const;

export function instantText(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(getLocale(language), { dateStyle: 'medium', timeStyle: 'short', ...CLOCK_24H }).format(new Date(iso));
}

/** MUT-527: a time today ("01:12"), for the step-up window's end. */
export function clockText(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(getLocale(language), { timeStyle: 'short', ...CLOCK_24H }).format(new Date(iso));
}

export function dayText(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(getLocale(language), { dateStyle: 'medium' }).format(new Date(iso));
}
