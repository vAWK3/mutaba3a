import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { api, ApiError } from '../../api/client';
import { trackAccountantMessage } from '../../analytics/accountantMessageAnalytics';
import { ErrorIcon } from '../../../components/icons/generated';
import { AuthLayout } from '../auth/AuthLayout';
import { tokenFromHash } from '../auth/setupLink';

type Stage = 'loading' | 'ask' | 'off' | 'on' | 'broken';

/**
 * MUT-984 (ADR-394): `/mail-off?mail=accountant-messages#<token>`, the email's "Stop these emails". The token names one
 * person and one accountant. The page reads the accountant's name first and asks before acting (a link scanner opening
 * the mail changes nothing), then offers to turn the mail back on. The token stays in memory; the URL loses it at once.
 */
export function AccountantMessageMailOff() {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => tokenFromHash(location.hash));
  const [stage, setStage] = useState<Stage>(token ? 'loading' : 'broken');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (location.hash) void navigate({ to: '/mail-off', search: { mail: 'accountant-messages' }, hash: '', replace: true });
  }, [location.hash, navigate]);

  useEffect(() => {
    if (!token) return;
    let live = true;
    api
      .messageMuteByLink(token)
      .then((answer) => {
        if (!live) return;
        setName(answer.accountantName);
        setStage(answer.muted ? 'off' : 'ask');
      })
      .catch((error) => {
        if (!live) return;
        if (error instanceof ApiError && error.status === 404) setStage('broken');
        else {
          setFailed(true);
          setStage('broken');
        }
      });
    return () => {
      live = false;
    };
  }, [token]);

  async function choose(muted: boolean) {
    if (!token || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const answer = await api.messageMuteByLink(token, muted);
      setName(answer.accountantName);
      setStage(answer.muted ? 'off' : 'on');
      if (answer.muted) trackAccountantMessage('client_acct_msg_muted', { source: 'email' });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setStage('broken');
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const button = (muted: boolean, label: string, primary: boolean) => (
    <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-secondary'} btn-md hp-block`} disabled={busy} aria-busy={busy} onClick={() => void choose(muted)}>
      {busy && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );

  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card" aria-live="polite">
        {stage === 'ask' && (
          <>
            <h1>{t('hosted.msg.mailOff.ask', { name })}</h1>
            {button(true, t('hosted.msg.mailOff.stop'), true)}
          </>
        )}
        {stage === 'off' && (
          <>
            <h1>{t('hosted.msg.mailOff.done', { name })}</h1>
            {button(false, t('hosted.msg.mailOff.on'), false)}
          </>
        )}
        {stage === 'on' && (
          <>
            <h1>{t('hosted.msg.mailOff.onDone', { name })}</h1>
            {button(true, t('hosted.msg.mailOff.stop'), false)}
          </>
        )}
        {stage === 'broken' && !failed && <p className="hp-setup-lead">{t('hosted.msg.mailOff.broken')}</p>}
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
