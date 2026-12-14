import type { Language } from '../../../lib/i18n/types';
import { getLocale } from '../../../lib/i18n/core';
import { CLOCK_24H } from '../../format/dates';
import { toInt } from './form101Rules';

/** MUT-1904: dates as the page shows them: Levantine months, Western digits, 24-hour times (never am/pm). */
const valid = (value: string): Date | null => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** "13 كانون الأول 2026" */
export function longDay(value: string, language: Language): string {
  const date = valid(value);
  return date ? new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', year: 'numeric' }).format(date) : value;
}

/** "14:32" */
export function clock(value: string, language: Language): string {
  const date = valid(value);
  return date ? new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', ...CLOCK_24H }).format(date) : value;
}

/** A form date (`YYYY-MM-DD`, a calendar day with no zone) in the UI language. */
export function formDay(value: string, language: Language): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return value;
  return new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(toInt(m[1]!), toInt(m[2]!) - 1, toInt(m[3]!))));
}

