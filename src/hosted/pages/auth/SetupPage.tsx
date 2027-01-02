import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { Button } from '../../../components/ui/Button';
import { api, ApiError, retryMinutes, type HostedProfile, type Me, type SetupLinkCheck, type SetupLinkRefusal, type TwoFactorChallenge } from '../../api/client';
import { trackPartnerSignupAttributed } from '../../analytics/portalAnalytics';
import { ErrorIcon } from '../../../components/icons/generated';
import { DEFAULT_HOSTED_CURRENCY } from '../../format/currencies';
import { browserTimezone } from '../../format/timezones';
import { passkeyOfferable } from '../../data/passkeyPrompt';
import { passkeysToReview } from '../../passkeys/review';
import { passkeySupport } from '../../passkeys/webauthn';
import { CLOSED_DOORS, selfServiceQuery } from '../../session/selfServiceDoors';
import { useAdoptAccountLocale } from '../../i18n/HostedLanguageProvider';
import { ME_KEY, ME_TIMEOUT_MS } from '../../session/me';
import { TERMS_CLIENT_RELEASE, termsHref, termsLanguageOf } from '../../terms';
import { TermsEnglishNote } from '../../components/TermsEnglishNote';
import { AuthLayout } from './AuthLayout';
import { CheckingSession } from './BootScreens';
import { UnderReviewNotice } from './UnderReviewNotice';
import { SetupPasskeyStep, type SetupLinkKind } from './SetupPasskeyStep';
import { SignupChoiceStep } from './SignupChoiceStep';
import { SignupMarketingStep } from './SignupMarketingStep';
import { SignupBusinessStep } from './SignupBusinessStep';
import { SignupCategoriesStep } from './SignupCategoriesStep';
import { SignupScanTour } from './SignupScanTour';
import { SignupAiStep } from './SignupAiStep';
import { aiStepDue, nextScanStage, pathStartFor, type PathStage, type SignupChoice } from './signupPath';
import { NEW_PASSWORD_POLICY, answerWasLost, passwordProblem, redeemFailure, tokenFromHash, type PasswordProblem } from './setupLink';
import { forgetSetupToken, keepSetupToken, keptSetupToken } from './identity/keptForTab';
import { BarmajiyatSignUp } from './identity/newAccount';
import { dropNewAccountProof, proofRefusalOf, signInWithProof, useNewAccountDoor, type ProofRefusal } from './identity/newAccountProof';
import { TwoFactorFields } from '../../twoFactor/TwoFactorFields';
import { HandoverClaimedMotion } from '../../components/HandoverClaimedMotion';
import { ClaimCodeStep, ClaimContextLine, ClaimDeadEnd, ClaimStepCount } from './ClaimCodeStep';
import { claimMarketingStart, claimNext, isClaimRefusal, type ClaimContext } from './claimStep';
import { TwoFactorStep } from '../../twoFactor/TwoFactorStep';
import { answerOf, EMPTY_TWO_FACTOR_INPUT, endsTheTry, twoFactorChallengeOf, twoFactorFailure, type TwoFactorAnswer, type TwoFactorFailure } from '../../twoFactor/twoFactor';

/**
 * `/setup#<token>` (MUT-236, mut-236-setup-page.md): the page a setup link opens
 * (ADR-088): the operator's SETUP and RESET links, and since MUT-366/368 the
 * mailed SIGNUP and recovery links. It reads the token from the fragment and
 * removes it from the address bar at once, checks the link before showing
 * anything, sets the password, then signs in through the one sign-in route.
 * A SIGNUP link also takes the new account's name, currency and time zone; an
 * account the operator must review first shows the under-review screen instead
 * of signing in (MUT-367). A link that can't be used says so, and offers a new
 * one where the server can mail it. Once signed in, a device that can make a
 * passkey is offered one before Home (MUT-619, SetupPasskeyStep).
 *
 * MUT-710 (D11): when the person has two-step sign-in on, every link asks for the second step too, beside the new
 * password and sent with it; the sign-in after it asks again, as any sign-in does.
 *
 * MUT-769 (DR-1, DR-7): a link an accountant's customer was sent (the check answers `claim`) first names who set the
 * account up and for which business and asks for the code the accountant said (`ClaimCodeStep`), then the password
 * (the code goes with it), then the passkey nudge under the `handover-claimed` moment, then the card when one is due
 * (the customer's own Checkout, Billing › Subscribe on the business profile), then the app. A locked code or a dead
 * accountant's link sends the customer back to the accountant, never to recovery (B7). Operator links are unchanged.
 */

const SETUP_CHECK_KEY = ['setup-link-check'] as const;
const SETUP_TWO_FACTOR_KEY = ['setup-link-two-factor'] as const;
const POLICY_VARS = { min: NEW_PASSWORD_POLICY.minLength, max: NEW_PASSWORD_POLICY.maxLength };

type Refusal = SetupLinkRefusal | 'missing';
type Purpose = Extract<SetupLinkCheck, { state: 'valid' }>['purpose'];
/** Where the page ends when it doesn't land on Home. `purpose`: what a dead link was for, when known (MUT-368 D2). */
type Outcome = { kind: 'refused'; state: Refusal; purpose?: Purpose; provisioned?: boolean } | { kind: 'usedAfterRetry' } | { kind: 'saved' } | { kind: 'underReview' };

/** Every setup request gives up when sign-in's session check does (MUT-207 DR6), so a lost answer surfaces as one. */
const requestTimeout = () => AbortSignal.timeout(ME_TIMEOUT_MS);

export function SetupPage() {
  const location = useLocation();
  const navigate = useNavigate();
  // Kept in state: the strip below empties the hash, and the token must outlive it.
  const incoming = tokenFromHash(location.hash);
  // MUT-2600: back from the Barmajiyat page the address bar has no token; this tab kept it.
  const [token, setToken] = useState(() => incoming ?? keptSetupToken());
  // A newer link pasted into this tab changes only the fragment, so the page doesn't reload: adopt it.
  if (incoming && incoming !== token) setToken(incoming);

  useEffect(() => {
    // `replace` is history.replaceState: the token stays in no history entry (MUT-235 review A5).
    if (location.hash) void navigate({ to: '/setup', replace: true });
  }, [location.hash, navigate]);

  if (!token) return <SetupNotice outcome={{ kind: 'refused', state: 'missing' }} />;
  return <SetupLink key={token} token={token} />;
}

function SetupLink({ token }: { token: string }) {
  const t = useT();
  const adoptAccountLocale = useAdoptAccountLocale();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const check = useQuery({
    queryKey: [...SETUP_CHECK_KEY, token],
    queryFn: ({ signal }) => api.checkSetupLink(token, AbortSignal.any([signal, requestTimeout()])),
    // Asked once per page (eng review A1): after a redeem the same link answers "used".
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const link = check.data?.state === 'valid' ? check.data : null;
  const door = useNewAccountDoor();
  /** MUT-2600: why the Barmajiyat account just used was refused, shown above "Continue with Barmajiyat". */
  const [refused, setRefused] = useState<ProofRefusal | null>(null);

  // Before the form's first paint, so it never shows a frame in the wrong language (MUT-209)
  useLayoutEffect(() => {
    if (link) adoptAccountLocale(link.locale);
  }, [link, adoptAccountLocale]);

  if (outcome) return <SetupNotice outcome={outcome} />;
  if (check.isPending) return <CheckingSession label={t('hosted.setup.checking')} />;
  if (check.error) return <CheckFailed error={check.error} onRetry={() => void check.refetch()} retrying={check.isFetching} />;
  if (!link) {
    const dead = check.data.state === 'valid' ? null : check.data;
    return (
      <SetupNotice
        outcome={{ kind: 'refused', state: dead?.state ?? 'invalid', ...(dead?.purpose ? { purpose: dead.purpose } : {}), ...(dead?.provisioned ? { provisioned: true } : {}) }}
      />
    );
  }
  const form: Omit<SetupFormProps, 'claim' | 'choice'> = { token, email: link.email, purpose: link.purpose, termsVersion: link.termsVersion, twoFactor: Boolean(link.twoFactor), onOutcome: setOutcome, wantedPlan: link.wantedPlan ?? null, termsAccepted: link.purpose === 'SIGNUP' && !link.claim && link.termsAccepted === true };
  // MUT-2598/2600: the server takes no password here. A mailed sign-up link starts again through Barmajiyat.
  if (link.barmajiyat && (link.purpose === 'SIGNUP' || !door.proof)) {
    return (
      <SetupLayout>
        <section className="hp-card hp-signin-card">
          <h1>{t('hosted.setup.title.signup')}</h1>
          <p className="hp-setup-lead" dir="ltr">
            {link.email}
          </p>
          {link.purpose === 'SIGNUP' ? <BarmajiyatSignUp /> : <BarmajiyatSignUp next="/setup" refusal={refused} onLeave={() => keepSetupToken(token!)} />}
        </section>
      </SetupLayout>
    );
  }
  if (link.barmajiyat) {
    const onProofRefused = (refusal: ProofRefusal) => {
      setRefused(refusal);
      door.drop();
    };
    Object.assign(form, { proof: door.proof, onProofRefused });
  }
  if (link.claim) return <ClaimSetup claim={link.claim} form={form} />;
  if (link.purpose === 'SIGNUP') return <SignupFlow form={form} />;
  return <SetupForm {...form} />;
}

/** MUT-788: a signup link opens on the choice ("What will you track?"); the password comes after it. */
function SignupFlow({ form }: { form: Omit<SetupFormProps, 'choice'> }) {
  const [choice, setChoice] = useState<SignupChoice | null>(null);
  if (choice === null) {
    return (
      <SetupLayout>
        <SignupChoiceStep onChoose={setChoice} />
      </SetupLayout>
    );
  }
  return <SetupForm {...form} choice={choice} />;
}

/** MUT-769: the code first, then the password with it. A code that locks (now or at the redeem) ends on the locked screen. */
function ClaimSetup({ claim, form }: { claim: ClaimContext; form: Omit<SetupFormProps, 'claim'> }) {
  /** The checked code, and what is on record about marketing email (MUT-2337; undefined: no box, nothing sent). */
  const [verified, setVerified] = useState<{ code: string; marketingEmail?: boolean | null | undefined } | null>(null);
  const [locked, setLocked] = useState(claim.codeLocked);
  if (locked) {
    return (
      <SetupLayout>
        <ClaimDeadEnd kind="locked" />
      </SetupLayout>
    );
  }
  if (verified === null) {
    return (
      <SetupLayout>
        <ClaimCodeStep token={form.token} claim={claim} onVerified={(code, marketingEmail) => setVerified({ code, marketingEmail })} onLocked={() => setLocked(true)} />
      </SetupLayout>
    );
  }
  return <SetupForm {...form} claim={{ ...verified, context: claim, onCodeRefused: (nowLocked) => (nowLocked ? setLocked(true) : setVerified(null)) }} />;
}

function SetupLayout({ children }: { children: ReactNode }) {
  return <AuthLayout>{children}</AuthLayout>;
}

function SignInLink() {
  const t = useT();
  return (
    <Link to="/sign-in" className="btn btn-primary btn-md hp-block">
      {t('hosted.setup.toSignIn')}
    </Link>
  );
}

/** Where a new link for a dead one comes from (MUT-368 D2): signup for a SIGNUP link, recovery for the others. */
function newLinkRoute(purpose: Purpose | undefined, doors: { signup: boolean; recovery: boolean }): '/signup' | '/recover' | null {
  if (purpose === 'SIGNUP') return doors.signup ? '/signup' : null;
  if (purpose === 'SETUP' || purpose === 'RESET') return doors.recovery ? '/recover' : null;
  return null;
}

function SetupNotice({ outcome }: { outcome: Outcome }) {
  const t = useT();
  const navigate = useNavigate();
  const doorsQuery = useQuery(selfServiceQuery);
  const doors = doorsQuery.data ?? CLOSED_DOORS;
  // A dead link that could offer a new one waits for the server's doors, so it never shows the operator's words first.
  if (outcome.kind === 'refused' && outcome.purpose && doorsQuery.isPending) return <CheckingSession label={t('hosted.setup.checking')} />;
  if (outcome.kind === 'underReview') return <UnderReviewNotice onLeave={() => void navigate({ to: '/sign-in', replace: true })} />;
  // MUT-769: a dead accountant's link: ask him (recovery mails nothing for an unclaimed provisioned account, B7).
  if (outcome.kind === 'refused' && outcome.provisioned && outcome.state !== 'used') {
    return (
      <SetupLayout>
        <ClaimDeadEnd kind="dead" />
      </SetupLayout>
    );
  }
  const key = outcome.kind === 'refused' ? `hosted.setup.refused.${outcome.state}` : `hosted.setup.${outcome.kind}`;
  const offersSignIn = outcome.kind !== 'refused' || outcome.state === 'used';
  // A dead link the person can replace themselves says so, without "ask the person who set up your account".
  const sendNew = outcome.kind === 'refused' && outcome.state !== 'invalid' && outcome.state !== 'missing' ? newLinkRoute(outcome.purpose, doors) : null;
  return (
    <SetupLayout>
      <section className="hp-card hp-signin-card">
        <h1>{t(`${key}.title`)}</h1>
        <p className="hp-setup-lead">{t(sendNew ? `${key}.bodySelf` : `${key}.body`)}</p>
        {offersSignIn && <SignInLink />}
        {sendNew && (
          <Link to={sendNew} className={`btn ${offersSignIn ? 'btn-secondary' : 'btn-primary'} btn-md hp-block`}>
            {t('hosted.setup.sendNew')}
          </Link>
        )}
      </section>
    </SetupLayout>
  );
}

/** The check got no usable answer: a malformed token reads as a link that doesn't work; a limit or an outage offers Try again. */
function CheckFailed({ error, onRetry, retrying }: { error: Error; onRetry: () => void; retrying: boolean }) {
  const t = useT();
  const tp = useTp();
  if (error instanceof ApiError && error.status === 422) return <SetupNotice outcome={{ kind: 'refused', state: 'invalid' }} />;
  const limited = error instanceof ApiError && error.status === 429;
  return (
    <SetupLayout>
      <section className="hp-card hp-signin-card" role="alert">
        <h1>{t(limited ? 'hosted.setup.waitTitle' : 'hosted.auth.boot.title')}</h1>
        <p className="hp-setup-lead">{limited ? tp('hosted.auth.rateLimited', retryMinutes(error)) : t('hosted.auth.unreachable')}</p>
        <Button variant="secondary" onClick={onRetry} disabled={retrying}>
          {t('hosted.auth.boot.retry')}
        </Button>
      </section>
    </SetupLayout>
  );
}

type FieldError = PasswordProblem | 'rule' | 'common';
type Banner = { kind: 'rateLimited'; minutes: number } | { kind: 'unreachable' };
/** Where the page goes once signed in (and, MUT-619, once the passkey step is answered). */
type NextPlace = Parameters<ReturnType<typeof useNavigate>>[0];
/** After the passkey offer: Home (setup and reset), or the signup path (MUT-788). */
type AfterPasskey = NextPlace | 'path';
const LINK_KIND: Record<Purpose, SetupLinkKind> = { SETUP: 'setup', RESET: 'reset', SIGNUP: 'signup' };
type Phase = 'idle' | 'saving' | 'signingIn';

interface SetupFormProps {
  token: string;
  email: string;
  /** MUT-368: SIGNUP has its own copy and asks for the new account's name, currency and time zone. */
  purpose: Purpose;
  /** MUT-324: the terms version the check named; replaced by the current one if it changes while the page is open. */
  termsVersion: string;
  /** MUT-710 (D11): the person has two-step sign-in on, so the link needs the second step too. */
  twoFactor: boolean;
  onOutcome: (outcome: Outcome) => void;
  /** MUT-769: an accountant's link: the code already checked (sent with the password), and who set it up. */
  claim?: { code: string; marketingEmail?: boolean | null | undefined; context: ClaimContext; onCodeRefused: (locked: boolean) => void };
  /** MUT-788: a signup link's choice (the business flag at the redeem, and the path after sign-in). */
  choice?: SignupChoice;
  /** MUT-365: the plan chosen with the sign-up (the website, the /signup picker): the path ends in Billing › Subscribe on it. */
  wantedPlan?: WantedPlan | null;
  /** MUT-2319 (ADR-724): the sign-up screen already recorded the current terms (the check answered `termsAccepted`): no box here. */
  termsAccepted?: boolean;
  /** MUT-2600: the Barmajiyat ID token that takes the password's place, on a first link while the server asks for one. */
  proof?: string | null;
  onProofRefused?: (refusal: ProofRefusal) => void;
}

type WantedPlan = NonNullable<Extract<SetupLinkCheck, { state: 'valid' }>['wantedPlan']>;

/** MUT-365: the overlay that opens Billing › Subscribe on the chosen plan and period. */
function subscribeOverlayOf(wanted: WantedPlan) {
  return { billing: true, step: 'subscribe', billingPlan: wanted.plan, billingInterval: wanted.period } as const;
}

/** MUT-324: what the link's check says now, when a 409 didn't name the new terms version. */
type RecheckedTerms = { kind: 'version'; version: string } | { kind: 'refused'; state: SetupLinkRefusal } | { kind: 'unreachable' };

async function recheckTermsVersion(token: string): Promise<RecheckedTerms> {
  try {
    const link = await api.checkSetupLink(token, requestTimeout());
    return link.state === 'valid' ? { kind: 'version', version: link.termsVersion } : { kind: 'refused', state: link.state };
  } catch {
    return { kind: 'unreachable' };
  }
}

function SetupForm({ token, email, purpose, termsVersion: checkedTermsVersion, twoFactor, onOutcome, claim, choice, wantedPlan = null, termsAccepted = false, proof = null, onProofRefused }: SetupFormProps) {
  const t = useT();
  const tp = useTp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const adoptAccountLocale = useAdoptAccountLocale();
  const ids = useId();
  const passwordRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);
  const { language } = useLanguage();
  /** An earlier save on this page ended without an answer, so it may have set the password (TD-149). */
  const answerLost = useRef(false);

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [termsVersion, setTermsVersion] = useState(checkedTermsVersion);
  const [agreed, setAgreed] = useState(false);
  /** MUT-2337: the client's own marketing answer, only on an accountant's link whose code gave the record. */
  const asksMarketing = claim?.marketingEmail !== undefined;
  const [marketing, setMarketing] = useState(() => claimMarketingStart(claim?.marketingEmail ?? null));
  /** Carried on the link until the terms change while the page is open: then the box comes back (MUT-324). */
  const [carried, setCarried] = useState(termsAccepted);
  const [termsProblem, setTermsProblem] = useState<'required' | 'changed' | null>(null);
  // A tick is for the text read in the page's language, the one recorded: a language switch clears it (review pass 2)
  const [tickedIn, setTickedIn] = useState(language);
  const signup = purpose === 'SIGNUP';
  // Read once: the zone the browser reports is the default the signup sends (MUT-183 Issue 10)
  const [zone] = useState(browserTimezone);
  const [zoneRefused, setZoneRefused] = useState(false);
  /** MUT-619: signed in, the passkey step is showing; where it goes next. */
  const [afterPasskey, setAfterPasskey] = useState<AfterPasskey | null>(null);
  /** MUT-788: signed up and past the passkey offer: the business screen or a scan screen. */
  const [pathStage, setPathStage] = useState<PathStage | null>(null);
  /** MUT-2378: the marketing ask is due on this sign-up, and then shows before the path. */
  const marketingDue = useRef(false);
  const [askingMarketing, setAskingMarketing] = useState(false);
  /** MUT-769: claimed, no passkey to offer: the moment with Continue; where it goes next. */
  const [claimedNext, setClaimedNext] = useState<NextPlace | null>(null);
  /**
   * MUT-710 (D11): the link's own challenge, asked for explicitly once the form shows (it mails the email method's code),
   * never by the check, which runs on every page load. A new one replaces it when a try ends.
   */
  const challengeQuery = useQuery({
    queryKey: [...SETUP_TWO_FACTOR_KEY, token],
    queryFn: () => api.setupLinkTwoFactor(token),
    enabled: twoFactor,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [challenge, setChallenge] = useState<TwoFactorChallenge | null>(null);
  const currentChallenge = challenge ?? challengeQuery.data ?? null;
  const [secondStep, setSecondStep] = useState(EMPTY_TWO_FACTOR_INPUT);
  const [secondStepMissing, setSecondStepMissing] = useState(false);
  const [secondStepFailure, setSecondStepFailure] = useState<TwoFactorFailure | null>(null);
  /** MUT-710: the password is set and the sign-in after it asks for the second step. */
  const [signInStep, setSignInStep] = useState<TwoFactorChallenge | null>(null);
  if (language !== tickedIn) {
    setTickedIn(language);
    setAgreed(false);
  }

  function refuseInline(error: FieldError) {
    setFieldError(error);
    passwordRef.current?.focus();
  }

  /** The one way to a session (ADR-088): POST /v1/sessions with the password just set. */
  async function signIn(address: string, otherwise: Outcome) {
    setPhase('signingIn');
    try {
      const me = proof ? await signInWithProof(proof) : await api.signIn({ email: address, password });
      forgetSetupToken();
      dropNewAccountProof();
      await signedIn(me);
    } catch (error) {
      // MUT-710: the account asks for its second step at sign-in too.
      const asked = twoFactorChallengeOf(error);
      if (asked) return setSignInStep(asked);
      // MUT-367: the password is right but the operator hasn't approved the account yet
      onOutcome(error instanceof ApiError && error.code === 'ACCOUNT_UNDER_REVIEW' ? { kind: 'underReview' } : otherwise);
    }
  }

  async function signedIn(me: Me) {
    // Whoever was signed in on this browser before is not this person.
    // The link's own two-step challenge stays too: removing it would ask the used link for another (410).
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== SETUP_CHECK_KEY[0] && query.queryKey[0] !== SETUP_TWO_FACTOR_KEY[0] });
    queryClient.setQueryData(ME_KEY, me);
    adoptAccountLocale(me.user.locale);
    if (claim) return afterClaim(me);
    // A new account starts on its personal profile (D13), on the trial step when one is due (MUT-418)
    // MUT-619: offer a passkey first, on the MUT-370 rules. `due` means no passkey yet, so there is nothing to review.
    if (signup) return afterSignup(me);
    const home = { to: '/', replace: true } as NextPlace;
    if (!proof && passkeyOfferable(me, { supported: passkeySupport() })) return setAfterPasskey(home);
    // MUT-415: a recovery lands on the passkey review when the account has passkeys; they survive the new password.
    const review = await passkeysToReview(queryClient);
    void navigate({ to: '/', ...(review ? { search: { passkeys: true, review: 'recovery' } } : {}), replace: true } as never);
  }

  /** MUT-788: the passkey offer (when due), then the path the choice picked. */
  function afterSignup(signedInAs: Me) {
    marketingDue.current = Boolean(signedInAs.marketingEmailAsk?.due);
    if (!proof && passkeyOfferable(signedInAs, { supported: passkeySupport() })) return setAfterPasskey('path');
    startPath();
  }

  /** MUT-2378: both ways into the path: the marketing ask first when it is due. */
  function startPath() {
    if (marketingDue.current) return setAskingMarketing(true);
    setPathStage(pathStartFor(choiceOf()));
  }

  function choiceOf(): SignupChoice {
    return choice ?? 'private';
  }

  /** MUT-769 (DR-7): the account is theirs: the passkey nudge (or the moment alone), then the card when due, then the app. */
  async function afterClaim(me: Me) {
    const billing = await api.billing({ signal: requestTimeout() }).catch(() => null);
    const next = { ...claimNext(me, billing), replace: true } as NextPlace;
    // An account made on a Barmajiyat proof is offered no MTB3A passkey of its own.
    if (!proof && passkeyOfferable(me, { supported: passkeySupport() })) return setAfterPasskey(next);
    setClaimedNext(next);
  }

  /** MUT-710 (D11): the second step to send with the password, or null after marking what's missing. */
  function secondStepAnswer(): ({ challengeToken: string } & TwoFactorAnswer) | null | undefined {
    if (!twoFactor) return undefined;
    const answer = answerOf(secondStep);
    if (!currentChallenge || !answer) {
      setSecondStepMissing(true);
      return null;
    }
    setSecondStepMissing(false);
    return { challengeToken: currentChallenge.challengeToken, ...answer };
  }

  /** A refused second step: a wrong code keeps the challenge; an ended try gets a new one (the email method mails it). */
  function refuseSecondStep(error: unknown): boolean {
    const fresh = twoFactorChallengeOf(error);
    if (fresh) {
      setChallenge(fresh);
      setSecondStep(EMPTY_TWO_FACTOR_INPUT);
      return true;
    }
    if (!(error instanceof ApiError) || !error.code.startsWith('TWO_FACTOR_')) return false;
    const failure = twoFactorFailure(error);
    setSecondStepFailure(failure);
    setSecondStep((current) => ({ ...current, code: '', recoveryCode: '' }));
    if (endsTheTry(failure)) {
      setChallenge(null);
      void challengeQuery.refetch();
    }
    return true;
  }

  /** MUT-788: the SIGNUP redeem carries the defaults (ILS, the browser's zone) and the choice; the business details come later. */
  function newAccountFields() {
    if (!signup) return {};
    return { defaultCurrency: DEFAULT_HOSTED_CURRENCY, timezone: zone, business: choice === 'business' };
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (phase !== 'idle') return;
    const problem = proof ? null : passwordProblem(password);
    if (problem) return refuseInline(problem);
    setFieldError(null);
    if (!carried && !agreed) {
      setTermsProblem('required');
      termsRef.current?.focus();
      return;
    }
    setTermsProblem(null);
    const second = secondStepAnswer();
    if (second === null) return;
    setBanner(null);
    setSecondStepFailure(null);
    setPhase('saving');
    try {
      const termsLocale = termsLanguageOf(language);
      const redeemed = await api.redeemSetupLink(
        { token, ...(proof ? { idToken: proof } : { password }), ...(carried ? {} : { acceptedTermsVersion: termsVersion, termsLocale }), clientRelease: TERMS_CLIENT_RELEASE, ...newAccountFields(), ...second, ...(claim?.code ? { claimCode: claim.code } : {}), ...(asksMarketing ? { marketingEmail: marketing } : {}) },
        requestTimeout(),
      );
      // MUT-367: an account waiting for review can't sign in yet; say so without trying
      if (redeemed.status === 'PENDING_REVIEW') return onOutcome({ kind: 'underReview' });
      // MUT-1019 (contract 2.19.0): a sign-up through a partner's link says whether it counted; absent with the program off.
      if (typeof redeemed.referred === 'boolean') trackPartnerSignupAttributed(redeemed.referred);
      await signIn(redeemed.email, { kind: 'saved' });
    } catch (error) {
      if (refuseSecondStep(error)) return setPhase('idle');
      // Another address, or a proof that ran out: back to "Continue with Barmajiyat".
      const refusedProof = proof ? proofRefusalOf(error) : null;
      if (refusedProof) {
        setPhase('idle');
        return onProofRefused?.(refusedProof);
      }
      // MUT-769: the code locked or changed since its step (a new link from the accountant): back to it.
      if (claim && isClaimRefusal(error)) return claim.onCodeRefused((error as ApiError).code === 'CLAIM_CODE_LOCKED');
      const failure = redeemFailure(error, answerLost.current);
      if (answerWasLost(error)) answerLost.current = true;
      if (failure.kind === 'trySignIn') return void (await signIn(email, { kind: 'usedAfterRetry' }));
      // A 409 that doesn't name the new version: ask the link, or the retry would resend the stale one
      const rechecked: RecheckedTerms | null =
        failure.kind !== 'termsChanged' ? null : failure.current ? { kind: 'version', version: failure.current } : await recheckTermsVersion(token);
      setPhase('idle');
      const provisioned = claim ? { provisioned: true } : {};
      if (failure.kind === 'refused') onOutcome({ kind: 'refused', state: failure.state, purpose, ...provisioned });
      else if (rechecked?.kind === 'refused') onOutcome({ kind: 'refused', state: rechecked.state, purpose, ...provisioned });
      else if (failure.kind === 'policy') refuseInline('rule');
      else if (failure.kind === 'commonPassword') refuseInline('common');
      else if (failure.kind === 'timezone') setZoneRefused(true);
      else if (failure.kind === 'termsChanged') {
        // MUT-324: what was ticked is no longer what would be recorded, so the person reads and ticks again.
        if (rechecked?.kind === 'version') setTermsVersion(rechecked.version);
        else setBanner({ kind: 'unreachable' });
        setAgreed(false);
        setCarried(false);
        setTermsProblem('changed');
        termsRef.current?.focus();
      }
      else setBanner(failure);
    }
  }

  const pending = phase !== 'idle';
  const bannerId = `${ids}-banner`;
  const ruleId = `${ids}-rule`;
  const errorId = `${ids}-error`;
  const termsErrorId = `${ids}-terms-error`;
  const termsLink = termsHref(language, termsVersion);
  // MUT-2600: no password is set on a Barmajiyat proof, so the title says the account, not the password.
  const variant = purpose === 'RESET' ? 'reset' : signup || proof ? 'signup' : 'setup';

  // Signed in (after the second step too): the passkey offer comes before the step that led to it.
  if (afterPasskey) {
    const onDone = () => {
      if (afterPasskey !== 'path') return void navigate(afterPasskey);
      setAfterPasskey(null);
      startPath();
    };
    return (
      <SetupLayout>
        <SetupPasskeyStep link={LINK_KIND[purpose]} password={password} onDone={onDone} art={claim ? <ClaimedMoment /> : undefined} />
      </SetupLayout>
    );
  }

  if (askingMarketing) {
    const onDone = () => {
      marketingDue.current = false;
      setAskingMarketing(false);
      setPathStage(pathStartFor(choiceOf()));
    };
    return (
      <SetupLayout>
        <SignupMarketingStep email={email} onDone={onDone} />
      </SetupLayout>
    );
  }

  // MUT-788: the path after sign-in: the business screen, or the receipt tour.
  if (pathStage) return <SignupPath stage={pathStage} onStage={setPathStage} wantedPlan={wantedPlan} />;

  if (claimedNext) {
    return (
      <SetupLayout>
        <ClaimedCard onContinue={() => void navigate(claimedNext)} />
      </SetupLayout>
    );
  }

  if (signInStep) {
    const finish = async (answer: TwoFactorAnswer) => signedIn(await api.finishTwoFactorSignIn({ challengeToken: signInStep.challengeToken, ...answer }));
    return (
      <SetupLayout>
        <TwoFactorStep challenge={signInStep} submit={finish} onRestart={() => void navigate({ to: '/sign-in', replace: true })} restartLabel={t('hosted.setup.toSignIn')} />
      </SetupLayout>
    );
  }

  return (
    <SetupLayout>
      <form className={`hp-card hp-signin-card${claim ? ' hp-claim-card' : ''}`} noValidate onSubmit={onSubmit}>
        {claim && (
          <>
            <ClaimContextLine claim={claim.context} />
            <ClaimStepCount step={2} />
          </>
        )}
        <h1>{t(`hosted.setup.title.${variant}`)}</h1>
        {variant === 'reset' && <p className="hp-setup-lead">{t('hosted.setup.lead.reset')}</p>}

        {/* MUT-710 (D11, wireframe "Reset password"): the second step first, sent with the new password */}
        {twoFactor && (
          <section className="hp-setup-second-step" aria-labelledby={`${ids}-second-step`}>
            <h2 className="hp-setup-step-title" id={`${ids}-second-step`}>
              {t('hosted.twoFactor.setupStep')}
            </h2>
            {secondStepFailure && (
              <div className="hp-banner hp-banner-error" role="alert" id={`${ids}-second-banner`}>
                <ErrorIcon className="hp-banner-icon" />
                <span>
                  {secondStepFailure.kind === 'wrong' && tp('hosted.twoFactor.wrong', secondStepFailure.triesLeft)}
                  {(secondStepFailure.kind === 'tooMany' || secondStepFailure.kind === 'expired') && t('hosted.twoFactor.newCodeAsked')}
                  {secondStepFailure.kind === 'wait' && tp('hosted.signInCode.wait', secondStepFailure.minutes)}
                  {secondStepFailure.kind === 'unreachable' && t('hosted.auth.unreachable')}
                </span>
              </div>
            )}
            {currentChallenge ? (
              <TwoFactorFields
                key={currentChallenge.challengeToken}
                challenge={currentChallenge}
                value={secondStep}
                onChange={(next) => {
                  setSecondStep(next);
                  setSecondStepMissing(false);
                }}
                missing={secondStepMissing}
                invalid={secondStepFailure?.kind === 'wrong'}
                disabled={pending}
                describedBy={secondStepFailure ? `${ids}-second-banner` : undefined}
              />
            ) : challengeQuery.isError ? (
              <div className="hp-banner hp-banner-error" role="alert">
                <ErrorIcon className="hp-banner-icon" />
                <span>{t('hosted.auth.unreachable')}</span>
                <button type="button" className="hp-link-button press" onClick={() => void challengeQuery.refetch()}>
                  {t('hosted.auth.boot.retry')}
                </button>
              </div>
            ) : (
              <p className="hp-setup-lead" role="status">
                {t('hosted.setup.checking')}
              </p>
            )}
          </section>
        )}

        {banner && (
          <div className="hp-banner hp-banner-error" role="alert" id={bannerId}>
            <ErrorIcon className="hp-banner-icon" />
            <span>{banner.kind === 'rateLimited' ? tp('hosted.auth.rateLimited', banner.minutes) : t('hosted.auth.unreachable')}</span>
          </div>
        )}

        <div className="hp-field">
          <label htmlFor={`${ids}-account`}>{t('hosted.setup.account')}</label>
          {/* Visible and read-only, it is also the username password managers save with the new password (D2). */}
          <input
            id={`${ids}-account`}
            className="input hp-ltr-input"
            type="email"
            name="username"
            autoComplete="username"
            dir="ltr"
            readOnly
            value={email}
          />
        </div>

        {!proof && (
          <div className="hp-field">
            <label htmlFor={`${ids}-password`}>{t('hosted.setup.password')}</label>
            <div className="hp-password">
              <input
                ref={passwordRef}
                id={`${ids}-password`}
                className={`input hp-ltr-input ${fieldError ? 'input-error' : ''}`}
                type={showPassword ? 'text' : 'password'}
                name="new-password"
                autoComplete="new-password"
                dir="ltr"
                autoFocus={!twoFactor}
                readOnly={pending}
                value={password}
                aria-invalid={Boolean(fieldError)}
                aria-describedby={[ruleId, fieldError ? errorId : null, banner ? bannerId : null].filter(Boolean).join(' ')}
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
            <p className="hp-field-hint" id={ruleId}>
              {t('hosted.setup.rule', POLICY_VARS)}
            </p>
            {fieldError && (
              <p className="hp-field-error" id={errorId}>
                {t(`hosted.setup.${fieldError}`, POLICY_VARS)}
              </p>
            )}
          </div>
        )}

        {zoneRefused && <p className="hp-field-error">{t('hosted.profiles.errors.timezoneInvalid')}</p>}

        {!carried && (
          <div className="hp-field">
            <label className="hp-check-row">
              <input
                ref={termsRef}
                type="checkbox"
                checked={agreed}
                disabled={pending}
                aria-invalid={termsProblem !== null}
                aria-describedby={termsProblem ? termsErrorId : undefined}
                onChange={(e) => {
                  setAgreed(e.target.checked);
                  if (e.target.checked) setTermsProblem(null);
                }}
              />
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
            {termsProblem && (
              <p className="hp-field-error" id={termsErrorId}>
                {t(`hosted.setup.terms.${termsProblem}`)}
              </p>
            )}
          </div>
        )}

        {asksMarketing && (
          <div className="hp-field">
            <label className="hp-check-row">
              <input type="checkbox" checked={marketing} disabled={pending} onChange={(e) => setMarketing(e.target.checked)} />
              <span>
                {t('hosted.signup.agree.marketing')} <span className="hp-field-hint">({t('hosted.signup.optional')})</span>
              </span>
            </label>
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-md hp-block" disabled={pending} aria-busy={pending}>
          {pending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
          <span>{t(phase === 'saving' ? 'hosted.setup.saving' : phase === 'signingIn' ? 'hosted.setup.signingIn' : signup ? 'hosted.setup.submitSignup' : 'hosted.setup.submit')}</span>
        </button>
      </form>
    </SetupLayout>
  );
}

/**
 * MUT-788: the path after the passkey: the business screen, or one of the three receipt screens. MUT-1647: then the AI
 * reading agreement, while the start ask is due (read fresh: the business step has just made the profile its plan
 * covers), and on to where the path was going whatever the answer.
 */
function SignupPath({ stage, onStage, wantedPlan }: { stage: PathStage; onStage: (next: PathStage | null) => void; wantedPlan: WantedPlan | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [afterAi, setAfterAi] = useState<(() => void) | null>(null);
  // MUT-2139: the business just made, and where its path goes once Your categories is done.
  const [categories, setCategories] = useState<{ profileId: string; go: () => void } | null>(null);
  // MUT-365: a plan chosen with the sign-up ends the path in Billing › Subscribe on it, not on the page itself.
  const overlay = wantedPlan ? { search: subscribeOverlayOf(wantedPlan) } : {};
  const finish = async (go: () => void) => {
    const me = await queryClient.fetchQuery({ queryKey: ME_KEY, queryFn: () => api.me({ signal: AbortSignal.timeout(ME_TIMEOUT_MS) }), staleTime: 0 }).catch(() => null);
    if (!aiStepDue(me?.receiptAi)) return go();
    setAfterAi(() => go);
    onStage('ai');
  };
  if (stage === 'ai') {
    return (
      <SetupLayout>
        <SignupAiStep onDone={() => (afterAi ?? (() => void navigate({ to: '/', replace: true } as never)))()} />
      </SetupLayout>
    );
  }
  if (stage === 'categories' && categories) {
    return (
      <SetupLayout>
        <SignupCategoriesStep profileId={categories.profileId} onFinished={() => void finish(categories.go)} />
      </SetupLayout>
    );
  }
  if (stage === 'categories') return null;
  if (stage === 'business') {
    const onCreated = async (profile: HostedProfile) => {
      const go = () => void navigate({ to: '/p/$profileId', params: { profileId: profile.id }, ...overlay, replace: true } as never);
      // MUT-2139: Your categories comes next while CATEGORY_SETUP is on (read fresh, as the AI step's ask is).
      const me = await queryClient.fetchQuery({ queryKey: ME_KEY, queryFn: () => api.me({ signal: AbortSignal.timeout(ME_TIMEOUT_MS) }), staleTime: 0 }).catch(() => null);
      if (me?.user.features.includes('category_setup')) {
        setCategories({ profileId: profile.id, go });
        onStage('categories');
        return;
      }
      void finish(go);
    };
    return (
      <SetupLayout>
        <SignupBusinessStep onCreated={(profile) => void onCreated(profile)} />
      </SetupLayout>
    );
  }
  // Home carries the overlay to the first profile (HomeRedirect); without a plan, the camera as before.
  const onScan = () => void finish(() => void navigate((wantedPlan ? { to: '/', ...overlay, replace: true } : { to: '/capture', replace: true }) as never));
  return (
    <SetupLayout>
      <SignupScanTour key={stage} stage={stage} onNext={() => onStage(nextScanStage(stage))} onScan={onScan} />
    </SetupLayout>
  );
}

/** MUT-769: the account is theirs: `motion-handover-claimed` and the one line that says so. */
function ClaimedMoment() {
  const t = useT();
  return (
    <div className="hp-claim-claimed">
      <HandoverClaimedMotion size={140} />
      <p className="hp-claim-claimed-line" role="status">
        {t('hosted.accountantChannel.claim.claimed.title')}
      </p>
    </div>
  );
}

/** MUT-769: claimed on a device that can't make a passkey: the moment, then Continue (the card when due, or the app). */
function ClaimedCard({ onContinue }: { onContinue: () => void }) {
  const t = useT();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <section className="hp-card hp-signin-card hp-claim-card">
      <HandoverClaimedMotion size={140} />
      <h1 ref={headingRef} tabIndex={-1}>
        {t('hosted.accountantChannel.claim.claimed.title')}
      </h1>
      <button type="button" className="btn btn-primary btn-md hp-block" onClick={onContinue}>
        {t('hosted.accountantChannel.claim.claimed.continue')}
      </button>
    </section>
  );
}
