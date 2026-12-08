import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { api, ApiError, type VerifyReceiptEmailSenderResponse } from '../../api/client';
import { ErrorIcon } from '../../../components/icons/generated';
import { AuthLayout } from '../auth/AuthLayout';
import { senderTokenFromHash } from './senderLink';

type Stage = { kind: 'confirming' } | { kind: 'done'; answer: VerifyReceiptEmailSenderResponse } | { kind: 'notActive' } | { kind: 'failed' };

/**
 * `/verify-sender#t=<token>` (MUT-1075, epic MUT-1067): where the verification email's button lands. Public, signed in or
 * out, and one tap: the page confirms as it opens. The token is read from the fragment and kept in memory only; the URL
 * loses it at once. Confirmed, already confirmed, expired, in use by another account, no longer active and failed each
 * say one line (copy deck §9.3).
 */
export function VerifySenderPage() {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => senderTokenFromHash(location.hash));
  const [stage, setStage] = useState<Stage>(token ? { kind: 'confirming' } : { kind: 'notActive' });
  const started = useRef(false);

  function confirm(value: string) {
    api
      .verifyReceiptEmailSender(value)
      .then((answer) => setStage({ kind: 'done', answer }))
      .catch((err) => setStage(err instanceof ApiError && (err.status === 404 || err.status === 422) ? { kind: 'notActive' } : { kind: 'failed' }));
  }

  useEffect(() => {
    if (location.hash) void navigate({ to: '/verify-sender', hash: '', replace: true });
  }, [location.hash, navigate]);

  // Once per page load: a second run (StrictMode) would read "already confirmed" over the first answer.
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    confirm(token);
  }, [token]);

  const line = (() => {
    if (stage.kind === 'confirming') return t('hosted.emailIn.verify.confirming');
    if (stage.kind === 'notActive') return t('hosted.emailIn.verify.notActive');
    if (stage.kind === 'failed') return t('hosted.emailIn.verify.failed');
    const { state, email, profileName } = stage.answer;
    if (state === 'confirmed') return t('hosted.emailIn.verify.confirmed', { email: email ?? '', profile: profileName ?? '' });
    if (state === 'already') return t('hosted.emailIn.verify.already');
    if (state === 'in_use') return t('hosted.emailIn.verify.inUse');
    return t('hosted.emailIn.verify.expired');
  })();

  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card" aria-live="polite" data-verify-state={stage.kind === 'done' ? stage.answer.state : stage.kind}>
        <h1>{line}</h1>
        {stage.kind === 'failed' && (
          <>
            <div className="hp-banner hp-banner-error" role="alert">
              <ErrorIcon className="hp-banner-icon" />
              <span>{t('hosted.auth.unreachable')}</span>
            </div>
            <button type="button" className="btn btn-primary btn-md hp-block" onClick={() => {
                if (!token) return;
                setStage({ kind: 'confirming' });
                confirm(token);
              }}>
              {t('hosted.emailIn.verify.retry')}
            </button>
          </>
        )}
        {stage.kind !== 'confirming' && stage.kind !== 'failed' && (
          <Link to="/" className="btn btn-secondary btn-md hp-block">
            {t('hosted.emailIn.verify.open')}
          </Link>
        )}
      </section>
    </AuthLayout>
  );
}
