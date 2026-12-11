import { useLanguage, useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import type { PilotEndNotice } from '../data/pilotEnd';
import { formatInstant } from '../format/dates';

/** The Home line's sentence for a notice: the date, or "tomorrow" / "today" at the end. The recap sheet (MUT-1697) titles itself with it. */
export function usePilotNoticeText(): (notice: PilotEndNotice) => string {
  const t = useT();
  const tp = useTp();
  const { language } = useLanguage();
  const date = (iso: string) => formatInstant(iso, language);
  return (notice) =>
    notice.kind === 'grace'
      ? t('hosted.billing.pilotEnd.line.grace', { date: date(notice.starterOn) })
      : notice.kind === 'running' && notice.stage === 'end'
        ? t('hosted.billing.pilotEnd.line.today')
        : notice.kind === 'running' && notice.stage === 'd1'
          ? t('hosted.billing.pilotEnd.line.tomorrow')
          : notice.strong
            ? tp('hosted.billing.pilotEnd.line.daysLeft', notice.daysLeft, { date: date(notice.endsAt) })
            : t('hosted.billing.pilotEnd.line.ends', { date: date(notice.endsAt) });
}
