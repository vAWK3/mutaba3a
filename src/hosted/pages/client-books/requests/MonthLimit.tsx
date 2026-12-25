import { useLanguage } from '../../../../lib/i18n/core';
import { ErrorIcon } from '../../../../components/icons/generated';
import { formatDayMonth } from '../../../format/dates';

/** MUT-2591: the office's Makhzan requests this month are used up. Makhzan's plans and prices are never shown here. */
interface Props {
  nextMonthStartsOn: string | null;
}

/** In place of the form. */
export function MonthUsedUp({ nextMonthStartsOn }: Props) {
  const { t, language } = useLanguage();
  return (
    <div className="hp-req-month" role="status" data-testid="request-month-used-up">
      <p>
        <strong>{t('hosted.docRequests.month.usedUp')}</strong>
      </p>
      {nextMonthStartsOn && <p className="hp-muted">{t('hosted.docRequests.month.next', { date: formatDayMonth(nextMonthStartsOn, language) })}</p>}
    </div>
  );
}

/** Under a form somebody has filled in. `refused`: they pressed Send and nothing was sent. */
export function MonthBanner({ nextMonthStartsOn, refused }: Props & { refused: boolean }) {
  const { t, language } = useLanguage();
  const said = [refused && t('hosted.docRequests.month.notSent'), t('hosted.docRequests.month.usedUp'), nextMonthStartsOn && t('hosted.docRequests.month.next', { date: formatDayMonth(nextMonthStartsOn, language) })];
  return (
    <p className="hp-banner hp-banner-error drawer-footer-banner" role="alert" data-testid="request-month-refused">
      <ErrorIcon className="hp-banner-icon" />
      <span>{said.filter(Boolean).join('. ')}</span>
    </p>
  );
}

/** Makhzan's own page, in a new tab: this drawer keeps what was typed and reads the month again on the way back. */
export function BiggerPlan({ url }: { url: string }) {
  const { t } = useLanguage();
  return (
    <a className="btn btn-primary btn-md hp-req-main" href={url} target="_blank" rel="noopener noreferrer" data-testid="request-bigger-plan">
      {t('hosted.docRequests.month.bigger')}
    </a>
  );
}
