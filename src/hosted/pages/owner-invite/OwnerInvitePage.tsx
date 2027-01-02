import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { api, type OwnerInviteCheck } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ErrorIcon, LockIcon } from '../../../components/icons/generated';
import { TwoPanelLayout } from '../../components/TwoPanelLayout';
import { Scene } from '../../components/Scene';
import { TurnstileWidget } from '../../components/turnstile/TurnstileWidget';
import { useTurnstile } from '../../components/turnstile/useTurnstile';
import { browserTimezone } from '../../format/timezones';
import { useAdoptAccountLocale } from '../../i18n/HostedLanguageProvider';
import { ME_KEY, meQuery } from '../../session/me';
import { useOwesBarmajiyat } from '../auth/identity/doorProblem';
import { BarmajiyatDoorPage } from '../auth/identity/BarmajiyatDoorPage';
import { useSignOut } from '../../session/useSignOut';
import { TERMS_CLIENT_RELEASE, termsHref, termsLanguageOf } from '../../terms';
import { TermsEnglishNote } from '../../components/TermsEnglishNote';
import { inviteDay } from '../../data/ownerInvites';
import { BarmajiyatSignUp } from '../auth/identity/newAccount';
import { dropNewAccountProof, newAccountProofHeld, proofRefusalOf, signInWithProof, useNewAccountDoor, type ProofRefusal } from '../auth/identity/newAccountProof';
import { NEW_PASSWORD_POLICY, passwordProblem, tokenFromHash } from '../auth/setupLink';
import {
  acceptRefusal,
  forgetOwnerInviteForTab,
  ownerInviteForTab,
  ownerInviteView,
  ownerSignupFailure,
  rememberOwnerInviteForTab,
  type OwnerInviteOutcome,
  type OwnerInviteView,
} from './ownerInviteState';
import { useShownName } from '../../data/businessName';

/**
 * `/owner-invite#<token>` (MUT-1099 over MUT-1098/834's routes, ux.md F-3): where a co-owner invitation's mail, or a
 * handover request's (check `kind: HANDOVER`), lands. Public, and works signed in too, like `/accountant-invite`: the
 * token is read from the fragment and stripped at once, then kept for this tab so it survives the sign-in round trip.
 * Signed out: Sign in to accept, or Create an account (an invitation only; the address is the invitation's). Signed in:
 * Accept or Decline (no confirm). Accepted, the person lands on the shared profile, which is in their switcher (AC5).
 * The context panel shows Claude Design's `owner-invite` scene (CD-1).
 */
const INVITE_PATH = '/owner-invite';
const NAME_MAX_LENGTH = 200;

export function OwnerInvitePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const incoming = tokenFromHash(location.hash);
  const owesBarmajiyat = useOwesBarmajiyat();
  const [token, setToken] = useState(() => incoming ?? ownerInviteForTab());
  if (incoming && incoming !== token) setToken(incoming);

  useEffect(() => {
    if (!location.hash) return;
    if (incoming) rememberOwnerInviteForTab(incoming);
    void navigate({ to: INVITE_PATH, replace: true });
  }, [location.hash, incoming, navigate]);

  // Signed in without a Barmajiyat account: that first, then back here (the invitation is kept for this tab).
  if (owesBarmajiyat) return <BarmajiyatDoorPage />;
  if (!token) return <Frame context={null}><EndedCard ended={false} inviter={null} /></Frame>;
  return <Invite key={token} token={token} />;
}

function Invite({ token }: { token: string }) {
  const me = useQuery(meQuery);
  const check = useQuery({
    queryKey: ['ownerInvite', 'check', token],
    queryFn: ({ signal }) => api.checkOwnerInvite(token, signal),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  // MUT-2599: back from Barmajiyat, the form that asked for the proof opens again.
  const [signingUp, setSigningUp] = useState(() => newAccountProofHeld());
  const [outcome, setOutcome] = useState<OwnerInviteOutcome>(null);
  const signedIn = me.isPending ? null : Boolean(me.data);
  const view = ownerInviteView({
    check: check.isPending ? { status: 'pending' } : check.isError ? { status: 'error', error: check.error } : { status: 'success', data: check.data },
    signedIn,
    signingUp,
    outcome,
  });
  const invite = check.data ?? null;

  return (
    <Frame context={invite && view.kind !== 'gone' && view.kind !== 'ended' && view.kind !== 'mismatch' ? <InviteContext invite={invite} /> : null}>
      <Body view={view} token={token} invite={invite} email={me.data?.user.email ?? null} onSignup={setSigningUp} onOutcome={setOutcome} onRetry={() => void check.refetch()} />
    </Frame>
  );
}

function Frame({ context, children }: { context: ReactNode; children: ReactNode }) {
  return (
    <TwoPanelLayout context={context} scene="owner-invite">
      {children}
    </TwoPanelLayout>
  );
}

/** MUT-2861: the inviting business, as the shown name reads it. */
const invitedBusiness = (invite: OwnerInviteCheck) => ({ name: invite.profileName, names: invite.profileNames });

function InviteContext({ invite }: { invite: OwnerInviteCheck }) {
  const { t, language } = useLanguage();
  return <p className="hp-two-panel-lead">{t('hosted.ownerInvite.forAddress', { masked: `⁨${invite.maskedEmail}⁩`, date: inviteDay(invite.expiresAt, language) })}</p>;
}

interface BodyProps {
  view: OwnerInviteView;
  token: string;
  invite: OwnerInviteCheck | null;
  email: string | null;
  onSignup: (on: boolean) => void;
  onOutcome: (outcome: OwnerInviteOutcome) => void;
  onRetry: () => void;
}

function Body({ view, token, invite, email, onSignup, onOutcome, onRetry }: BodyProps) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const tp = useTp();
  switch (view.kind) {
    case 'checking':
      return (
        <div className="loading loading--section" role="status" aria-label={t('hosted.ownerInvite.checking')}>
          <BrandLoader size={40} />
        </div>
      );
    case 'unreachable':
      return (
        <section role="alert" className="hp-two-panel-form">
          <p className="hp-banner hp-banner-error">
            <ErrorIcon className="hp-banner-icon" />
            <span>{view.minutes ? tp('hosted.auth.rateLimited', view.minutes) : t('hosted.ownerInvite.failed')}</span>
          </p>
          <Button variant="secondary" onClick={onRetry}>
            {t('hosted.ownerInvite.retry')}
          </Button>
        </section>
      );
    case 'ended':
      return <EndedCard ended inviter={invite?.inviterName ?? null} />;
    case 'gone':
      return <EndedCard ended={false} inviter={invite?.inviterName ?? null} />;
    case 'invite':
      return <SignedOutInvite invite={invite!} onSignup={() => onSignup(true)} />;
    case 'signup':
      return <SignupForm token={token} invite={invite!} onBack={() => onSignup(false)} onOutcome={onOutcome} />;
    case 'accept':
      return <AcceptCard token={token} invite={invite!} email={email ?? ''} onOutcome={onOutcome} />;
    case 'mismatch':
      return <MismatchCard maskedEmail={view.maskedEmail} email={email ?? ''} />;
    case 'already':
      return (
        <section className="hp-two-panel-form" data-state="already">
          <h1>{t('hosted.ownerInvite.alreadyTitle', { profile: invite ? bizName(invitedBusiness(invite)) : '' })}</h1>
          <Link to="/" className="btn btn-primary btn-md hp-block">
            {t('hosted.ownerInvite.back')}
          </Link>
        </section>
      );
    case 'declined':
      return (
        <section className="hp-two-panel-form" role="status" data-state="declined">
          <h1>{t('hosted.ownerInvite.declined')}</h1>
          <Link to="/" className="btn btn-secondary btn-md hp-block">
            {t('hosted.ownerInvite.back')}
          </Link>
        </section>
      );
    case 'exists':
      return (
        <section className="hp-two-panel-form" data-state="exists">
          <p className="hp-setup-lead">{t('hosted.ownerInvite.exists')}</p>
          <SignInToAccept />
        </section>
      );
    case 'signInToContinue':
      return (
        <section className="hp-two-panel-form">
          <h1>{t('hosted.accountantInvite.signInToContinue.title')}</h1>
          {/* MUT-2553: the invitation is used up, so signing in goes to the profile it opened */}
          <SignInToAccept next={`/p/${view.profileId}`} />
        </section>
      );
  }
}

/** The heading: an invitation ("{inviter} invited you to {profile}") or a handover request (MUT-834). */
function invitedLine(t: (key: string, vars?: Record<string, string>) => string, invite: OwnerInviteCheck, profile: string): string {
  const vars = { inviter: invite.inviterName ?? '', profile };
  return t(invite.kind === 'HANDOVER' ? 'hosted.ownerInvite.handoverInvited' : 'hosted.ownerInvite.invited', vars);
}

/** The sign-in round trip comes back here; the token waits in this tab's storage. */
function SignInToAccept({ secondary = false, next = INVITE_PATH }: { secondary?: boolean; next?: string }) {
  const { t } = useLanguage();
  return (
    <Link to="/sign-in" search={{ next }} className={`btn ${secondary ? 'btn-secondary' : 'btn-primary'} btn-md hp-block`}>
      {t('hosted.ownerInvite.signIn')}
    </Link>
  );
}

function SignedOutInvite({ invite, onSignup }: { invite: OwnerInviteCheck; onSignup: () => void }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  return (
    <section className="hp-two-panel-form" data-state="invite">
      <h1>{invitedLine(t, invite, bizName(invitedBusiness(invite)))}</h1>
      <div className="hp-two-panel-actions">
        <SignInToAccept />
        {invite.kind === 'CO_OWNER' && (
          <Button variant="secondary" className="hp-block" onClick={onSignup}>
            {t('hosted.ownerInvite.create')}
          </Button>
        )}
      </div>
    </section>
  );
}

function EndedCard({ ended, inviter }: { ended: boolean; inviter: string | null }) {
  const { t } = useLanguage();
  return (
    <section className="hp-two-panel-ended" role="status" data-state={ended ? 'ended' : 'gone'}>
      <Scene name={ended ? 'link-expired' : 'link-closed'} motion="drop-in" />
      <h1>{t(ended ? 'hosted.ownerInvite.endedTitle' : 'hosted.ownerInvite.goneTitle')}</h1>
      <p className="hp-setup-lead">{inviter ? t('hosted.ownerInvite.askAgain', { inviter }) : t('hosted.ownerInvite.askAgainNoName')}</p>
      <Link to="/" className="btn btn-secondary btn-md hp-block">
        {t('hosted.ownerInvite.back')}
      </Link>
    </section>
  );
}

function MismatchCard({ maskedEmail, email }: { maskedEmail: string; email: string }) {
  const { t } = useLanguage();
  const { signOut, signingOut } = useSignOut({ next: INVITE_PATH });
  return (
    <section className="hp-two-panel-form" data-state="mismatch">
      <h1>{t('hosted.ownerInvite.mismatchTitle')}</h1>
      <p className="hp-setup-lead">{t('hosted.ownerInvite.mismatchBody', { masked: `⁨${maskedEmail}⁩`, email: `⁨${email}⁩` })}</p>
      <div className="hp-two-panel-actions">
        <Button variant="primary" className="hp-block" onClick={() => void signOut()} disabled={signingOut}>
          {t('hosted.ownerInvite.signOut')}
        </Button>
        <Link to="/" className="btn btn-secondary btn-md hp-block">
          {t('hosted.ownerInvite.back')}
        </Link>
      </div>
    </section>
  );
}

/** AC5: the shared profile, active (its URL), in the switcher after the /v1/me re-read. */
function useLandOnProfile() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async (profileId: string) => {
    forgetOwnerInviteForTab();
    await queryClient.invalidateQueries({ queryKey: ME_KEY });
    void navigate({ to: '/p/$profileId', params: { profileId }, replace: true });
  };
}

function AcceptCard({ token, invite, email, onOutcome }: { token: string; invite: OwnerInviteCheck; email: string; onOutcome: (outcome: OwnerInviteOutcome) => void }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const land = useLandOnProfile();
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [failed, setFailed] = useState(false);
  const [inline, setInline] = useState<{ key: string; vars?: Record<string, string> } | null>(null);
  // One key per page visit: a retry after a dropped answer replays the first accept.
  const [acceptKey] = useState(() => crypto.randomUUID());
  const handover = invite.kind === 'HANDOVER';

  async function accept() {
    setBusy('accept');
    setFailed(false);
    setInline(null);
    try {
      const accepted = await api.acceptOwnerInvite(token, acceptKey);
      if (handover) {
        void trackPortal('handover_accepted', {});
        void trackPortal('profile_handed_over', { mode: 'accepted' });
      } else {
        void trackPortal('co_owner_accepted', { via: 'signed_in' });
      }
      await land(accepted.profileId);
    } catch (error) {
      setBusy(null);
      const refusal = acceptRefusal(error);
      if (refusal?.kind === 'outcome') onOutcome(refusal.outcome);
      else if (refusal?.kind === 'inline') setInline(refusal);
      else setFailed(true);
    }
  }

  async function decline() {
    setBusy('decline');
    setFailed(false);
    try {
      await api.declineOwnerInvite(token);
      void trackPortal(handover ? 'handover_declined' : 'co_owner_declined', {});
      forgetOwnerInviteForTab();
      onOutcome({ kind: 'declined' });
    } catch (error) {
      setBusy(null);
      const refusal = acceptRefusal(error);
      if (refusal?.kind === 'outcome') onOutcome(refusal.outcome);
      else setFailed(true);
    }
  }

  return (
    <section className="hp-two-panel-form" data-state="accept">
      <p className="hp-two-panel-eyebrow">{invitedLine(t, invite, bizName(invitedBusiness(invite)))}</p>
      <h1>{t(handover ? 'hosted.ownerInvite.handoverTitle' : 'hosted.ownerInvite.title', { profile: bizName(invitedBusiness(invite)) })}</h1>
      {handover && <p className="hp-setup-lead">{t('hosted.ownerInvite.handoverFact')}</p>}
      <p className="hp-field-hint">{t('hosted.ownerInvite.signedInAs', { email: `⁨${email}⁩` })}</p>
      {inline && (
        <p className="hp-banner" role="status">
          <span>
            {t(inline.key, inline.vars)}{' '}
            {inline.key === 'hosted.ownerInvite.planLimit' && (
              <Link className="hp-link" to="/" search={{ billing: true }}>
                {t('hosted.ownerInvite.plans')}
              </Link>
            )}
          </span>
        </p>
      )}
      {failed && (
        <p className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.ownerInvite.failed')}</span>
        </p>
      )}
      <div className="hp-two-panel-actions">
        <Button variant="primary" className="hp-block" onClick={() => void accept()} disabled={busy !== null} aria-busy={busy === 'accept'}>
          {busy === 'accept' ? t('hosted.ownerInvite.accepting') : t(handover ? 'hosted.ownerInvite.takeOver' : 'hosted.ownerInvite.accept')}
        </Button>
        <Button variant="secondary" className="hp-block" onClick={() => void decline()} disabled={busy !== null} aria-busy={busy === 'decline'}>
          {t('hosted.ownerInvite.decline')}
        </Button>
      </div>
    </section>
  );
}

type Banner = { kind: 'checkFailed' } | { kind: 'rateLimited'; minutes: number } | { kind: 'unreachable' };
type Phase = 'idle' | 'waiting' | 'creating' | 'signingIn';
const POLICY_VARS = { min: NEW_PASSWORD_POLICY.minLength, max: NEW_PASSWORD_POLICY.maxLength };

/**
 * Create an account from the invitation (MUT-1098 signup): the address is the invitation's (shown masked, fixed), a
 * name, a password, the terms the check named, the bot check; then POST /v1/sessions and the shared profile. Accepting
 * needs no plan (Basel, 2026-12-03); the account gets the same trial as any signup (Q3).
 */
function SignupForm({ token, invite, onBack, onOutcome }: { token: string; invite: OwnerInviteCheck; onBack: () => void; onOutcome: (outcome: OwnerInviteOutcome) => void }) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const tp = useTp();
  const ids = useId();
  const queryClient = useQueryClient();
  const adoptAccountLocale = useAdoptAccountLocale();
  const land = useLandOnProfile();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<'password' | 'terms' | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [terms, setTerms] = useState<{ version: string; changed: boolean }>({ version: invite.termsVersion, changed: false });
  const waiting = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const door = useNewAccountDoor();
  const [refused, setRefused] = useState<ProofRefusal | null>(null);

  const { containerRef, token: checkToken, status, reset, retry } = useTurnstile({
    action: 'signup',
    language,
    onToken: (fresh) => {
      if (!waiting.current) return;
      waiting.current = false;
      void create(fresh);
    },
  });

  async function signIn(email: string, profileId: string) {
    setPhase('signingIn');
    try {
      const me = door.proof ? await signInWithProof(door.proof) : await api.signIn({ email, password });
      dropNewAccountProof();
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'ownerInvite' });
      queryClient.setQueryData(ME_KEY, me);
      adoptAccountLocale(me.user.locale);
      await land(profileId);
    } catch {
      // The account exists now: never a second signup
      forgetOwnerInviteForTab();
      onOutcome({ kind: 'signInToContinue', profileId });
    }
  }

  async function create(turnstileToken: string) {
    setPhase('creating');
    try {
      const displayName = name.trim();
      const created = await api.signupFromOwnerInvite({
        token,
        ...(door.proof ? { idToken: door.proof } : { password }),
        turnstileToken,
        termsLocale: termsLanguageOf(language),
        clientRelease: TERMS_CLIENT_RELEASE,
        timezone: browserTimezone(),
        acceptedTermsVersion: terms.version,
        ...(displayName ? { displayName } : {}),
      });
      void trackPortal('co_owner_accepted', { via: 'signup' });
      await signIn(created.email, created.profileId);
    } catch (error) {
      reset();
      setPhase('idle');
      const refusal = door.proof ? proofRefusalOf(error) : null;
      if (refusal) {
        door.drop();
        return setRefused(refusal);
      }
      const failure = ownerSignupFailure(error);
      if (failure.kind === 'outcome') return onOutcome(failure.outcome);
      if (failure.kind === 'termsStale') {
        setTerms((current) => ({ version: failure.current ?? current.version, changed: true }));
        setAgreed(false);
        setProblem('terms');
        return;
      }
      if (failure.kind === 'password') {
        setProblem('password');
        passwordRef.current?.focus();
        return;
      }
      setBanner(failure.kind === 'rateLimited' ? failure : failure.kind === 'checkFailed' ? { kind: 'checkFailed' } : { kind: 'unreachable' });
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (phase !== 'idle') return;
    if (!door.proof && passwordProblem(password)) {
      setProblem('password');
      passwordRef.current?.focus();
      return;
    }
    if (!agreed) return setProblem('terms');
    setProblem(null);
    setBanner(null);
    if (checkToken) return void create(checkToken);
    if (status === 'failed') return setBanner({ kind: 'checkFailed' });
    waiting.current = true;
    setPhase('waiting');
  }

  const busy = phase !== 'idle' && !(phase === 'waiting' && status === 'failed');
  const termsLink = termsHref(language, terms.version);
  if (door.barmajiyatOnly && !door.proof) {
    return (
      <section className="hp-two-panel-form" data-state="signup">
        <h1>{t('hosted.ownerInvite.create')}</h1>
        <div className="hp-field">
          <label htmlFor={`${ids}-email`}>{t('hosted.accountantInvite.signup.email')}</label>
          <div className="hp-locked-field">
            <LockIcon className="hp-banner-icon" />
            <input id={`${ids}-email`} className="input hp-ltr-input" dir="ltr" readOnly value={invite.maskedEmail} />
          </div>
        </div>
        <BarmajiyatSignUp next={INVITE_PATH} refusal={refused} />
        <Button type="button" variant="ghost" onClick={onBack}>
          {t('hosted.accountantInvite.signup.back')}
        </Button>
      </section>
    );
  }
  return (
    <form className="hp-two-panel-form" noValidate onSubmit={onSubmit} data-state="signup">
      <p className="hp-two-panel-eyebrow">{invitedLine(t, invite, bizName(invitedBusiness(invite)))}</p>
      <h1>{t('hosted.ownerInvite.create')}</h1>
      {banner && (
        <p className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{banner.kind === 'rateLimited' ? tp('hosted.auth.rateLimited', banner.minutes) : banner.kind === 'checkFailed' ? t('hosted.accountantInvite.signup.checkFailed') : t('hosted.ownerInvite.failed')}</span>
        </p>
      )}
      <div className="hp-field">
        <label htmlFor={`${ids}-email`}>{t('hosted.accountantInvite.signup.email')}</label>
        <div className="hp-locked-field">
          <LockIcon className="hp-banner-icon" />
          <input id={`${ids}-email`} className="input hp-ltr-input" dir="ltr" readOnly value={invite.maskedEmail} />
        </div>
      </div>
      <div className="hp-field">
        <label htmlFor={`${ids}-name`}>{t('hosted.ownerInvite.nameLabel')}</label>
        <input id={`${ids}-name`} className="input" dir="auto" autoComplete="name" maxLength={NAME_MAX_LENGTH} readOnly={busy} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {!door.proof && (
      <div className="hp-field">
        <label htmlFor={`${ids}-password`}>{t('hosted.ownerInvite.passwordLabel')}</label>
        <input
          ref={passwordRef}
          id={`${ids}-password`}
          className={`input hp-ltr-input ${problem === 'password' ? 'input-error' : ''}`}
          type="password"
          autoComplete="new-password"
          dir="ltr"
          readOnly={busy}
          value={password}
          aria-invalid={problem === 'password'}
          aria-describedby={`${ids}-rule`}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p className={problem === 'password' ? 'hp-field-error' : 'hp-field-hint'} id={`${ids}-rule`}>
          {t('hosted.setup.rule', POLICY_VARS)}
        </p>
      </div>
      )}
      <div className="hp-field">
        <label className="hp-check-row">
          <input type="checkbox" checked={agreed} disabled={busy} aria-invalid={problem === 'terms'} onChange={(e) => setAgreed(e.target.checked)} />
          <span>
            {t('hosted.setup.terms.agree')}{' '}
            {termsLink ? (
              <a href={termsLink} target="_blank" rel="noopener">
                {t('hosted.setup.terms.link')}
              </a>
            ) : (
              t('hosted.setup.terms.link')
            )}
            <TermsEnglishNote />
          </span>
        </label>
        {problem === 'terms' && <p className="hp-field-error">{t(terms.changed ? 'hosted.accountantInvite.signup.termsChanged' : 'hosted.setup.terms.required')}</p>}
      </div>
      <TurnstileWidget containerRef={containerRef} status={status} onRetry={retry} id={`${ids}-check`} />
      <Button type="submit" variant="primary" className="hp-block" disabled={busy} aria-busy={busy}>
        {t(phase === 'creating' || phase === 'waiting' ? 'hosted.accountantInvite.signup.creating' : phase === 'signingIn' ? 'hosted.accountantInvite.signup.signingIn' : 'hosted.ownerInvite.createJoin')}
      </Button>
      <Button type="button" variant="ghost" onClick={onBack} disabled={busy}>
        {t('hosted.accountantInvite.signup.back')}
      </Button>
    </form>
  );
}
