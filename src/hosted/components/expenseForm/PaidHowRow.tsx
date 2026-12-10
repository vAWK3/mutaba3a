import { useLanguage } from '../../../lib/i18n/core';
import { DateInput } from '../../../components/ui/DateInput';
import { addDays, termChips, termDaysOf } from '../../data/billRules';
import { PAID_ANSWERS, type PaidFormValue } from '../../data/paidHow';
import { formatDay } from '../../format/dates';
import { useOptionalProfile } from '../../session/me';

/**
 * MUT-1420 (pick A, refined): "How was it paid?" under the expense's amount and date. The four paid answers and, where
 * bills may be written, Not paid yet; a tap on the chosen one clears it (Later is no answer). Not paid yet shows the due
 * line: the profile's days as chips (On the bill date · N · 60) and the date, changeable, which the save turns into a
 * bill (make-bill or the bill form). Text choices, no icons (the set has none for them).
 */
export interface PaidHowRowProps {
  idPrefix: string;
  value: PaidFormValue;
  unpaid: boolean;
  unpaidOffered: boolean;
  onPaid: (next: PaidFormValue) => void;
  onUnpaid: (on: boolean) => void;
  disabled?: boolean;
  /** The expense's date, which a bill is dated and due from. */
  occurredOn: string;
  dueOn: string;
  onDue: (date: string) => void;
  hint?: string;
  /** The due line under Not paid yet; off where the bill form beside it has its own. */
  showDue?: boolean;
}

export function PaidHowRow({ idPrefix, value, unpaid, unpaidOffered, onPaid, onUnpaid, disabled = false, occurredOn, dueOn, onDue, hint, showDue = true }: PaidHowRowProps) {
  const { t, language } = useLanguage();
  const termDays = termDaysOf(useOptionalProfile() ?? {});
  return (
    <div className="form-group hp-paid-how" role="group" aria-labelledby={`${idPrefix}-paid-how`}>
      <span className="form-label" id={`${idPrefix}-paid-how`}>
        {t('hosted.paidHow.question')}
      </span>
      <div className="hp-bill-terms hp-paid-how-answers">
        {PAID_ANSWERS.map((answer) => (
          <button key={answer} type="button" className="hp-bill-term press" aria-pressed={!unpaid && value === answer} disabled={disabled} onClick={() => onPaid(!unpaid && value === answer ? '' : answer)}>
            {t(`hosted.payments.method.${answer}`)}
          </button>
        ))}
        {unpaidOffered && (
          <button type="button" className="hp-bill-term press" aria-pressed={unpaid} disabled={disabled} onClick={() => onUnpaid(!unpaid)}>
            {t('hosted.paidHow.unpaid')}
          </button>
        )}
      </div>
      {hint && !unpaid && <p className="form-hint hp-source-caption">{hint}</p>}
      {unpaid && showDue && (
        <div className="hp-paid-how-due">
          <label className="form-label" htmlFor={`${idPrefix}-due`}>
            {t('hosted.bills.fields.dueDate')}
          </label>
          <DateInput id={`${idPrefix}-due`} className="input" value={dueOn} min={occurredOn || undefined} disabled={disabled} onChange={(event) => onDue(event.target.value)} />
          <div className="hp-bill-terms" role="group" aria-label={t('hosted.bills.terms.label')}>
            {termChips(termDays).map((days) => {
              const target = occurredOn ? addDays(occurredOn, days) : '';
              return (
                <button key={days} type="button" className="hp-bill-term press" aria-pressed={Boolean(target) && target === dueOn} disabled={disabled || !occurredOn} onClick={() => onDue(target)}>
                  {days === 0 ? t('hosted.bills.terms.onIssue') : t('hosted.bills.terms.days', { count: days })}
                </button>
              );
            })}
          </div>
          {dueOn && <p className="form-hint">{t('hosted.bills.due.on', { date: formatDay(dueOn, language) })}</p>}
        </div>
      )}
    </div>
  );
}
