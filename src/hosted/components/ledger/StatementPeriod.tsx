import { useId, useRef, type KeyboardEvent } from 'react';
import { getLocale, useLanguage } from '../../../lib/i18n/core';
import { gridYears, monthKey, monthOffered, periodProblem, editDay, selectAll, selectYear, tapMonth, type StatementSelection } from '../../data/statementPeriod';
import { DateInput } from '../../../components/ui/DateInput';

/**
 * MUT-803 (ADR-355 point 9; Basel's pick C + B, 2026-12-02): the Statement drawer's period. Chips (All movements, This
 * year, Range) over a month grid for one year with a year stepper, Levantine names in Arabic; one tap is that month, with
 * Range on a second tap extends it (either order, either year). Under the grid the From and To days (B): picking months
 * fills them, editing sets exact days in any year. Months after this one are not offered. The rules live in
 * `data/statementPeriod.ts`; this is the control.
 */

export interface StatementPeriodProps {
  value: StatementSelection;
  onChange: (next: StatementSelection) => void;
  today: string;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export function StatementPeriod({ value, onChange, today }: StatementPeriodProps) {
  const { t, language } = useLanguage();
  const ids = useId();
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const rtl = language === 'ar';
  const { min, max } = gridYears(today);
  const ranging = value.mode === 'range';
  const problem = periodProblem(value);
  const monthName = (month: number) => new Intl.DateTimeFormat(getLocale(language), { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, month - 1, 1)));
  const inRange = (month: number) => value.mode !== 'all' && problem === null && monthKey(value.viewYear, month) >= value.from.slice(0, 7) && monthKey(value.viewYear, month) <= value.to.slice(0, 7);

  const step = (by: number) => onChange({ ...value, viewYear: Math.min(max, Math.max(min, value.viewYear + by)) });

  // Arrow keys move through the grid (3 columns; left/right follow the reading direction), Enter and Space press the month.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 3, ArrowUp: -3 };
    const by = keys[event.key];
    if (by === undefined) return;
    const at = cells.current.findIndex((cell) => cell === document.activeElement);
    if (at < 0) return;
    for (let next = at + by; next >= 0 && next < 12; next += by) {
      const cell = cells.current[next];
      if (cell && !cell.disabled) {
        event.preventDefault();
        cell.focus();
        return;
      }
    }
  };

  const day = (which: 'from' | 'to') => (
    <div className="hp-field">
      <label htmlFor={`${ids}-${which}`}>{t(`hosted.ledger.statement.pick.${which}`)}</label>
      <DateInput
        id={`${ids}-${which}`}
        className="input"
        max={today}
        value={value[which]}
        aria-invalid={problem === 'reversed' || undefined}
        aria-describedby={problem === 'reversed' ? `${ids}-problem` : undefined}
        onChange={(e) => onChange(editDay(value, which, e.target.value, today))}
        data-testid={`statement-${which}`}
      />
    </div>
  );

  return (
    <fieldset className="hp-statement-period" data-testid="statement-period">
      <legend>{t('hosted.ledger.statement.period')}</legend>
      <div className="hp-statement-period-chips">
        <button type="button" className="hp-statement-period-chip" aria-pressed={value.mode === 'all'} onClick={() => onChange(selectAll(today))}>
          {t('hosted.ledger.periods.all')}
        </button>
        <button type="button" className="hp-statement-period-chip" aria-pressed={value.mode === 'year'} onClick={() => onChange(selectYear(today))}>
          {t('hosted.ledger.periods.year')}
        </button>
        <button
          type="button"
          className="hp-statement-period-chip"
          aria-pressed={ranging}
          onClick={() => onChange(ranging ? { ...value, mode: 'custom', anchor: null } : { ...value, mode: 'range', anchor: null })}
        >
          {t('hosted.ledger.statement.pick.range')}
        </button>
      </div>
      <div className="hp-statement-period-year">
        <button type="button" className="hp-statement-period-step" aria-label={t('hosted.ledger.statement.pick.prevYear')} disabled={value.viewYear <= min} onClick={() => step(-1)}>
          <span aria-hidden="true" className="hp-statement-period-chevron">‹</span>
        </button>
        <bdi className="hp-statement-period-yearname" aria-live="polite">{value.viewYear}</bdi>
        <button type="button" className="hp-statement-period-step" aria-label={t('hosted.ledger.statement.pick.nextYear')} disabled={value.viewYear >= max} onClick={() => step(1)}>
          <span aria-hidden="true" className="hp-statement-period-chevron">›</span>
        </button>
      </div>
      <div role="group" aria-label={t('hosted.ledger.statement.pick.months', { year: String(value.viewYear) })} className="hp-statement-period-grid" onKeyDown={onKeyDown} data-testid="statement-months">
        {MONTHS.map((month) => {
          const key = monthKey(value.viewYear, month);
          const offered = monthOffered(key, today);
          return (
            <button
              key={month}
              ref={(node) => {
                cells.current[month - 1] = node;
              }}
              type="button"
              className="hp-statement-period-month"
              aria-pressed={inRange(month)}
              data-anchor={value.anchor === key || undefined}
              disabled={!offered}
              onClick={() => onChange(tapMonth(value, key, today, ranging))}
            >
              {monthName(month)}
            </button>
          );
        })}
      </div>
      <div className="hp-statement-period-days">
        {day('from')}
        {day('to')}
      </div>
      {problem === 'reversed' && (
        <p id={`${ids}-problem`} className="hp-statement-period-problem" role="alert">
          {t('hosted.ledger.statement.pick.reversed')}
        </p>
      )}
    </fieldset>
  );
}
