import { getLocale, useLanguage } from '../../lib/i18n/core';
import { CLOCK_24H } from '../format/dates';

/** "Tue 15 Dec, 10:30": 24-hour, the viewer's zone. */
export function useCallTime(): (iso: string) => string {
  const { language } = useLanguage();
  return (iso) => new Intl.DateTimeFormat(getLocale(language), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...CLOCK_24H }).format(new Date(iso));
}
