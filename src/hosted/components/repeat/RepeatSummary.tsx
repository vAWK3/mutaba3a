import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { endOf, LAST_DAY, type RepeatForm } from '../../data/repeatRules';
import { formatDay } from '../../format/dates';

/** The one line before saving: «Every month, day 1, until 5 June 2027». */
export function RepeatSummary({ form }: { form: Pick<RepeatForm, 'interval' | 'day' | 'endKind' | 'count' | 'endDate'> }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const end = endOf(form);
  const parts = [
    t(`hosted.repeat.everyLine.${form.interval}`),
    form.day === LAST_DAY ? t('hosted.repeat.lastDay') : t('hosted.repeat.dayN', { day: form.day }),
    end?.kind === 'date' ? t('hosted.repeat.until', { date: formatDay(end.date, language) }) : end?.kind === 'count' ? tp('hosted.repeat.afterCount', end.count) : null,
  ];
  return (
    <p className="hp-repeat-summary" data-testid="repeat-summary">
      {parts.filter(Boolean).join(', ')}
    </p>
  );
}
