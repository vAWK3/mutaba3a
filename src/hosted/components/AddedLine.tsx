import { useLanguage } from '../../lib/i18n/core';
import { formatDay, todayInZone } from '../format/dates';

/**
 * MUT-1793: "Added {date}" under a detail's facts: the day the record entered the app, in the profile's time zone. Nothing
 * when that is the document's own day (the phone's rule, MUT-1794) or the record carries no such time.
 */
export function AddedLine({ at, date, timeZone }: { at: string | null | undefined; date: string | null | undefined; timeZone: string }) {
  const { t, language } = useLanguage();
  if (!at) return null;
  const day = todayInZone(timeZone, new Date(at));
  if (day === date) return null;
  return (
    <p className="hp-muted" data-testid="added-line">
      {t('hosted.dates.added', { date: formatDay(day, language) })}
    </p>
  );
}
