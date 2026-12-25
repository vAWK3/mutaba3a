import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmailIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { trackMailPrefChanged } from '../analytics/mailAnalytics';
import { trackSettingInfoOpened } from '../analytics/settingsAnalytics';
import { api, type MailCategory } from '../api/client';
import { InfoToggleHint } from './InfoToggleHint';
import { MonthlySummaryRows } from './MonthlySummarySwitchRow';
import { RowIcon } from './RowIcon';
import { Unfold } from './Unfold';
import { RowGroup, RowSwitch } from './YouRows';

export const MAIL_PREFS_KEY = ['mail-prefs'] as const;
/** The categories this group shows; the check-in's belongs to its own group (MUT-1004). */
const ROWS: Array<{ category: Exclude<MailCategory, 'dailyCheckin' | 'pilotEnd' | 'productNews' | 'weeklyGuide' | 'teamNotices'>; label: string }> = [
  { category: 'accountantNotices', label: 'hosted.mailPrefs.kind.accountantNotices' },
  { category: 'periodNotices', label: 'hosted.mailPrefs.kind.periodNotices' },
];

/**
 * MUT-615: You › Notifications' Email group. One switch per mail category (accountant notices, period notices), the
 * monthly summary's own switch (moved from You › Account) and, last, Product news (MUT-1233, the monthly email). Each shows the server's answer; a category turned off, here or
 * by a mail's unsubscribe, reads "Unsubscribed" and turns back on from the same row. Hidden until the server answers, and on a
 * server without the route; a failed save says so in place and the switch keeps what the server has.
 *
 * MUT-2054 (wireframe A): where the server answers `weeklyGuide`, the last row is Marketing email (the same consent
 * Product news shows) with Weekly guide nested under it; the child is folded away while marketing email is off and keeps
 * its own value. With `weeklyGuide` null (the mail is off on this server, or never goes to this person) the row stays Product news.
 */
export function MailPrefsGroup() {
  const t = useT();
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: MAIL_PREFS_KEY, queryFn: ({ signal }) => api.mailPrefs(signal), retry: false });
  const change = useMutation({
    mutationFn: (v: { category: MailCategory; on: boolean }) => api.setMailPref(v.category, v.on),
    onMutate: () => queryClient.cancelQueries({ queryKey: MAIL_PREFS_KEY }),
    onSuccess: (answer) => {
      queryClient.setQueryData(MAIL_PREFS_KEY, (old: typeof state.data) => (old ? { ...old, [answer.category]: { on: answer.on } } : old));
      if (answer.category === 'weeklyGuide') trackMailPrefChanged(answer.on);
    },
  });
  if (!state.data) return null;
  const prefs = state.data;
  const productNewsPending = change.isPending && change.variables?.category === 'productNews';
  const productNewsOn = productNewsPending ? change.variables.on : prefs.productNews.on;
  const weekly = prefs.weeklyGuide ?? null;
  const weeklyPending = change.isPending && change.variables?.category === 'weeklyGuide';
  const weeklyOn = weeklyPending ? change.variables.on : weekly?.on === true;
  const toggleProductNews = () => change.mutate({ category: 'productNews', on: !prefs.productNews.on });
  return (
    <RowGroup label={t('hosted.reminders.settings.emailGroup')}>
      {ROWS.map(({ category, label }) => {
        const pending = change.isPending && change.variables?.category === category;
        const on = pending ? change.variables.on : prefs[category].on;
        return <RowSwitch key={category} lead={<RowIcon icon={EmailIcon} />} label={t(label)} sub={on ? undefined : t('hosted.mailPrefs.unsubscribed')} on={on} busy={pending} onToggle={() => change.mutate({ category, on: !prefs[category].on })} />;
      })}
      <MonthlySummaryRows />
      {weekly ? (
        <>
          <InfoToggleHint line={t('hosted.mailPrefs.info.marketingEmail')} label={t('hosted.settings.info.a11y')} onOpen={() => trackSettingInfoOpened('marketing_email')}>
            <RowSwitch lead={<RowIcon icon={EmailIcon} />} label={t('hosted.mailPrefs.kind.marketingEmail')} sub={productNewsOn ? undefined : t('hosted.mailPrefs.unsubscribed')} on={productNewsOn} busy={productNewsPending} onToggle={toggleProductNews} />
          </InfoToggleHint>
          <Unfold open={productNewsOn}>
            <div className="hp-you-child">
              <InfoToggleHint line={t('hosted.mailPrefs.info.weeklyGuide')} label={t('hosted.settings.info.a11y')} onOpen={() => trackSettingInfoOpened('weekly_guide')}>
                <RowSwitch
                  label={t('hosted.mailPrefs.kind.weeklyGuide')}
                  sub={weeklyOn ? t('hosted.mailPrefs.weeklyGuideSub') : t('hosted.mailPrefs.unsubscribed')}
                  on={weeklyOn}
                  busy={weeklyPending}
                  onToggle={() => change.mutate({ category: 'weeklyGuide', on: !weekly.on })}
                />
              </InfoToggleHint>
            </div>
          </Unfold>
        </>
      ) : (
        <RowSwitch
          lead={<RowIcon icon={EmailIcon} />}
          label={t('hosted.mailPrefs.kind.productNews')}
          sub={productNewsOn ? t('hosted.mailPrefs.productNewsSub') : t('hosted.mailPrefs.unsubscribed')}
          on={productNewsOn}
          busy={productNewsPending}
          onToggle={toggleProductNews}
        />
      )}
      {change.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.reminders.settings.saveFailed')}
        </p>
      )}
    </RowGroup>
  );
}
