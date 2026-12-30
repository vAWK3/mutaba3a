import { useId, useState, type FormEvent } from 'react';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useLanguage, useT } from '../../../../lib/i18n/core';
import { ErrorIcon } from '../../../../components/icons/generated';
import { ApiError, type Me } from '../../../api/client';
import { CloseAccountDrawer } from '../../../components/CloseAccountDrawer';
import { HostedYourDataDrawer } from '../../../components/HostedYourDataDrawer';
import { MeProvider, meQuery } from '../../../session/me';
import { safeNext } from '../../../session/safeNext';
import { useSignOut } from '../../../session/useSignOut';
import { AuthLayout } from '../AuthLayout';
import { goToIdentityPage, identityPageAnswers } from './identityPage';
import type { DoorProblem } from './doorProblem';

/**
 * Basel's rule of 30 December 2026: nobody uses MTB3A without a Barmajiyat account. While the server says so
 * (`barmajiyatRequired` on `/v1/me`), this stands in place of the portal: Continue with Barmajiyat, Sign out, and what the
 * law gives a person whatever they choose, their records and closing the account. It never offers a new account.
 * `problem` is what came of the last try (IdentityReturnPage); `onRetry` sends the same proof again.
 */
export function BarmajiyatDoorPage({ problem: arrived = null, next, onRetry }: { problem?: DoorProblem | null; next?: string | undefined; onRetry?: (() => void) | undefined }) {
  const t = useT();
  const { language } = useLanguage();
  const router = useRouter();
  const navigate = useNavigate();
  const me = useQuery({ ...meQuery, retryOnMount: false }).data;
  const { signOut, signingOut } = useSignOut();
  // Billing connects an account the same way while nothing is compulsory: that person can simply go back.
  const optional = me !== undefined && !me.barmajiyatRequired;
  const [problem, setProblem] = useState<DoorProblem | null>(arrived);
  const [leaving, setLeaving] = useState(false);
  const [drawer, setDrawer] = useState<'data' | 'close' | null>(null);

  /** Leaves only once the Barmajiyat page answers: with it down, the person would land on the browser's own error. */
  async function start() {
    if (leaving) return;
    setLeaving(true);
    setProblem(null);
    const here = next ?? router.state.location.href;
    if (await identityPageAnswers()) goToIdentityPage({ mode: 'signin', locale: language, next: here === '/' ? undefined : here, door: true });
    else setProblem('barmajiyatDown');
    setLeaving(false);
  }

  const busy = leaving || signingOut;
  // The proof is still good after an unanswered call, so it is sent again; anything else starts at the Barmajiyat page.
  const again = arrived !== null && problem === arrived && onRetry ? onRetry : () => void start();
  const down = problem === 'barmajiyatDown' || problem === 'unreachable';
  const action = problem === 'taken' ? 'hosted.barmajiyat.door.another' : down ? 'hosted.barmajiyat.door.again' : 'hosted.barmajiyat.button';

  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card" data-state="barmajiyat-door">
        <h1>{t('hosted.barmajiyat.choice.title')}</h1>
        {problem && (
          <div className="hp-banner hp-banner-error" role="alert">
            <ErrorIcon className="hp-banner-icon" />
            <span>{t(problem === 'taken' || problem === 'barmajiyatDown' ? `hosted.barmajiyat.door.${problem}` : `hosted.barmajiyat.error.${problem}`)}</span>
          </div>
        )}
        {me?.user.operator ? (
          // An operator is linked by the operator script, never from here; their console stays open meanwhile.
          <button type="button" className="btn btn-primary btn-md hp-block" disabled={busy} onClick={() => void navigate({ to: '/operator' })}>
            {t('hosted.operator.title')}
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-md hp-block" disabled={busy} aria-busy={leaving} onClick={again}>
            {leaving && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
            <span>{t(action)}</span>
          </button>
        )}
        {optional ? (
          <button type="button" className="btn btn-secondary btn-md hp-block" disabled={busy} onClick={() => void navigate({ to: safeNext(next), replace: true } as never)}>
            {t('common.back')}
          </button>
        ) : (
          <button type="button" className="btn btn-secondary btn-md hp-block" disabled={busy} onClick={() => void signOut()}>
            {t('hosted.auth.signOut')}
          </button>
        )}
        {me && !optional && (
          <div className="hp-door-links">
            <button type="button" className="hp-link-button press" onClick={() => setDrawer('data')}>{t('hosted.yourData.download')}</button>
            <button type="button" className="hp-link-button press" onClick={() => setDrawer('close')}>{t('hosted.closeAccount.menu')}</button>
          </div>
        )}
      </section>
      {me && drawer && <DoorDrawer me={me} drawer={drawer} onDrawer={setDrawer} />}
    </AuthLayout>
  );
}

function DoorDrawer({ me, drawer, onDrawer }: { me: Me; drawer: 'data' | 'close'; onDrawer: (next: 'data' | null) => void }) {
  return (
    <MeProvider me={me}>
      {drawer === 'data' ? <HostedYourDataDrawer onClose={() => onDrawer(null)} /> : <CloseAccountDrawer atDoor onClose={() => onDrawer(null)} onDownload={() => onDrawer('data')} />}
    </MeProvider>
  );
}

/**
 * Before any password: whose Barmajiyat account came back. On a shared computer a colleague may still be signed in there, and
 * the person's own password would connect the colleague's. The server takes the password only with this address.
 */
export function ConfirmBarmajiyatAddress({ address, onYes, onAnother }: { address: string; onYes: () => void; onAnother: () => Promise<void> }) {
  const t = useT();
  const [leaving, setLeaving] = useState(false);
  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card" data-state="barmajiyat-address">
        <h1>{t('hosted.barmajiyat.door.yours')}</h1>
        <p className="hp-door-address"><bdi dir="ltr">{address}</bdi></p>
        <button type="button" className="btn btn-primary btn-md hp-block" disabled={leaving} onClick={onYes}>
          {t('hosted.barmajiyat.door.yes')}
        </button>
        <button type="button" className="btn btn-secondary btn-md hp-block" disabled={leaving} aria-busy={leaving} onClick={() => { setLeaving(true); void onAnother().finally(() => setLeaving(false)); }}>
          {t('hosted.barmajiyat.door.another')}
        </button>
      </section>
    </AuthLayout>
  );
}

/**
 * The Barmajiyat address isn't this account's: the account's own password proves the two belong together. An open session
 * alone never does, or one stolen session would become a lasting way in. `link` throws what this screen can say.
 */
export function DoorPassword({ link, next }: { link: (password: string) => Promise<void>; next?: string | undefined }) {
  const t = useT();
  const id = useId();
  const navigate = useNavigate();
  const me = useQuery({ ...meQuery, retryOnMount: false }).data;
  const optional = me !== undefined && !me.barmajiyatRequired;
  const { signOut, signingOut } = useSignOut({ to: '/recover' });
  const [password, setPassword] = useState('');
  const [error, setError] = useState<'wrongPassword' | 'rateLimited' | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await link(password);
    } catch (e) {
      setPending(false);
      setError(e instanceof ApiError && e.status === 429 ? 'rateLimited' : 'wrongPassword');
      setPassword('');
    }
  }

  return (
    <AuthLayout>
      <form className="hp-card hp-signin-card" noValidate onSubmit={submit}>
        <h1>{t('hosted.barmajiyat.link.title')}</h1>
        <div className="hp-field">
          <label htmlFor={id}>{t('hosted.barmajiyat.link.password')}</label>
          <input id={id} className={`input hp-ltr-input ${error === 'wrongPassword' ? 'input-error' : ''}`} type="password" autoComplete="current-password" dir="ltr" autoFocus readOnly={pending} aria-invalid={error === 'wrongPassword'} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && (
          <p className="hp-field-error" role="alert">
            {t(`hosted.barmajiyat.error.${error}`)}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-md hp-block" disabled={pending || signingOut || !password} aria-busy={pending}>
          {pending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
          <span>{t('hosted.barmajiyat.submit')}</span>
        </button>
        {/* The only way on for somebody with another address and no password they know, so it is a full button, always there:
            with recovery by mail off, /recover says whom to write to. */}
        <button type="button" className="btn btn-secondary btn-md hp-block" disabled={pending || signingOut} onClick={() => void signOut()}>
          {t('hosted.auth.forgot')}
        </button>
        {optional && (
          <button type="button" className="hp-link-button press" disabled={pending || signingOut} onClick={() => void navigate({ to: safeNext(next), replace: true } as never)}>
            {t('common.back')}
          </button>
        )}
      </form>
    </AuthLayout>
  );
}
