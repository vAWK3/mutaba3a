import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { api, type FirmInvitationCheck, type FirmRole, type Me } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { trackOfficeMemberJoined } from '../../analytics/clientManagerAnalytics';
import { ErrorIcon, LockIcon } from '../../../components/icons/generated';
import { Scene } from '../../components/Scene';
import { TermsEnglishNote } from '../../components/TermsEnglishNote';
import { TwoPanelLayout } from '../../components/TwoPanelLayout';
import { browserTimezone } from '../../format/timezones';
import { useAdoptAccountLocale } from '../../i18n/HostedLanguageProvider';
import { ME_KEY, meQuery } from '../../session/me';
import { useOwesBarmajiyat } from '../auth/identity/doorProblem';
import { BarmajiyatDoorPage } from '../auth/identity/BarmajiyatDoorPage';
import { useSignOut } from '../../session/useSignOut';
import { TERMS_CLIENT_RELEASE, termsHref, termsLanguageOf } from '../../terms';
import { BarmajiyatSignUp } from '../auth/identity/newAccount';
import { dropNewAccountProof, proofRefusalOf, signInWithProof, useNewAccountDoor, type ProofRefusal } from '../auth/identity/newAccountProof';
import { NEW_PASSWORD_POLICY, passwordProblem, tokenFromHash } from '../auth/setupLink';
import {
  daysToAccept,
  forgetInviteForTab,
  inviteForTab,
  inviteOutcome,
  landingPath,
  redeemFailure,
  rememberInviteForTab,
  type DeadState,
  type FirmInviteOutcome,
} from './firmInviteState';
import { useShownName } from '../../data/businessName';

/**
 * `/firm-invite#<token>` (MUT-1130, MUT-306's mail link; ux §3.1): "Join {firm}?" as a full page before the app. Public,
 * and works signed in too. The token is read from the fragment and stripped at once (as /setup), kept for this tab so it
 * survives the sign-in round trip.
 *
 * - New address: set a password (POST /v1/invitations/redeem), sign in, then the page below.
 * - Existing account: sign in, then the page below.
 * - Signed in: Join / Not now / Decline. Join lands in the firm, a submitter on Expenses (DR2). Not now keeps the
 *   invitation (the profile switcher shows it as Invited and reopens this page with `?id=`); Decline ends it.
 * - A link that can't be used says why: expired, used or withdrawn (410 SETUP_LINK_UNUSABLE).
 * A signed-in person who reaches the page from the switcher has no token: the invitation comes from GET /v1/me.
 */
const INVITE_PATH = '/firm-invite';
const NAME_MAX_LENGTH = 200;
const POLICY_VARS = { min: NEW_PASSWORD_POLICY.minLength, max: NEW_PASSWORD_POLICY.maxLength };

/** What the page needs to show, from the check (a token) or from /v1/me (the switcher). */
interface Shown {
  invitationId: string;
  firm: string;
  role: FirmRole;
  inviter: string | null;
  expiresAt: string;
}

export function JoinFirmPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const incoming = tokenFromHash(location.hash);
  const owesBarmajiyat = useOwesBarmajiyat();
  const [token, setToken] = useState(() => incoming ?? inviteForTab());
  if (incoming && incoming !== token) setToken(incoming);

  useEffect(() => {
    if (!location.hash) return;
    if (incoming) rememberInviteForTab(incoming);
    void navigate({ to: INVITE_PATH, replace: true });
  }, [location.hash, incoming, navigate]);

  const id = useLocation({ select: (l) => (l.search as Record<string, unknown>).id });
  // Signed in without a Barmajiyat account: that first, then back here (the invitation is kept for this tab).
  if (owesBarmajiyat) return <BarmajiyatDoorPage />;
  return <Frame>{token ? <FromToken key={token} token={token} /> : <FromMe invitationId={typeof id === 'string' ? id : null} />}</Frame>;
}

function Frame({ children }: { children: ReactNode }) {
  return <TwoPanelLayout context={null}>{children}</TwoPanelLayout>;
}

function Checking() {
  const { t } = useLanguage();
  return (
    <div className="loading loading--section" role="status" aria-label={t('hosted.firmInvite.checking')}>
      <BrandLoader size={40} />
    </div>
  );
}

// ---- A link from the mail ----------------------------------------------------------------------------------------

function FromToken({ token }: { token: string }) {
  const bizName = useShownName();
  const me = useQuery(meQuery);
  const check = useQuery({
    queryKey: ['firmInvite', 'check', token],
    queryFn: ({ signal }) => api.checkFirmInvitation(token, signal),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const [outcome, setOutcome] = useState<FirmInviteOutcome | null>(null);
  const [existing, setExisting] = useState(false);
  const [created, setCreated] = useState(false);

  const signedIn = me.isPending ? null : Boolean(me.data);
  if (outcome) return <Refused outcome={outcome} onRetry={() => setOutcome(null)} />;
  if (check.isError) return <Refused outcome={inviteOutcome(check.error) ?? { kind: 'unreachable' }} onRetry={() => void check.refetch()} />;
  if (check.isPending || signedIn === null) return <Checking />;

  const invite = check.data;
  const shown: Shown = { invitationId: invite.invitationId, firm: bizName({ name: invite.firmName, names: invite.firmNames }), role: invite.role, inviter: invite.inviterName, expiresAt: invite.expiresAt };
  if (signedIn) return <JoinCard shown={shown} onOutcome={setOutcome} />;
  if (created) return <SignInFirst shown={shown} next={`${INVITE_PATH}?id=${shown.invitationId}`} />;
  if (invite.account === 'new' && !existing) return <NewAccount invite={invite} token={token} shown={shown} onExisting={() => setExisting(true)} onCreated={() => { forgetInviteForTab(); setCreated(true); }} onOutcome={setOutcome} />;
  return <SignInFirst shown={shown} />;
}

function Heading({ shown }: { shown: Shown }) {
  const { t } = useLanguage();
  return (
    <>
      <h1>{t('hosted.firmInvite.title', { firm: shown.firm })}</h1>
      <p className="hp-setup-lead">
        {shown.inviter
          ? t('hosted.firmInvite.line', { role: t(`hosted.members.firmRole.${shown.role}`), name: shown.inviter })
          : t('hosted.firmInvite.lineNoName', { role: t(`hosted.members.firmRole.${shown.role}`) })}
      </p>
    </>
  );
}

/** An address that has an account: sign in, and the round trip comes back here with the token waiting in this tab. */
function SignInFirst({ shown, next = INVITE_PATH }: { shown: Shown; next?: string }) {
  const { t } = useLanguage();
  return (
    <section className="hp-two-panel-form">
      <Heading shown={shown} />
      <div className="hp-two-panel-actions">
        <Link to="/sign-in" search={{ next }} className="btn btn-primary btn-md hp-block">
          {t('hosted.firmInvite.signIn')}
        </Link>
      </div>
    </section>
  );
}

// ---- A new address: set a password ------------------------------------------------------------------------------

function NewAccount({ invite, token, shown, onExisting, onCreated, onOutcome }: { invite: FirmInvitationCheck; token: string; shown: Shown; onExisting: () => void; onCreated: () => void; onOutcome: (outcome: FirmInviteOutcome) => void }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const ids = useId();
  const queryClient = useQueryClient();
  const adoptAccountLocale = useAdoptAccountLocale();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<'password' | 'terms' | null>(null);
  const [banner, setBanner] = useState<{ minutes?: number } | null>(null);
  const [terms, setTerms] = useState<{ version: string; changed: boolean }>({ version: invite.termsVersion, changed: false });
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const door = useNewAccountDoor();
  const [refused, setRefused] = useState<ProofRefusal | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!door.proof && passwordProblem(password)) {
      setProblem('password');
      passwordRef.current?.focus();
      return;
    }
    if (!agreed) return setProblem('terms');
    setProblem(null);
    setBanner(null);
    setBusy(true);
    try {
      const displayName = name.trim();
      const created = await api.redeemFirmInvitation({
        token,
        ...(door.proof ? { idToken: door.proof } : { password }),
        termsLocale: termsLanguageOf(language),
        clientRelease: TERMS_CLIENT_RELEASE,
        timezone: browserTimezone(),
        acceptedTermsVersion: terms.version,
        ...(displayName ? { displayName } : {}),
      });
      let me;
      try {
        me = door.proof ? await signInWithProof(door.proof) : await api.signIn({ email: created.email, password });
        dropNewAccountProof();
      } catch {
        // MUT-2553: the link is used up once the account exists; sign in, and the invitation waits under /v1/me.
        return onCreated();
      }
      // Whatever another person's session left is dropped; /v1/me is replaced in place so this page's own reading of it updates
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'firmInvite' && query.queryKey[0] !== ME_KEY[0] });
      queryClient.setQueryData(ME_KEY, me);
      adoptAccountLocale(me.user.locale);
    } catch (error) {
      setBusy(false);
      const refusal = door.proof ? proofRefusalOf(error) : null;
      if (refusal) {
        door.drop();
        return setRefused(refusal);
      }
      const failure = redeemFailure(error);
      if (failure.kind === 'outcome') return onOutcome(failure.outcome);
      if (failure.kind === 'accountExists') return onExisting();
      if (failure.kind === 'termsStale') {
        setTerms((current) => ({ version: failure.current ?? current.version, changed: true }));
        setAgreed(false);
        return setProblem('terms');
      }
      if (failure.kind === 'password') {
        setProblem('password');
        return passwordRef.current?.focus();
      }
      setBanner(failure.kind === 'rateLimited' ? { minutes: failure.minutes } : {});
    }
  }

  const termsLink = termsHref(language, terms.version);
  if (door.pending) return <Checking />;
  if (door.barmajiyatOnly && !door.proof) {
    return (
      <section className="hp-two-panel-form">
        <Heading shown={shown} />
        <div className="hp-field">
          <label htmlFor={`${ids}-email`}>{t('hosted.members.email')}</label>
          <div className="hp-locked-field">
            <LockIcon className="hp-banner-icon" />
            <input id={`${ids}-email`} className="input hp-ltr-input" dir="ltr" readOnly value={invite.maskedEmail} />
          </div>
        </div>
        <BarmajiyatSignUp next={INVITE_PATH} refusal={refused} />
      </section>
    );
  }
  return (
    <form className="hp-two-panel-form" noValidate onSubmit={(event) => void onSubmit(event)}>
      <Heading shown={shown} />
      {banner && (
        <p className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{banner.minutes ? tp('hosted.auth.rateLimited', banner.minutes) : t('hosted.members.failed')}</span>
        </p>
      )}
      <div className="hp-field">
        <label htmlFor={`${ids}-email`}>{t('hosted.members.email')}</label>
        <div className="hp-locked-field">
          <LockIcon className="hp-banner-icon" />
          <input id={`${ids}-email`} className="input hp-ltr-input" dir="ltr" readOnly value={invite.maskedEmail} />
        </div>
      </div>
      <div className="hp-field">
        <label htmlFor={`${ids}-name`}>{t('hosted.firmInvite.name')}</label>
        <input id={`${ids}-name`} className="input" dir="auto" autoComplete="name" maxLength={NAME_MAX_LENGTH} readOnly={busy} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {!door.proof && (
      <div className="hp-field">
        <label htmlFor={`${ids}-password`}>{t('hosted.firmInvite.password')}</label>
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
      <Button type="submit" variant="primary" className="hp-block" disabled={busy} aria-busy={busy}>
        {t('hosted.firmInvite.continue')}
      </Button>
    </form>
  );
}

// ---- The invitation of someone who is signed in -----------------------------------------------------------------

function FromMe({ invitationId }: { invitationId: string | null }) {
  const bizName = useShownName();
  const navigate = useNavigate();
  const me = useQuery(meQuery);
  const [outcome, setOutcome] = useState<FirmInviteOutcome | null>(null);
  const invitation = me.data?.invitations?.find((item) => item.id === invitationId) ?? (invitationId ? undefined : me.data?.invitations?.[0]);
  const gone = Boolean(me.data) && !invitation;
  useEffect(() => {
    if (me.isError || (gone && !outcome)) void navigate({ to: '/', replace: true });
  }, [me.isError, gone, outcome, navigate]);

  if (outcome) return <Refused outcome={outcome} onRetry={() => setOutcome(null)} />;
  if (!invitation) return <Checking />;
  const shown: Shown = { invitationId: invitation.id, firm: bizName({ name: invitation.firmName, names: invitation.firmNames }), role: invitation.role, inviter: invitation.invitedByName, expiresAt: invitation.expiresAt };
  return <JoinCard shown={shown} onOutcome={setOutcome} />;
}

function JoinCard({ shown, onOutcome }: { shown: Shown; onOutcome: (outcome: FirmInviteOutcome) => void }) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<'join' | 'decline' | null>(null);
  const [failed, setFailed] = useState(false);

  function refused(error: unknown) {
    setBusy(null);
    const outcome = inviteOutcome(error);
    if (outcome && outcome.kind !== 'unreachable') onOutcome(outcome.kind === 'full' ? { kind: 'full', firm: shown.firm, inviter: shown.inviter } : outcome);
    else setFailed(true);
  }

  async function join() {
    setBusy('join');
    setFailed(false);
    try {
      const accepted = await api.acceptFirmInvitation(shown.invitationId);
      forgetInviteForTab();
      void trackPortal('invite_accepted', { days_to_accept: daysToAccept(shown.expiresAt, Date.now()) });
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
      const joined = queryClient.getQueryData<Me>(ME_KEY)?.profiles.find((p) => p.id === accepted.profileId);
      if (joined?.accountantOffice === true) trackOfficeMemberJoined(accepted.role.toLowerCase());
      void navigate({ to: landingPath(accepted.profileId, accepted.role as FirmRole), replace: true });
    } catch (error) {
      refused(error);
    }
  }

  async function decline() {
    setBusy('decline');
    setFailed(false);
    try {
      await api.declineFirmInvitation(shown.invitationId);
      forgetInviteForTab();
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
      void navigate({ to: '/', replace: true });
    } catch (error) {
      refused(error);
    }
  }

  return (
    <section className="hp-two-panel-form" data-testid="join-firm">
      <Heading shown={shown} />
      {failed && (
        <p className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.members.failed')}</span>
        </p>
      )}
      <div className="hp-two-panel-actions">
        <Button variant="primary" className="hp-block" onClick={() => void join()} isLoading={busy === 'join'} keepLabelWhileLoading disabled={busy !== null}>
          {t('hosted.firmInvite.join')}
        </Button>
        <Link to="/" className="btn btn-secondary btn-md hp-block" onClick={forgetInviteForTab}>
          {t('hosted.firmInvite.notNow')}
        </Link>
        <Button variant="ghost" onClick={() => void decline()} isLoading={busy === 'decline'} keepLabelWhileLoading disabled={busy !== null}>
          {t('hosted.firmInvite.decline')}
        </Button>
      </div>
    </section>
  );
}

// ---- What can't be used -----------------------------------------------------------------------------------------

const DEAD_KEY: Record<DeadState, string> = { expired: 'expired', used: 'used', revoked: 'revoked', invalid: 'invalid' };

/** MUT-2553: an invitation that can't be used still leads somewhere. */
function HomeButton() {
  const { t } = useLanguage();
  return (
    <Link to="/" className="btn btn-secondary btn-md hp-block" onClick={forgetInviteForTab}>
      {t('hosted.ownerInvite.back')}
    </Link>
  );
}

function Refused({ outcome, onRetry }: { outcome: FirmInviteOutcome; onRetry: () => void }) {
  const { t } = useLanguage();
  const tp = useTp();
  const { signOut, signingOut } = useSignOut({ next: INVITE_PATH });
  if (outcome.kind === 'gone') {
    return (
      <section className="hp-two-panel-ended" role="status" data-state={outcome.state}>
        <Scene name="link-closed" motion="drop-in" />
        <h1>{t(`hosted.firmInvite.gone.${DEAD_KEY[outcome.state]}`)}</h1>
        <HomeButton />
      </section>
    );
  }
  if (outcome.kind === 'wrongEmail') {
    return (
      <section className="hp-two-panel-form" data-state="wrong-email">
        <h1>{t('hosted.firmInvite.wrongEmail', { masked: `⁨${outcome.maskedEmail}⁩` })}</h1>
        <Button variant="primary" className="hp-block" onClick={() => void signOut()} disabled={signingOut}>
          {t('hosted.firmInvite.signOut')}
        </Button>
      </section>
    );
  }
  if (outcome.kind === 'full') {
    return (
      <section className="hp-two-panel-ended" role="alert" data-state="full">
        <h1>{outcome.inviter ? t('hosted.firmInvite.full', { firm: outcome.firm ?? '', name: outcome.inviter }) : t('hosted.firmInvite.fullNoName', { firm: outcome.firm ?? '' })}</h1>
        <HomeButton />
      </section>
    );
  }
  return (
    <section role="alert" className="hp-two-panel-form">
      <p className="hp-banner hp-banner-error">
        <ErrorIcon className="hp-banner-icon" />
        <span>{outcome.minutes ? tp('hosted.auth.rateLimited', outcome.minutes) : t('hosted.members.failed')}</span>
      </p>
      <Button variant="secondary" onClick={onRetry}>
        {t('hosted.shareLink.retryButton')}
      </Button>
    </section>
  );
}
