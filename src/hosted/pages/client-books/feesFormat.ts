import { getLocale } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';

/** A calendar month ("2027-01") as «كانون الثاني 2027» / "January 2027" (the Levantine month names come with the locale). */
export function formatMonth(month: string, language: Language): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return '—';
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
}
