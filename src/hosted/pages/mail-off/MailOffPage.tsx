import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { api, ApiError, type MailCategory } from '../../api/client';
import { countMailLinkPref } from '../../analytics/mailAnalytics';
import { ErrorIcon } from '../../../components/icons/generated';
import { AccountantMessageMailOff } from './AccountantMessageMailOff';
import { AuthLayout } from '../auth/AuthLayout';
import { tokenFromHash } from '../auth/setupLink';

type Stage = 'ask' | 'off' | 'on' | 'allOff' | 'broken';
type Mail = 'monthlySummary' | 'offerMail' | 'accountantNotices' | 'periodNotices' | 'dailyCheckin' | 'pilotEnd' | 'productNews' | 'weeklyGuide';
/** MUT-615: the `?mail=` of a reminder mail's link, by category. */
const CATEGORY_OF_QUERY: Record<string, MailCategory> = { 'accountant-notices': 'accountantNotices', 'period-notices': 'periodNotices', 'daily-checkin': 'dailyCheckin', 'pilot-end': 'pilotEnd', 'product-news': 'productNews', 'weekly-guide': 'weeklyGuide' };
const CATEGORIES: ReadonlySet<string> = new Set(Object.values(CATEGORY_OF_QUERY));

/**
 * `/mail-off#<token>` (MUT-535, D8): where the monthly summary's "Turn it off" link lands. Public, signed in or not:
 * the token names the person. It asks for a press first, so a link scanner opening the mail changes nothing; then it
 * offers to turn the mail back on. The token is read from the fragment and kept in memory only; the URL loses it at
 * once (`replace`, as /setup does). A link that no longer works (the server's 404) points at You › Account.
 * MUT-2054: `?mail=weekly-guide` also offers "Stop all marketing mail"; a person already off marketing email lands there.
 * ADR-279: `?mail=offers` is the come-back offer's unsubscribe: the same page, its own words and its own switch.
 */
function MailOffGeneric() {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => tokenFromHash(location.hash));
  const [mail] = useState<Mail>(() => {
    const asked = (location.search as Record<string, unknown> | undefined)?.mail;
    if (asked === 'offers') return 'offerMail';
    return typeof asked === 'string' && asked in CATEGORY_OF_QUERY ? CATEGORY_OF_QUERY[asked]! : 'monthlySummary';
  });
  const category = CATEGORIES.has(mail) ? (mail as MailCategory) : null;
  const copy = (key: string) => (category ? t(`hosted.mailCategory.${key}`, { kind: t(`hosted.mailPrefs.kind.${category}`) }) : t(`hosted.${mail}.${key}`));
  const [stage, setStage] = useState<Stage>(token ? 'ask' : 'broken');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (location.hash) void navigate({ to: '/mail-off', hash: '', replace: true });
  }, [location.hash, navigate]);

  async function press(request: (token: string) => Promise<Stage>) {
    if (!token || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      setStage(await request(token));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setStage('broken');
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const choose = (on: boolean) =>
    press(async (link) => {
      if (!category) return (mail === 'offerMail' ? await api.offerMailPreference(link, on) : await api.mailPreference(link, on)).on ? 'on' : 'off';
      const answer = await api.categoryMailPreference(link, category, on);
      if (category !== 'weeklyGuide') return answer.on ? 'on' : 'off';
      countMailLinkPref(answer.on);
      if (answer.on) return 'on';
      return answer.marketingEmail?.on === false ? 'allOff' : 'off';
    });

  const stopAll = () => press(async (link) => ((await api.marketingOff(link)).on ? 'off' : 'allOff'));
  // Undo restores what was there: marketing email on again, the weekly guide still off.
  const undoStopAll = () => press(async (link) => ((await api.categoryMailPreference(link, 'productNews', true)).on ? 'off' : 'allOff'));

  const button = (onClick: () => void, label: string, kind: 'primary' | 'secondary' | 'ghost') => (
    <button type="button" className={`btn btn-${kind} btn-md hp-block`} disabled={busy} aria-busy={busy} onClick={onClick}>
      {busy && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );

  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card" aria-live="polite">
        {stage === 'ask' && (
          <>
            <h1>{copy('offAsk')}</h1>
            {mail === 'monthlySummary' && <p className="hp-setup-lead">{copy('rowSub')}</p>}
            {button(() => void choose(false), copy('offButton'), 'primary')}
          </>
        )}
        {stage === 'off' && (
          <>
            <h1>{copy('offDone')}</h1>
            {button(() => void choose(true), copy('onButton'), 'secondary')}
            {category === 'weeklyGuide' && button(() => void stopAll(), t('hosted.mailPrefs.stopAll'), 'ghost')}
          </>
        )}
        {stage === 'on' && (
          <>
            <h1>{copy('onDone')}</h1>
            {button(() => void choose(false), copy('offButton'), 'secondary')}
          </>
        )}
        {stage === 'allOff' && (
          <>
            <h1>{t('hosted.mailPrefs.allOff')}</h1>
            {button(() => void undoStopAll(), copy('onButton'), 'secondary')}
          </>
        )}
        {stage === 'broken' && <p className="hp-setup-lead">{copy('linkBroken')}</p>}
        {failed && (
          <div className="hp-banner hp-banner-error" role="alert">
            <ErrorIcon className="hp-banner-icon" />
            <span>{t('hosted.auth.unreachable')}</span>
          </div>
        )}
      </section>
    </AuthLayout>
  );
}

/** MUT-984: `?mail=accountant-messages` is one accountant's message mail, with its own words and its own switch. */
export function MailOffPage() {
  const location = useLocation();
  const asked = (location.search as Record<string, unknown> | undefined)?.mail;
  return asked === 'accountant-messages' ? <AccountantMessageMailOff /> : <MailOffGeneric />;
}
