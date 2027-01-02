import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage, useT } from '../../../../lib/i18n/core';
import { api, ApiError, type IdentityState, type Me, type TwoFactorChallenge } from '../../../api/client';
import { ErrorIcon } from '../../../../components/icons/generated';
import { DEFAULT_HOSTED_CURRENCY } from '../../../format/currencies';
import { browserTimezone } from '../../../format/timezones';
import { useAdoptAccountLocale } from '../../../i18n/HostedLanguageProvider';
import { passkeySupport } from '../../../passkeys/webauthn';
import { barmajiyatConfirmed, barmajiyatConfirmFailed, confirmProblemOf, dropBarmajiyatConfirm } from '../../../session/barmajiyatConfirm';
import { firstRunPath } from '../../../session/firstRun';
import { ME_KEY } from '../../../session/me';
import { safeNext } from '../../../session/safeNext';
import { selfServiceQuery, useSelfServiceDoors } from '../../../session/selfServiceDoors';
import { TwoFactorStep } from '../../../twoFactor/TwoFactorStep';
import { twoFactorChallengeOf, type TwoFactorAnswer } from '../../../twoFactor/twoFactor';
import { AuthLayout } from '../AuthLayout';
import { CheckingSession } from '../BootScreens';
import { CODE_LENGTH, codeDigits } from '../signInCode';
import { EMAIL_SHAPE, selfServiceFailure } from '../selfService';
import { UnderReviewNotice } from '../UnderReviewNotice';
import { forgetPartnerCode, keptPartnerCode } from './keptForTab';
import { holdNewAccountProof } from './newAccountProof';
import { BarmajiyatDoorPage, ConfirmBarmajiyatAddress, DoorPassword } from './BarmajiyatDoorPage';
import { barmajiyatAddressOf, doorAnswerOf, type DoorProblem } from './doorProblem';
import { barmajiyatInviteId, forgetInviteForTab, inviteIsBarmajiyats, rememberInviteForTab, WAITING_INVITE_PATH } from '../../accountant-invite/inviteState';
import { goToIdentityPage, identityPageAnswers, identityReturnOf, maskEmail, passkeyOffer, type IdentityReturn } from './identityPage';

/** MUT-2599: the invitation pages that make an account; `/setup` (MUT-2600) claims one that was made for the person. */
const ACCOUNTANT_INVITE_PATH = '/accountant-invite';
const INVITE_PATHS = ['/firm-invite', '/owner-invite', ACCOUNTANT_INVITE_PATH];
const SETUP_PATH = '/setup';

const FAILURE_TEXT = {
  cancelled: 'hosted.barmajiyat.error.cancelled',
  failed: 'hosted.barmajiyat.error.failed',
  state_invalid: 'hosted.barmajiyat.error.state_invalid',
  unreachable: 'hosted.barmajiyat.error.unreachable',
  rateLimited: 'hosted.barmajiyat.error.rateLimited',
  alreadyLinked: 'hosted.barmajiyat.error.alreadyLinked',
  unverified: 'hosted.barmajiyat.error.unverified',
  disposable: 'hosted.selfService.refused.disposable',
  'no-mail': 'hosted.selfService.refused.noMail',
  other: 'hosted.selfService.refused.other',
} as const;
type Failure = keyof typeof FAILURE_TEXT;
interface Facts {
  email: string | null;
  verified: boolean;
  exists: boolean;
}
type Step =
  | { kind: 'exchanging' }
  | { kind: 'failed'; failure: Failure }
  /** MUT-1753: the account waits for the operator's review; said only after the proof. */
  | { kind: 'underReview' }
  /** "Link or start": a verified address with no MTB3A account. */
  | { kind: 'choose'; token: string; facts: Facts }
  /** 3a and 3b: the same verified address on both sides, proved by a mailed code. */
  | { kind: 'code'; token: string; facts: Facts; sent: boolean }
  /** 3c: the MTB3A email and password. */
  | { kind: 'password'; token: string; facts: Facts; email: string; confirmed?: true }
  | { kind: 'twoFactor'; challenge: TwoFactorChallenge; token: string; next?: string | undefined }
  /** From the Barmajiyat door (a session is open): the account's password is asked, or the try came to nothing. */
  | { kind: 'doorPassword'; token: string; address: string; confirmed?: true }
  | { kind: 'door'; problem: DoorProblem; token?: string | undefined }
  | { kind: 'offer'; next?: string | undefined };

const failureOf = (error: unknown): Failure => {
  if (reasonOf(error) === 'EMAIL_NOT_VERIFIED') return 'unverified';
  const refused = selfServiceFailure(error);
  if (refused.kind === 'notAccepted') return refused.reason;
  if (error instanceof ApiError && error.status === 409) return 'alreadyLinked';
  if (error instanceof ApiError && (error.status === 401 || error.status === 404)) return 'state_invalid';
  if (error instanceof ApiError && error.status === 429) return 'rateLimited';
  return 'unreachable';
};
const reasonOf = (error: unknown): string | undefined => (error instanceof ApiError ? (error.details as { reason?: string } | null)?.reason : undefined);
/** The Barmajiyat sign-in itself is refused (unreadable, or too old: MUT-1753), whatever was typed here. */
const tokenRefused = (error: unknown): boolean => ['TOKEN_INVALID', 'TOKEN_STALE'].includes(reasonOf(error) ?? '');

/**
 * `/identity/return` (BAR-38, ADR-720): where the Barmajiyat page sends the person back, with `#idToken=` and `#state=`
 * (contract: .claude/designs/bar-38-hosted-page-contract.md). The fragment is read once and removed. The token goes to
 * the server once: a linked account is signed in; otherwise the person links (a mailed code when the same verified
 * address is on both sides, the MTB3A password otherwise) or starts a new MTB3A account. Nothing links by address alone.
 */
export function IdentityReturnPage() {
  const t = useT();
  const { language } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const adoptAccountLocale = useAdoptAccountLocale();
  const [incoming] = useState<IdentityReturn>(() => identityReturnOf(location.hash || window.location.hash));
  const [step, setStep] = useState<Step>({ kind: 'exchanging' });
  const started = useRef(false);
  const next = incoming.next;
  // The door's person has an account: the way on never offers a new one, not even when their session ended on the way.
  const door = (incoming.kind === 'token' || incoming.kind === 'error') && incoming.door === true;
  // MUT-2892: on the way to an invitation their Barmajiyat account says is theirs. One with a mailed token of MTB3A's own is not asked about.
  const onWaitingPath = next?.split('?')[0] === WAITING_INVITE_PATH;
  const [cameForInvite] = useState(() => onWaitingPath || (next === ACCOUNTANT_INVITE_PATH && inviteIsBarmajiyats()));
  // Starting an account follows the server's sign-up switch (MUT-1753).
  const signupOpen = useSelfServiceDoors().signup;

  // The token leaves the address bar at once, and no history entry keeps it.
  useEffect(() => {
    void navigate({ to: '/identity/return', replace: true });
  }, [navigate]);

  function go(to: string | undefined) {
    void navigate({ to: safeNext(to), replace: true } as never);
  }

  /**
   * MUT-2892: an accountant invited from the business's setup page arrives with nothing but their Barmajiyat account. The
   * invitation waiting for it opens on its own page, before anything of their own does. Not for somebody headed elsewhere.
   * One who came for an invitation (the setup page's link, its mail) is told when there is none or nobody could say, and
   * is never started on books of their own instead.
   */
  async function openWaitingInvite(idToken: string, newAccount = false): Promise<boolean> {
    if (next && next !== '/' && !cameForInvite) return false;
    const wanted = (onWaitingPath && new URLSearchParams(next?.split('?')[1]).get('invite')) || (cameForInvite && barmajiyatInviteId()) || undefined;
    const ask = () => api.waitingAccountantInvite(idToken, wanted);
    try {
      // Nobody new is started on books of their own over one slow answer.
      const { token, profileId } = await (newAccount ? ask().catch(ask) : ask());
      if (token) rememberInviteForTab(token, { inviteId: wanted });
      else if (!cameForInvite) return false;
      else if (profileId) {
        forgetInviteForTab();
        void navigate({ to: '/client-books/$profileId', params: { profileId }, replace: true });
        return true;
      } else forgetInviteForTab();
      if (token && newAccount) holdNewAccountProof(idToken);
      go(ACCOUNTANT_INVITE_PATH);
      return true;
    } catch {
      if (cameForInvite) setStep({ kind: 'failed', failure: 'unreachable' });
      return cameForInvite;
    }
  }

  async function signedIn(me: Me, idToken: string) {
    queryClient.removeQueries();
    queryClient.setQueryData(ME_KEY, me);
    adoptAccountLocale(me.user.locale);
    if (await openWaitingInvite(idToken)) return;
    // MUT-2771: this account is linked, so only a Barmajiyat count known to be none may be offered one (passkeyPrompt.ts).
    // Not on the way back to a setup link: adding a passkey leaves the page, and the proof kept in memory with it.
    if (next !== SETUP_PATH && me.user.identity?.passkeys === 0 && passkeySupport() && passkeyOffer.due()) return setStep({ kind: 'offer', next });
    void navigate({ ...(next ? { to: safeNext(next) } : firstRunPath(me)), replace: true } as never);
  }

  async function answered(state: IdentityState, token: string) {
    if (state.state === 'signed_in' && state.me) return signedIn(state.me, token);
    const facts: Facts = { email: state.email ?? null, verified: state.emailVerified === true, exists: state.accountExists === true };
    if (!door && facts.verified && !facts.exists && (await openWaitingInvite(token, true))) return;
    // MUT-2599/2600: the page that asked for a new account gets the proof back and makes it with its own link.
    // Never at the door: its person has an account already, and the proof would be spent on a second one.
    if (!door && next && (next === SETUP_PATH || (INVITE_PATHS.includes(next) && !facts.exists)) && (await queryClient.fetchQuery(selfServiceQuery).catch(() => null))?.barmajiyatSignupOnly) {
      holdNewAccountProof(token);
      return go(next);
    }
    if (facts.verified && facts.exists) {
      // The code door needs the email-code service; without it the same address is proved by its password.
      const codeDoor = (await queryClient.fetchQuery(selfServiceQuery).catch(() => null))?.barmajiyatLinkCode === true;
      return setStep(codeDoor ? { kind: 'code', token, facts, sent: false } : { kind: 'password', token, facts, email: facts.email ?? '' });
    }
    if (!door && facts.verified && (await queryClient.fetchQuery(selfServiceQuery).catch(() => null))?.signup) return setStep({ kind: 'choose', token, facts });
    // Nobody could say whose Barmajiyat account it is: its page asks for the address's code at every sign-in.
    if (!facts.verified || !facts.email) return setStep({ kind: 'failed', failure: 'unverified' });
    setStep({ kind: 'password', token, facts, email: '' });
  }

  /** Any call that can finish with a session: a second step, then the person; otherwise the step's own refusal. */
  async function settle(call: Promise<IdentityState>, token: string, onRefused: (error: unknown) => void) {
    // MUT-2600: a Barmajiyat account that is another MTB3A account's signs in here, past its second step too, and can't
    // claim this one. The setup page still gets the proof, so its save says so instead of asking to continue again.
    if (!door && next === SETUP_PATH && (await queryClient.fetchQuery(selfServiceQuery).catch(() => null))?.barmajiyatSignupOnly) holdNewAccountProof(token);
    try {
      await answered(await call, token);
    } catch (error) {
      const challenge = twoFactorChallengeOf(error);
      if (challenge) return setStep({ kind: 'twoFactor', challenge, token, next });
      if (error instanceof ApiError && error.code === 'ACCOUNT_UNDER_REVIEW') return setStep({ kind: 'underReview' });
      onRefused(error);
    }
  }

  /** The door's link: this Barmajiyat account to the account whose session is open. Only a wrong password or a lock is thrown, to the password screen. */
  async function linkHere(idToken: string, proof?: { password: string; barmajiyatEmail: string }) {
    try {
      return await signedIn(await api.barmajiyatLink({ idToken, ...proof }), idToken);
    } catch (error) {
      const answer = doorAnswerOf(error);
      if (answer === 'wrongPassword' || (answer === 'rateLimited' && proof)) throw error;
      if (answer === 'password') return setStep({ kind: 'doorPassword', token: idToken, address: barmajiyatAddressOf(error) });
      if (answer === 'signedOut') return settle(api.identitySignIn(idToken), idToken, (e) => setStep({ kind: 'failed', failure: failureOf(e) }));
      if (answer === 'linkedMeanwhile') {
        queryClient.removeQueries({ queryKey: ME_KEY });
        return go(next);
      }
      setStep({ kind: 'door', problem: answer, token: idToken });
    }
  }

  /** MUT-2586: the open session is confirmed and the person goes back to what asked. Nobody is signed in by this answer, whoever's it is. */
  async function confirmHere(idToken: string) {
    try {
      await api.confirmBarmajiyat(idToken);
      barmajiyatConfirmed();
    } catch (error) {
      barmajiyatConfirmFailed(confirmProblemOf(error));
    }
    go(next);
  }

  /** Back to the Barmajiyat page: to choose who comes back, or to verify the address there. */
  async function anotherBarmajiyat() {
    if (await identityPageAnswers()) goToIdentityPage({ mode: 'signin', locale: language, next, ...(door ? { door: true } : {}) });
    else setStep(door ? { kind: 'door', problem: 'barmajiyatDown' } : { kind: 'failed', failure: 'unreachable' });
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (incoming.kind === 'managed') return go(next);
    if (incoming.kind !== 'done' && incoming.confirm) {
      if (incoming.kind === 'token') return void confirmHere(incoming.idToken);
      if (incoming.error === 'cancelled') dropBarmajiyatConfirm();
      else barmajiyatConfirmFailed('failed');
      return go(next);
    }
    if (incoming.kind === 'error') {
      if (door) return incoming.error === 'cancelled' ? go(next) : setStep({ kind: 'door', problem: 'failed' });
      // Already signed in here: only a failed sign-in shows an error.
      if (incoming.error === 'cancelled' && ME_CACHED(queryClient)) return go(undefined);
      return setStep({ kind: 'failed', failure: incoming.error });
    }
    if (incoming.kind === 'done') {
      passkeyOffer.done();
      return go(incoming.next);
    }
    if (door) return void linkHere(incoming.idToken);
    void settle(api.identitySignIn(incoming.idToken), incoming.idToken, (error) => setStep({ kind: 'failed', failure: failureOf(error) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one exchange per return; the token is read once
  }, [incoming]);

  if (step.kind === 'exchanging') return <CheckingSession />;
  if (step.kind === 'failed') return <Failed failure={step.failure} onContinue={step.failure === 'unverified' || (step.failure === 'unreachable' && cameForInvite) ? anotherBarmajiyat : undefined} />;
  if (step.kind === 'underReview') return <UnderReviewNotice onLeave={() => void navigate({ to: '/sign-in', replace: true })} />;
  if (step.kind === 'twoFactor') {
    const finish = async (answer: TwoFactorAnswer) => {
      try {
        await signedIn(await api.finishTwoFactorSignIn({ challengeToken: step.challenge.challengeToken, ...answer }), step.token);
      } catch (error) {
        // Connected elsewhere while the code was typed: the try is over.
        if (error instanceof ApiError && error.status === 409) return setStep({ kind: 'failed', failure: 'alreadyLinked' });
        throw error;
      }
    };
    return (
      <AuthLayout>
        <TwoFactorStep challenge={step.challenge} submit={finish} onRestart={() => void navigate({ to: '/sign-in', replace: true })} restartLabel={t('hosted.twoFactor.backToSignIn')} />
      </AuthLayout>
    );
  }
  if (step.kind === 'doorPassword') {
    const { token: proved, address } = step;
    if (!step.confirmed) return <ConfirmBarmajiyatAddress address={address} onYes={() => setStep({ ...step, confirmed: true })} onAnother={anotherBarmajiyat} />;
    return <DoorPassword next={next} link={(password) => linkHere(proved, { password, barmajiyatEmail: address })} />;
  }
  if (step.kind === 'door') {
    const proof = step.token;
    // Only an unanswered call is worth repeating with the same proof; every other refusal needs a fresh one.
    const again = proof && (step.problem === 'unreachable' || step.problem === 'barmajiyatDown' || step.problem === 'rateLimited');
    const retry = () => {
      setStep({ kind: 'exchanging' });
      void linkHere(proof!);
    };
    return <BarmajiyatDoorPage key={step.problem} problem={step.problem} next={next ?? '/'} onRetry={again ? retry : undefined} />;
  }
  if (step.kind === 'offer') return <PasskeyOffer onLater={() => go(next)} next={next} />;

  const token = step.token;
  const fail = (error: unknown) => setStep({ kind: 'failed', failure: failureOf(error) });
  if (step.kind === 'choose') {
    const start = () => {
      const partnerCode = keptPartnerCode();
      forgetPartnerCode();
      void settle(api.identitySignup({ idToken: token, locale: language, defaultCurrency: DEFAULT_HOSTED_CURRENCY, timezone: browserTimezone(), ...(partnerCode ? { partnerCode } : {}) }), token, fail);
    };
    return <Choose facts={step.facts} onStart={start} onHave={() => setStep({ kind: 'password', token, facts: step.facts, email: '' })} />;
  }
  if (step.kind === 'code') {
    return (
      <CodeLink
        facts={step.facts}
        sent={step.sent}
        onSent={() => setStep({ ...step, sent: true })}
        onUsePassword={() => setStep({ kind: 'password', token, facts: step.facts, email: step.facts.email ?? '' })}
        send={() => api.identityLinkCode(token, step.facts.email ?? '')}
        link={(code) => settle(api.identityLink({ idToken: token, email: step.facts.email ?? '', code }), token, (e) => { throw e; })}
        onFailed={fail}
      />
    );
  }
  // Whose Barmajiyat account it is comes before the password here too.
  if (step.facts.email && !step.facts.exists && !step.confirmed) return <ConfirmBarmajiyatAddress address={step.facts.email} onYes={() => setStep({ ...step, confirmed: true })} onAnother={anotherBarmajiyat} />;
  return (
    <PasswordLink
      facts={step.facts}
      initialEmail={step.email}
      link={(email, password) => settle(api.identityLink({ idToken: token, email, password, barmajiyatEmail: step.facts.email ?? '' }), token, (e) => { throw e; })}
      onNoAccount={!door && signupOpen && step.facts.verified && !step.facts.exists ? () => setStep({ kind: 'choose', token, facts: step.facts }) : undefined}
      onFailed={fail}
    />
  );
}

const ME_CACHED = (queryClient: ReturnType<typeof useQueryClient>) => queryClient.getQueryData(ME_KEY) !== undefined;

function Failed({ failure, onContinue }: { failure: Failure; onContinue?: (() => Promise<void>) | undefined }) {
  const t = useT();
  const [leaving, setLeaving] = useState(false);
  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card">
        <h1>{t('hosted.barmajiyat.title')}</h1>
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(FAILURE_TEXT[failure])}</span>
        </div>
        {onContinue && (
          <button type="button" className="btn btn-primary btn-md hp-block" disabled={leaving} aria-busy={leaving} onClick={() => { setLeaving(true); void onContinue().finally(() => setLeaving(false)); }}>
            {t('hosted.barmajiyat.button')}
          </button>
        )}
        <Link to="/sign-in" className="btn btn-secondary btn-md hp-block">
          {t('hosted.barmajiyat.back')}
        </Link>
      </section>
    </AuthLayout>
  );
}

function Choose({ facts, onStart, onHave }: { facts: Facts; onStart: () => void; onHave: () => void }) {
  const t = useT();
  const [pending, setPending] = useState(false);
  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card">
        <h1>{t('hosted.barmajiyat.choice.title')}</h1>
        <p dir="ltr" className="hp-ltr-input">{maskEmail(facts.email ?? '')}</p>
        {/* MUT-2697: the account they have comes first; starting makes a second one. */}
        <button type="button" className="btn btn-primary btn-md hp-block" disabled={pending} onClick={onHave}>
          {t('hosted.barmajiyat.choice.have')}
        </button>
        <button type="button" className="btn btn-secondary btn-md hp-block" disabled={pending} aria-busy={pending} onClick={() => { setPending(true); onStart(); }}>
          {pending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
          <span>{t('hosted.barmajiyat.choice.start')}</span>
        </button>
      </section>
    </AuthLayout>
  );
}

interface CodeLinkProps {
  facts: Facts;
  sent: boolean;
  onSent: () => void;
  onUsePassword: () => void;
  send: () => Promise<{ resendAfterSeconds: number }>;
  link: (code: string) => Promise<void>;
  onFailed: (error: unknown) => void;
}

/** 3a and 3b: "Send a code", then the six digits. */
function CodeLink({ facts, sent, onSent, onUsePassword, send, link, onFailed }: CodeLinkProps) {
  const t = useT();
  const ids = useId();
  const [code, setCode] = useState('');
  const [error, setError] = useState<'wrong' | 'expired' | 'locked' | 'cooldown' | 'unreachable' | 'linked' | null>(null);
  const [pending, setPending] = useState(false);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= now) return;
    const id = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(id);
  }, [until, now]);
  const wait = Math.max(0, Math.ceil((until - now) / 1000));

  async function ask() {
    setPending(true);
    setError(null);
    try {
      const sentNow = await send();
      setNow(Date.now());
      setUntil(Date.now() + sentNow.resendAfterSeconds * 1000);
      onSent();
    } catch (e) {
      if (tokenRefused(e)) return onFailed(e);
      // No code can prove this account (its address was never verified here, say): the password is the way left, not the connection.
      if (e instanceof ApiError && e.status === 401) return onUsePassword();
      setError(e instanceof ApiError && e.status === 429 ? 'cooldown' : 'unreachable');
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || code.length !== CODE_LENGTH) return;
    setPending(true);
    setError(null);
    try {
      await link(code);
    } catch (e) {
      setPending(false);
      const reason = reasonOf(e);
      if (reason === 'CODE_WRONG') return void (setError('wrong'), setCode(''));
      if (reason === 'CODE_EXPIRED' || reason === 'CODE_NOT_FOUND') return setError('expired');
      if (reason === 'CODE_LOCKED') return setError('locked');
      if (e instanceof ApiError && e.status === 409) return setError('linked');
      onFailed(e);
    }
  }

  return (
    <AuthLayout>
      <form className="hp-card hp-signin-card" noValidate onSubmit={submit}>
        <h1>{t(sent ? 'hosted.barmajiyat.code.title' : 'hosted.barmajiyat.link.title')}</h1>
        <p dir="ltr" className="hp-ltr-input">{maskEmail(facts.email ?? '')}</p>
        {sent && (
          <div className="hp-field">
            <label htmlFor={`${ids}-code`}>{t('hosted.barmajiyat.code.label')}</label>
            <input
              id={`${ids}-code`}
              name="one-time-code"
              className={`input hp-ltr-input hp-code-input ${error === 'wrong' ? 'input-error' : ''}`}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={CODE_LENGTH}
              dir="ltr"
              spellCheck={false}
              autoFocus
              readOnly={pending}
              value={code}
              aria-invalid={error === 'wrong'}
              onChange={(e) => setCode(codeDigits(e.target.value))}
            />
          </div>
        )}
        {error && (
          <p className="hp-field-error" role="alert">
            {t(`hosted.barmajiyat.error.${error === 'linked' ? 'alreadyLinked' : error === 'wrong' ? 'codeWrong' : error === 'expired' ? 'codeExpired' : error === 'locked' ? 'codeLocked' : error === 'cooldown' ? 'codeCooldown' : 'unreachable'}`)}
          </p>
        )}
        {sent ? (
          <>
            <button type="submit" className="btn btn-primary btn-md hp-block" disabled={pending || code.length !== CODE_LENGTH} aria-busy={pending}>
              {pending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
              <span>{t('hosted.barmajiyat.submit')}</span>
            </button>
            <button type="button" className="hp-link-button press" disabled={pending || wait > 0} onClick={() => void ask()}>
              {wait > 0 ? t('hosted.barmajiyat.code.again', { seconds: String(wait) }) : t('hosted.barmajiyat.code.resend')}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary btn-md hp-block" disabled={pending} aria-busy={pending} onClick={() => void ask()}>
            {pending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
            <span>{t('hosted.barmajiyat.link.sendCode')}</span>
          </button>
        )}
        <button type="button" className="hp-link-button press" disabled={pending} onClick={onUsePassword}>
          {t('hosted.barmajiyat.link.usePassword')}
        </button>
      </form>
    </AuthLayout>
  );
}

/** 3c: the MTB3A email and password, the one proof when the addresses differ or Barmajiyat did not verify its own. */
function PasswordLink({ facts, initialEmail, link, onNoAccount, onFailed }: { facts: Facts; initialEmail: string; link: (email: string, password: string) => Promise<void>; onNoAccount: (() => void) | undefined; onFailed: (error: unknown) => void }) {
  const t = useT();
  const ids = useId();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<'wrongPassword' | 'alreadyLinked' | 'rateLimited' | 'invalidEmail' | null>(null);
  const [pending, setPending] = useState(false);
  const locked = facts.exists && facts.verified && initialEmail !== '';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!EMAIL_SHAPE.test(email.trim())) return setError('invalidEmail');
    setPending(true);
    setError(null);
    try {
      await link(email.trim(), password);
    } catch (e) {
      setPending(false);
      if (e instanceof ApiError && e.status === 401 && !tokenRefused(e)) return void (setError('wrongPassword'), setPassword(''));
      if (e instanceof ApiError && e.status === 409) return setError('alreadyLinked');
      if (e instanceof ApiError && e.status === 429) return setError('rateLimited');
      onFailed(e);
    }
  }

  return (
    <AuthLayout>
      <form className="hp-card hp-signin-card" noValidate onSubmit={submit}>
        <h1>{t('hosted.barmajiyat.link.title')}</h1>
        <div className="hp-field">
          <label htmlFor={`${ids}-email`}>{t('hosted.barmajiyat.link.email')}</label>
          <input id={`${ids}-email`} className="input hp-ltr-input" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} dir="ltr" autoFocus={!locked} readOnly={pending || locked} value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="hp-field">
          <label htmlFor={`${ids}-password`}>{t('hosted.barmajiyat.link.password')}</label>
          <input id={`${ids}-password`} className={`input hp-ltr-input ${error === 'wrongPassword' ? 'input-error' : ''}`} type="password" autoComplete="current-password" dir="ltr" autoFocus={locked} readOnly={pending} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && (
          <p className="hp-field-error" role="alert">
            {t(`hosted.barmajiyat.error.${error}`)}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-md hp-block" disabled={pending || !password || !email} aria-busy={pending}>
          {pending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
          <span>{t('hosted.barmajiyat.submit')}</span>
        </button>
        {onNoAccount && (
          <button type="button" className="hp-link-button press" disabled={pending} onClick={onNoAccount}>
            {t('hosted.barmajiyat.link.none')}
          </button>
        )}
      </form>
    </AuthLayout>
  );
}

/** ADR-720 d4: once after claiming, then at most twice more. The ceremony runs on the Barmajiyat page. */
function PasskeyOffer({ onLater, next }: { onLater: () => void; next: string | undefined }) {
  const t = useT();
  const { language } = useLanguage();
  useEffect(() => {
    passkeyOffer.shown();
  }, []);
  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card">
        <h1>{t('hosted.barmajiyat.passkey.title')}</h1>
        <button type="button" className="btn btn-primary btn-md hp-block" onClick={() => goToIdentityPage({ mode: 'manage', add: 'passkey', locale: language, next })}>
          {t('hosted.barmajiyat.passkey.add')}
        </button>
        <button type="button" className="btn btn-secondary btn-md hp-block" onClick={onLater}>
          {t('hosted.barmajiyat.passkey.later')}
        </button>
      </section>
    </AuthLayout>
  );
}
