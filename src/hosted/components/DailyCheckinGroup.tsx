import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { CalendarIcon, EmailIcon, ScheduleIcon } from '../../components/icons/generated';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { api } from '../api/client';
import { DAILY_CHECKIN_KEY, useDailyCheckin, useUpdateDailyCheckin } from '../data/dailyCheckinQueries';
import { MAIL_PREFS_KEY } from './MailPrefsGroup';
import { RowIcon } from './RowIcon';
import { RowGroup, RowSwitch } from './YouRows';

const TIMES = ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30'] as const;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/**
 * MUT-1004 (MUT-601, MUT-1002): You › Notifications' Daily check-in group: the email switch, the time, the days, and the phones
 * the push reaches, read-only ("On for 1 phone"). The portal offers the email channel; push is the phone's. The switch shows
 * "on" only when the check-in's email is on and the person hasn't turned its mail category off (the mail's own unsubscribe), and
 * turning it on puts both right. Hidden until the server answers, and while the operator has the
 * check-in off; a failed save says so in place and keeps the server's values.
 */
export function DailyCheckinGroup() {
  const { t } = useLanguage();
  const tp = useTp();
  const queryClient = useQueryClient();
  const timeId = useId();
  const state = useDailyCheckin();
  const mailPrefs = useQuery({ queryKey: MAIL_PREFS_KEY, queryFn: ({ signal }) => api.mailPrefs(signal), retry: false });
  const update = useUpdateDailyCheckin('portal_settings');
  if (!state.data || state.data.enabled === false) return null;
  const data = state.data;
  const categoryOn = mailPrefs.data?.dailyCheckin.on ?? true;
  const emailOn = data.email && categoryOn;
  const phones = data.phones ?? 0;

  const toggleEmail = async () => {
    try {
      if (!emailOn) {
        if (!categoryOn) await api.setMailPref('dailyCheckin', true);
        await update.mutateAsync({ email: true });
        await queryClient.invalidateQueries({ queryKey: MAIL_PREFS_KEY });
      } else {
        await update.mutateAsync({ email: false });
      }
    } catch {
      void queryClient.invalidateQueries({ queryKey: DAILY_CHECKIN_KEY });
    }
  };
  const toggleDay = (day: (typeof DAYS)[number]) => {
    const next = data.days.includes(day) ? data.days.filter((d) => d !== day) : [...data.days, day];
    update.mutate({ days: DAYS.filter((d) => next.includes(d)) });
  };

  return (
    <RowGroup label={t('hosted.reminders.settings.checkinGroup')}>
      <RowSwitch lead={<RowIcon icon={EmailIcon} />} label={t('hosted.checkin.emailSwitch')} on={emailOn} busy={update.isPending} onToggle={() => void toggleEmail()} />
      <div className="hp-you-row hp-you-row--static hp-you-row--control">
        <RowIcon icon={ScheduleIcon} />
        <label className="hp-you-row-text" htmlFor={timeId}>
          <span className="hp-you-row-label">{t('hosted.checkin.time')}</span>
        </label>
        <select id={timeId} className="input" value={data.time} disabled={update.isPending} onChange={(event) => update.mutate({ time: event.target.value as (typeof TIMES)[number] })}>
          {TIMES.map((time) => (
            <option key={time} value={time}>
              {time}
            </option>
          ))}
        </select>
      </div>
      <div className="hp-you-row hp-you-row--static hp-you-row--control" role="group" aria-label={t('hosted.checkin.days')}>
        <RowIcon icon={CalendarIcon} />
        <span className="hp-you-row-text">
          <span className="hp-you-row-label">{t('hosted.checkin.days')}</span>
        </span>
        <span className="hp-checkin-days">
          {DAYS.map((day) => (
            <button key={day} type="button" className="hp-link-button press" aria-pressed={data.days.includes(day)} disabled={update.isPending} onClick={() => toggleDay(day)}>
              {t(`hosted.checkin.weekday.${day}`)}
            </button>
          ))}
        </span>
      </div>
      <p className="hp-you-row hp-you-row--note">{phones === 0 ? t('hosted.reminders.settings.noPhone') : tp('hosted.reminders.settings.phones', phones)}</p>
      {update.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.reminders.settings.saveFailed')}
        </p>
      )}
    </RowGroup>
  );
}
