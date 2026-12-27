import { useState } from 'react';
import { getLocale, useLanguage } from '../../../lib/i18n/core';
import type { PayrollDoor } from '../../api/client';
import { formatDayMonth } from '../../format/dates';
import { HoursFigure, Was } from './HoursFigure';
import { FIGURE_KEYS, afterHoursOf, clockRange, formatFigure, formatMinutes, monthWeeks, sickDaysOfMonth, type HoursFigures, type HoursItem } from './hoursRules';
import { PayslipUploadButton } from './PayslipUpload';
import { useFigureLabel } from './useFigureLabel';

/**
 * MUT-2576 (ADR-780, Basel's pick A): one employee's month of hours in the drawer: every figure with the balances, the
 * sick dates, and the month by day. A day's start and end times show on hover, on keyboard focus and on tap.
 */
export function EmployeeHours({
  door,
  employee,
  month,
  item,
  hasPayslip,
}: {
  door: PayrollDoor;
  employee: { id: string; firstName: string; lastName: string; jurisdiction: string };
  month: string;
  item: HoursItem;
  hasPayslip: boolean;
}) {
  const { t } = useLanguage();
  const outdated = item.payslipOutdated;
  return (
    <div className="hp-hours">
      {outdated && <p className="hp-emp-chip hp-emp-chip--unpaid hp-hours-changed">{t('hosted.employees.hours.changed')}</p>}
      <Facts item={item} jurisdiction={employee.jurisdiction} />
      <SickDates month={month} periods={item.figures.sickPeriods} />
      <ByDay month={month} figures={item.figures} />
      {(outdated || !hasPayslip) && (
        <div className="hp-emp-actions">
          <PayslipUploadButton door={door} employee={employee} month={month} replace={outdated} afterHours={afterHoursOf(item)} primary />
        </div>
      )}
    </div>
  );
}

function Facts({ item, jurisdiction }: { item: HoursItem; jurisdiction: string }) {
  const label = useFigureLabel();
  return (
    <dl className="hp-hours-facts">
      {FIGURE_KEYS.map((key) => (
        <div key={key} data-figure={key}>
          <dt>{label(key, jurisdiction)}</dt>
          <dd>
            <HoursFigure item={item} figure={key} />
            {key === 'vacation' && <Balance value={item.figures.vacationLeft} earlier={item.changed?.vacationLeft} />}
            {key === 'sick' && <Balance value={item.figures.sickLeft} earlier={item.changed?.sickLeft} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Balance({ value, earlier }: { value: number | null; earlier: number | null | undefined }) {
  const { t } = useLanguage();
  return (
    <>
      <small className="hp-hours-left">{value === null ? t('hosted.employees.hours.balanceNotKnown') : t('hosted.employees.hours.left', { n: `\u2066${value}\u2069` })}</small>
      {earlier !== undefined && earlier !== value && <Was figure="days" value={earlier} />}
    </>
  );
}

function SickDates({ month, periods }: { month: string; periods: HoursFigures['sickPeriods'] }) {
  const { t, language } = useLanguage();
  if (periods.length === 0) return null;
  // A day of another year says its year too
  const day = (value: string) => (value.slice(0, 4) === month.slice(0, 4) ? formatDayMonth(value, language) : `${formatDayMonth(value, language)} ${value.slice(0, 4)}`);
  return (
    <section>
      <h3 className="hp-hours-title">{t('hosted.employees.hours.sickDates')}</h3>
      <ul className="hp-hours-sick">
        {periods.map((period) => (
          <li key={`${period.from}${period.to ?? ''}`}>
            {day(period.from)} – {period.to === null ? t('hosted.employees.hours.continues') : day(period.to)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Columns from this one on open their times towards the row's start, so they stay inside the drawer. */
const END_ALIGNED_FROM = 3;

function ByDay({ month, figures }: { month: string; figures: HoursFigures }) {
  const { t, language } = useLanguage();
  const [tapped, setTapped] = useState<string | null>(null);
  const days = new Map(figures.perDay.map((d) => [d.date, d]));
  const sick = sickDaysOfMonth(month, figures.sickPeriods);
  if (days.size === 0 && sick.size === 0) return null;
  // 2023-01-01 was a Sunday: the calendar's week starts there.
  const weekday = (index: number, width: 'narrow' | 'long') => new Intl.DateTimeFormat(getLocale(language), { weekday: width, timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + index)));

  return (
    <section>
      <h3 className="hp-hours-title">{t('hosted.employees.hours.byDay')}</h3>
      <table className="hp-hours-days" aria-label={t('hosted.employees.hours.byDay')}>
        <thead>
          <tr>
            {Array.from({ length: 7 }, (_, i) => (
              <th key={i} scope="col" abbr={weekday(i, 'long')}>
                <span aria-hidden="true">{weekday(i, 'narrow')}</span>
                <span className="sr-only">{weekday(i, 'long')}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(month).map((week, row) => (
            <tr key={row}>
              {week.map((date, column) => {
                if (!date) return <td key={column} className="hp-hours-void" />;
                const worked = days.get(date);
                const ill = sick.has(date);
                return (
                  <td key={column} data-date={date} data-sick={ill || undefined}>
                    <span className="hp-hours-date">{date.slice(8).replace(/^0/, '')}</span>
                    {worked &&
                      (worked.sessions ? (
                        <DayTimes
                          date={formatDayMonth(date, language)}
                          minutes={worked.minutes}
                          sessions={worked.sessions}
                          tapped={tapped === date}
                          onTap={(open) => setTapped(open ? date : null)}
                          end={column >= END_ALIGNED_FROM}
                          above={row > 1}
                        />
                      ) : (
                        <span className="hp-hours-num" dir="ltr">
                          {formatMinutes(worked.minutes)}
                        </span>
                      ))}
                    {ill && <span className="hp-hours-ill">{t('hosted.employees.hours.sickDay')}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A day's hours as a button: its shifts, one per line, on hover, keyboard focus or tap. Escape puts them away first. */
function DayTimes({
  date,
  minutes,
  sessions,
  tapped,
  onTap,
  end,
  above,
}: {
  date: string;
  minutes: number;
  sessions: NonNullable<HoursFigures['perDay'][number]['sessions']>;
  tapped: boolean;
  onTap: (open: boolean) => void;
  end: boolean;
  above: boolean;
}) {
  const { t } = useLanguage();
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const shown = hover || focused || tapped;
  const closed = t('hosted.employees.hours.autoClosed');
  const spoken = sessions.map((s) => (s.autoClosed ? `${clockRange(s)} ${closed}` : clockRange(s)));
  const dismiss = () => {
    setHover(false);
    setFocused(false);
    onTap(false);
  };

  return (
    <span className="hp-hours-day" onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)} onPointerLeave={() => setHover(false)}>
      <button
        type="button"
        className="hp-hours-day-button press"
        aria-label={[date, formatFigure('hours', minutes), ...spoken].join(', ')}
        aria-expanded={shown}
        onClick={() => (tapped ? dismiss() : onTap(true))}
        onFocus={(e) => setFocused(e.currentTarget.matches(':focus-visible'))}
        onBlur={dismiss}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !shown) return;
          // The drawer's own Escape waits for the next press
          e.stopPropagation();
          dismiss();
        }}
      >
        <span className="hp-hours-num" dir="ltr">
          {formatMinutes(minutes)}
        </span>
      </button>
      {shown && (
        <span role="tooltip" className="hp-hours-tip" data-end={end || undefined} data-above={above || undefined}>
          <span className="hp-hours-tip-body">
            {sessions.map((session) => (
              <span key={session.start} className="hp-hours-shift">
                <span className="hp-hours-num" dir="ltr">
                  {clockRange(session)}
                </span>
                {session.autoClosed && <span className="hp-hours-auto">{closed}</span>}
              </span>
            ))}
          </span>
        </span>
      )}
    </span>
  );
}
