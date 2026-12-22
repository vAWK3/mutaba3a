import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { SignInAskDoor } from '../../support/SignedOutAsk';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { api, ApiError, retryMinutes } from '../../api/client';
import { ME_KEY, meQuery } from '../../session/me';
import { useAdoptAccountLocale } from '../../i18n/HostedLanguageProvider';
import { safeNext } from '../../session/safeNext';
import { setMode, useMode } from '../../session/mode';
import { useContinueOnThisDevice } from '../../session/continueOnThisDevice';
import { termsHref } from '../../terms';
import { useSelfServiceDoors } from '../../session/selfServiceDoors';
import { AuthLayout } from './AuthLayout';
import { CheckingSession } from './BootScreens';
import { EMAIL_SHAPE } from './selfService';
import { UnderReviewNotice } from './UnderReviewNotice';
import { SignInCodeStep } from './SignInCodeStep';
import { EmailFirstSignIn, type EmailFirstStep } from './EmailFirstSignIn';
import { countPublicPage } from '../../analytics/portalAnalytics';
import { keptSignIn, type KeptSignIn } from './signInResume';
import { useKeepWhileAway } from '../../session/keptStep';
import { ErrorIcon, InfoIcon } from '../../../components/icons/generated';
import { PasskeyIcon } from '../../components/Icons';
import { goToIdentityPage, handOffIdToken, IDENTITY_RETURN_PATH } from './identity/identityPage';
import { inPlaceUsable, isRefusal, signInWithBarmajiyatPasskey } from '../../passkeys/barmajiyatPasskey';
import { failureReason, reportCeremony } from '../../passkeys/ceremonyReport';
import { CancelCounter } from '../../passkeys/passkeyFlow';
import { PasskeyCeremonyError, usePasskeySignIn } from '../../passkeys/usePasskeySignIn';
import { useToast } from '../../components/Toast';
import { TwoFactorStep } from '../../twoFactor/TwoFactorStep';
import { twoFactorChallengeOf, type TwoFactorAnswer } from '../../twoFactor/twoFactor';
import type { Me, TwoFactorChallenge } from '../../api/client';

/**
 * `/sign-in` (hosted-portal.md §7.6, mut-43-auth-states.md S3–S10). Email and
 * password. Every refusal the server can give for bad credentials reads the same.
 * Since MUT-368 it offers the self-service doors the server opens
 * (GET /v1/self-service): "Forgot your password?" and "Create an account". The right
 * password on an account waiting for review shows the under-review screen.
 * No invite door exists. Sign in with Malafat left this screen (MUT-2319, Basel 2026-12-20); its /malafat route stays.
 *
 * MUT-2319 (epic MUT-2316, ADR-724): with the `emailFirstSignIn` door open the card is `EmailFirstSignIn` (option C): the
 * email, then three ways in. The state, ceremonies and refusals below are the same ones either way.
 *
 * Since MUT-286 the page is also the session-expired choice (brief §2.6):
 * sign in again, or continue on this device without an account. Never a
 * silent switch.
 *
 * MUT-710: an account with two-step sign-in on answers the first step (password, passkey or emailed code) with
 * TWO_FACTOR_REQUIRED; the second step then shows in the form's place, and only it signs in.
 */

export type ArrivalReason = 'expired' | 'signed_out';

interface SignInPageProps {
  next?: string;
  reason?: ArrivalReason;
}

type FieldError = 'emailRequired' | 'emailInvalid' | 'passwordRequired';
type Banner = { kind: 'invalid' } | { kind: 'passkeyInvalid' } | { kind: 'rateLimited'; minutes: number } | { kind: 'unreachable' };

/**
 * The landing's public /hosted page, the one outward link on this page
 * (MUT-188). A build-time value read at render time through a typeof guard
 * (ADR-076): the test runner defines none, so the line renders only where a
 * build set it, and a test can stub the global before rendering.
 */
function hostedOfferHref(): string {
  return typeof __HOSTED_OFFER_URL__ !== 'undefined' ? __HOSTED_OFFER_URL__ : '';
}
function bannerFor(error: unknown, via: 'password' | 'passkey' = 'password'): Banner | 'underReview' {
  // MUT-367: only the right password on a pending account gets this, so it reveals nothing to anyone else.
  if (error instanceof ApiError && error.code === 'ACCOUNT_UNDER_REVIEW') return 'underReview';
  // MUT-115 (DR4): a refused passkey (or a platform error) points back to the password.
  if (error instanceof PasskeyCeremonyError) return { kind: 'passkeyInvalid' };
  if (error instanceof ApiError && error.status === 401) return { kind: via === 'passkey' ? 'passkeyInvalid' : 'invalid' };
  if (error instanceof ApiError && error.status === 429) return { kind: 'rateLimited', minutes: retryMinutes(error) };
  return { kind: 'unreachable' };
}

export function SignInPage({ next, reason }: SignInPageProps) {
  // "Already signed in?" is a question for the server only: signed out, /v1/me is the local person (MUT-286).
  const remote = useMode() === 'remote';
  // A check that already failed (a 401 sent us here) isn't asked again on mount: that would put a second loader before the form.
  const session = useQuery({ ...meQuery, enabled: remote, retryOnMount: false });
  // After a sign-out the next person on this machine starts at `/`, not where the last one was.
  const target = reason === 'signed_out' ? undefined : next;
  if (!remote) return <SignInForm next={target} reason={reason} />;
  if (session.isPending) return <CheckingSession />;
  if (session.data) return <Navigate to={safeNext(target)} replace />;
  return <SignInForm next={target} reason={reason} />;
}

function SignInForm({ next, reason }: SignInPageProps) {
  const t = useT();
  const { language } = useLanguage();
  const tp = useTp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const adoptAccountLocale = useAdoptAccountLocale();
  const ids = useId();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: FieldError; password?: FieldError }>({});
  const [banner, setBanner] = useState<Banner | null>(null);
  const [underReview, setUnderReview] = useState(false);
  /** MUT-2319: the email-first card shows the three buttons, or the password field in their place. */
  const [efStep, setEfStep] = useState<EmailFirstStep>('choose');
  /** MUT-2319: a method was already chosen on this visit (the event's `again`). */
  const chosenBefore = useRef(false);
  /** MUT-1627: a code step left less than ten minutes ago (this tab reloaded meanwhile) comes back where it was. */
  const [resumed] = useState(() => keptSignIn.kept());
  /** MUT-618: the emailed-code step, in place of the form, for the address typed here. */
  const [codeFor, setCodeFor] = useState<string | null>(resumed?.kind === 'code' ? resumed.email : null);
  /** MUT-1627: when that step's code was sent (null while it is still being asked for). */
  const [codeSentAt, setCodeSentAt] = useState<number | null>(resumed?.kind === 'code' ? resumed.sentAt : null);
  /** MUT-710: the first step passed; the second step's challenge, in the form's place. */
  const [twoFactor, setTwoFactor] = useState<TwoFactorChallenge | null>(resumed?.kind === 'twoFactor' ? resumed.challenge : null);
  const showToast = useToast();
  const doors = useSelfServiceDoors();
  const emailFirst = doors.emailFirstSignIn === true;
  const continueOnThisDevice = useContinueOnThisDevice();

  /** One success path for the password and the passkey (MUT-115 §11.11): remote mode, the account's language, `next`. */
  function onSignedIn(me: Me) {
    keptSignIn.drop();
    setMode('remote');
    // Nothing cached on this device (the local person, their figures) belongs to the account.
    queryClient.removeQueries();
    queryClient.setQueryData(ME_KEY, me);
    // The account's language before the first signed-in frame (MUT-209)
    adoptAccountLocale(me.user.locale);
    void navigate({ to: safeNext(next), replace: true });
  }

  /** MUT-710: the first step passed and the account asks for its second. */
  function askSecondStep(challenge: TwoFactorChallenge) {
    setPassword('');
    setCodeFor(null);
    setCodeSentAt(null);
    passkey.pause();
    setTwoFactor(challenge);
  }

  /** MUT-710 (D2): the second step signs in; a recovery code says how many are left (wireframe "Recovery code"). */
  async function finishSecondStep(answer: TwoFactorAnswer) {
    if (!twoFactor) return;
    const me = await api.finishTwoFactorSignIn({ challengeToken: twoFactor.challengeToken, ...answer });
    if ('recoveryCode' in answer) showToast(tp('hosted.twoFactor.recoveryUsed', me.user.twoFactor?.recoveryCodesLeft ?? 0), { tone: 'info' });
    onSignedIn(me);
  }

  /** Back to the first step, the email kept. */
  function leaveSecondStep() {
    setTwoFactor(null);
    passkey.resume();
  }

  function showRefusal(error: unknown, via: 'password' | 'passkey') {
    const challenge = twoFactorChallengeOf(error);
    if (challenge) return askSecondStep(challenge);
    const refusal = bannerFor(error, via);
    if (refusal === 'underReview') {
      setPassword('');
      setUnderReview(true);
      return;
    }
    setBanner(refusal);
    if (refusal.kind === 'invalid') {
      setPassword('');
      passwordRef.current?.focus();
    }
  }

  const passkey = usePasskeySignIn({ onSignedIn, onError: (error) => showRefusal(error, 'passkey') });

  // BAR-58/59 (ADR-720, passkey plan rules 1-2): the quiet "Passkey" link runs the Barmajiyat ceremony in place where the
  // browser honours related origins; a cancel says nothing, shows one line for the older MTB3A passkey, and two in a
  // row put the focus on the email field. Where it cannot run in place the link keeps its older meaning.
  const [inPlace, setInPlace] = useState(false);
  const [barmajiyatBusy, setBarmajiyatBusy] = useState(false);
  const [olderLine, setOlderLine] = useState(false);
  const cancels = useRef(new CancelCounter());
  useEffect(() => {
    let live = true;
    void inPlaceUsable().then((yes) => live && setInPlace(yes));
    return () => {
      live = false;
    };
  }, []);

  async function barmajiyatPasskey() {
    setBanner(null);
    passkey.pause();
    setBarmajiyatBusy(true);
    const outcome = await signInWithBarmajiyatPasskey();
    setBarmajiyatBusy(false);
    if (outcome.kind === 'ok') {
      cancels.current.reset();
      void navigate({ to: IDENTITY_RETURN_PATH, hash: handOffIdToken(outcome.idToken, next ? safeNext(next) : undefined), replace: true } as never);
      return;
    }
    passkey.resume();
    if (outcome.kind === 'unsupported') {
      reportCeremony({ outcome: 'fallback_used', reason: 'related_origins' });
      return goToIdentityPage({ mode: 'signin', locale: language, next: next ? safeNext(next) : undefined });
    }
    if (outcome.kind === 'cancelled') {
      reportCeremony({ outcome: 'cancelled' });
      setOlderLine(passkey.supported);
      if (cancels.current.cancel()) emailRef.current?.focus();
      return;
    }
    cancels.current.reset();
    reportCeremony({ outcome: 'failed', reason: failureReason(outcome.code) });
    setBanner(isRefusal(outcome.code) ? { kind: 'passkeyInvalid' } : { kind: 'unreachable' });
  }

  // MUT-1627: the step on screen is kept while it is open, and again each time the page is left; any other screen drops it.
  const step: KeptSignIn | null = twoFactor ? { kind: 'twoFactor', challenge: twoFactor } : codeFor !== null && codeSentAt !== null ? { kind: 'code', email: codeFor, sentAt: codeSentAt } : null;
  const stepKey = step ? JSON.stringify(step) : null;
  useEffect(() => {
    if (stepKey) keptSignIn.keep(JSON.parse(stepKey) as KeptSignIn);
    else keptSignIn.drop();
  }, [stepKey]);
  useKeepWhileAway(keptSignIn, step);
  // A resumed step has the floor, as when it was opened: no passkey autofill under it.
  useEffect(() => {
    if (resumed) passkey.pause();
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = useMutation({
    mutationFn: api.signIn,
    onSuccess: onSignedIn,
    onError: (error) => {
      showRefusal(error, 'password');
      // The second step keeps the passkey paused until the person goes back (MUT-710).
      if (!twoFactorChallengeOf(error)) passkey.resume();
    },
  });

  function validate(): boolean {
    const errors: { email?: FieldError; password?: FieldError } = {};
    const trimmed = email.trim();
    if (!trimmed) errors.email = 'emailRequired';
    else if (!EMAIL_SHAPE.test(trimmed)) errors.email = 'emailInvalid';
    if (!password) errors.password = 'passwordRequired';
    setFieldErrors(errors);
    if (errors.email) emailRef.current?.focus();
    else if (errors.password) passwordRef.current?.focus();
    return !errors.email && !errors.password;
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (signIn.isPending || passkey.pending || !validate()) return;
    setBanner(null);
    passkey.pause();
    signIn.mutate({ email: email.trim(), password });
  }

  /** MUT-618 (D9): "Email me a sign-in code" uses the email already typed; an empty or malformed one gets the field's own error. */
  function startCode() {
    if (signIn.isPending || passkey.pending) return;
    const trimmed = email.trim();
    const error: FieldError | undefined = !trimmed ? 'emailRequired' : !EMAIL_SHAPE.test(trimmed) ? 'emailInvalid' : undefined;
    setFieldErrors(error ? { email: error } : {});
    if (error) {
      emailRef.current?.focus();
      return;
    }
    setBanner(null);
    passkey.pause();
    setCodeSentAt(null);
    setCodeFor(trimmed);
  }

  /** Back to the password, the email kept. */
  function leaveCode() {
    setCodeFor(null);
    setCodeSentAt(null);
    setEfStep('choose');
    passkey.resume();
  }

  /** MUT-2319: one press on a method button, counted without the address (cookieless). */
  function chose(method: 'code' | 'passkey' | 'password') {
    countPublicPage({ event: 'sign_in_method_chosen', properties: { method, again: chosenBefore.current } });
    chosenBefore.current = true;
    setBanner(null);
  }

  /** Leaving the under-review screen: nobody is signed in, so an empty form is a fresh start (D16). */
  function leaveReview() {
    setUnderReview(false);
    setEmail('');
    setBanner(null);
  }

  if (underReview) return <UnderReviewNotice onLeave={leaveReview} />;
  if (twoFactor) {
    return (
      <AuthLayout>
        <TwoFactorStep key={twoFactor.challengeToken} challenge={twoFactor} submit={finishSecondStep} onRestart={leaveSecondStep} restartLabel={t('hosted.twoFactor.backToSignIn')} />
      </AuthLayout>
    );
  }
  if (codeFor !== null) {
    return (
      <AuthLayout>
        <SignInCodeStep
          email={codeFor}
          sentAt={codeSentAt}
          onSent={setCodeSentAt}
          onSignedIn={onSignedIn}
          onUnderReview={() => {
            setCodeFor(null);
            setCodeSentAt(null);
            setUnderReview(true);
          }}
          onUsePassword={leaveCode}
          {...(emailFirst ? { otherWayLabel: t('hosted.auth.otherWay'), autoSubmit: true } : {})}
          onTwoFactor={askSecondStep}
        />
      </AuthLayout>
    );
  }

  const pending = signIn.isPending || passkey.pending || barmajiyatBusy;
  /** BAR-38 (ADR-720): Barmajiyat is the main button; the MTB3A form stays below it, and passkey and Malafat become quiet links. */
  const barmajiyat = doors.barmajiyatSignIn === true;
  // BAR-77: the passkey service's kill switch (`GET /v1/config`, read by the API) hides the Passkey link; the other ways in stay.
  const passkeyLink = doors.barmajiyatPasskeyDoor !== false && (passkey.supported || inPlace);
  // MUT-460 (design 2A): an operator arriving from the digest signs in with the passkey first; it also opens their step-up.
  const passkeyFirst = passkey.supported && isOperatorPath(safeNext(next));
  const passkeyButton = passkey.supported && (
    <button
      type="button"
      className={`btn ${passkeyFirst ? 'btn-primary' : 'btn-secondary'} btn-md hp-block`}
      disabled={pending}
      aria-busy={passkey.pending}
      onClick={() => {
        setBanner(null);
        void passkey.start();
      }}
    >
      {passkey.pending ? <span className="btn-spinner hp-inline-spinner" aria-hidden="true" /> : <PasskeyIcon />}
      <span>{t('hosted.auth.passkey.button')}</span>
    </button>
  );
  const passkeyDivider = (
    <div className="hp-divider" role="separator">
      <span>{t('hosted.auth.passkey.or')}</span>
    </div>
  );
  const bannerId = `${ids}-banner`;
  const notice = (
    <>
      {reason && !banner && (
        <div className="hp-banner hp-banner-info" role="note">
          <InfoIcon className="hp-banner-icon" />
          <span>{t(reason === 'expired' ? 'hosted.auth.expired' : 'hosted.auth.signedOut')}</span>
        </div>
      )}

      {banner && (
        <div className="hp-banner hp-banner-error" role="alert" id={bannerId}>
          <ErrorIcon className="hp-banner-icon" />
          <span>
            {banner.kind === 'invalid' && t('hosted.auth.invalid')}
            {banner.kind === 'passkeyInvalid' && t('hosted.auth.passkey.invalid')}
            {banner.kind === 'rateLimited' && tp('hosted.auth.rateLimited', banner.minutes)}
            {banner.kind === 'unreachable' && t('hosted.auth.unreachable')}
          </span>
        </div>
      )}
    </>
  );
  const offerUrl = hostedOfferHref();
  const termsLink = termsHref(language);
  const describedBy = (field: string, error?: FieldError) =>
    [error ? `${ids}-${field}-error` : null, banner ? bannerId : null].filter(Boolean).join(' ') || undefined;

  const card = emailFirst ? (
    <EmailFirstSignIn
      step={efStep}
      email={email}
      onEmail={setEmail}
      emailError={fieldErrors.email ? t(`hosted.auth.${fieldErrors.email}`) : undefined}
      emailRef={emailRef}
      password={password}
      onPassword={setPassword}
      passwordError={fieldErrors.password ? t(`hosted.auth.${fieldErrors.password}`) : undefined}
      passwordRef={passwordRef}
      showPassword={showPassword}
      onShowPassword={setShowPassword}
      pending={pending}
      passkeySupported={passkey.supported}
      passkeyPending={passkey.pending}
      passwordPending={signIn.isPending}
      recoveryDoor={doors.recovery}
      notice={notice}
      onCode={() => {
        chose('code');
        startCode();
      }}
      onPasskey={() => {
        chose('passkey');
        void passkey.start();
      }}
      onPasswordMethod={() => {
        chose('password');
        setFieldErrors({});
        setEfStep('password');
      }}
      onSubmitPassword={onSubmit}
      onOtherWay={() => {
        setPassword('');
        setFieldErrors({});
        setBanner(null);
        setEfStep('choose');
      }}
    />
  ) : null;

  return (
    <AuthLayout>
      {card ?? (
      <form className="hp-card hp-signin-card" noValidate onSubmit={onSubmit}>
        <h1>{t('hosted.auth.title')}</h1>

        {notice}

        {barmajiyat && (
          <>
            <button type="button" className="btn btn-primary btn-md hp-block" disabled={pending} onClick={() => goToIdentityPage({ mode: 'signin', locale: language, next: next ? safeNext(next) : undefined })}>
              <span>{t('hosted.barmajiyat.button')}</span>
            </button>
            <div className="hp-divider" role="separator">
              <span>{t('hosted.barmajiyat.or')}</span>
            </div>
          </>
        )}

        {passkeyFirst && !barmajiyat && (
          <>
            {passkeyButton}
            {passkeyDivider}
          </>
        )}

        <div className="hp-field">
          <label htmlFor={`${ids}-email`}>{t('hosted.auth.email')}</label>
          <input
            ref={emailRef}
            id={`${ids}-email`}
            className={`input hp-ltr-input ${fieldErrors.email ? 'input-error' : ''}`}
            type="email"
            inputMode="email"
            autoComplete={passkey.supported ? 'username webauthn' : 'username'}
            autoCapitalize="none"
            spellCheck={false}
            dir="ltr"
            autoFocus
            readOnly={pending}
            value={email}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={describedBy('email', fieldErrors.email)}
            onChange={(e) => setEmail(e.target.value)}
          />
          {fieldErrors.email && (
            <p className="hp-field-error" id={`${ids}-email-error`}>
              {t(`hosted.auth.${fieldErrors.email}`)}
            </p>
          )}
        </div>

        <div className="hp-field">
          <label htmlFor={`${ids}-password`}>{t('hosted.auth.password')}</label>
          <div className="hp-password">
            <input
              ref={passwordRef}
              id={`${ids}-password`}
              className={`input hp-ltr-input ${fieldErrors.password ? 'input-error' : ''}`}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              dir="ltr"
              readOnly={pending}
              value={password}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={describedBy('password', fieldErrors.password)}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="hp-password-toggle press"
              aria-pressed={showPassword}
              aria-controls={`${ids}-password`}
              onClick={() => setShowPassword((shown) => !shown)}
            >
              {t(showPassword ? 'hosted.auth.hide' : 'hosted.auth.show')}
            </button>
          </div>
          {fieldErrors.password && (
            <p className="hp-field-error" id={`${ids}-password-error`}>
              {t(`hosted.auth.${fieldErrors.password}`)}
            </p>
          )}
        </div>

        <button type="submit" className={`btn ${passkeyFirst || barmajiyat ? 'btn-secondary' : 'btn-primary'} btn-md hp-block`} disabled={pending} aria-busy={signIn.isPending}>
          {signIn.isPending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
          <span>{t(signIn.isPending ? 'hosted.auth.submitting' : 'hosted.auth.submit')}</span>
        </button>

        {/* MUT-115 (DR1): only where passkeys work on this host; the password stays the primary path, except for /operator */}
        {passkey.supported && !passkeyFirst && !barmajiyat && (
          <>
            {passkeyDivider}
            {passkeyButton}
          </>
        )}

        {barmajiyat && passkeyLink && (
          <p className="hp-help">
            {passkeyLink && (
              <button
                type="button"
                className="hp-link-button press"
                disabled={pending}
                aria-busy={barmajiyatBusy}
                onClick={() => {
                  if (inPlace) return void barmajiyatPasskey();
                  setBanner(null);
                  void passkey.start();
                }}
              >
                {t('hosted.barmajiyat.quiet.passkey')}
              </button>
            )}
          </p>
        )}

        {barmajiyat && passkeyLink && inPlace && olderLine && passkey.supported && (
          <p className="hp-help">
            <button
              type="button"
              className="hp-link-button press"
              disabled={pending}
              onClick={() => {
                setBanner(null);
                reportCeremony({ outcome: 'fallback_used', reason: 'older_passkey' });
                void passkey.start();
              }}
            >
              {t('hosted.barmajiyat.quiet.olderPasskey')}
            </button>
          </p>
        )}
      </form>
      )}
      {/* D14: the door shows once the server can really mail a link; until then, who to ask */}
      {/* MUT-618 (Basel, 2026-11-14): "Email me a sign-in code" sits beside "Forgot your password?" */}
      {emailFirst ? null : doors.recovery || doors.signInCode ? (
        <p className="hp-help">
          {doors.recovery && <Link to="/recover">{t('hosted.auth.forgot')}</Link>}
          {doors.recovery && doors.signInCode && <span aria-hidden="true"> · </span>}
          {doors.signInCode && (
            <button type="button" className="hp-link-button press" disabled={pending} onClick={startCode}>
              {t('hosted.signInCode.link')}
            </button>
          )}
        </p>
      ) : (
        <p className="hp-help">{t('hosted.auth.help')}</p>
      )}
      {doors.signup ? (
        <p className="hp-help">
          {t('hosted.auth.create.lead')} <Link to="/signup">{t('hosted.auth.create.link')}</Link>
        </p>
      ) : (
        offerUrl && (
          <p className="hp-help">
            {t('hosted.auth.request.lead')} <a href={offerUrl}>{t('hosted.auth.request.link')}</a>
          </p>
        )
      )}
      {termsLink && (
        <p className="hp-help">
          <a href={termsLink} target="_blank" rel="noopener">
            {t('hosted.terms.link')}
          </a>
        </p>
      )}
      <p className="hp-help">
        {t('hosted.local.continueLead')}{' '}
        <button type="button" className="hp-link-button press" onClick={() => continueOnThisDevice()}>
          {t('hosted.local.continue')}
        </button>
      </p>
      {/* MUT-1384 (AC16): Ask for help signed out, where the server takes signed-out questions */}
      <SignInAskDoor />
    </AuthLayout>
  );
}

/** MUT-460 (2A): the operator console's paths. */
function isOperatorPath(next: string): boolean {
  const path = next.split(/[?#]/, 1)[0];
  return path === '/operator' || path.startsWith('/operator/');
}
