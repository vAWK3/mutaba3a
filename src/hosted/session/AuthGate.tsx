import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useMatches, useNavigate, useRouter, useRouterState, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { Button } from '../../components/ui/Button';
import { ApiError, type Me } from '../api/client';
import { setPortalSignedIn, useAdoptAccountLocale } from '../i18n/HostedLanguageProvider';
import { BootUnreachable, CheckingSession, LocalUnavailable, ReloadToContinue } from '../pages/auth/BootScreens';
import { TermsUpdateDialog, TermsUpdatePage } from '../pages/auth/TermsUpdatePage';
import { AccountClosingPage } from '../pages/auth/AccountClosingPage';
import { HostedShell } from '../shell/HostedShell';
import { isProfilePagePath, isYouPath } from '../shell/youRoutes';
import { useProfileDrawers } from '../shell/ProfileDrawers';
import { MeProvider, ProfileProvider, meQuery, useMe } from './me';
import { BusinessTermsOverlay } from '../i18n/BusinessTerms';
import { ProjectsTermsOverlay } from '../i18n/ProjectsTerms';
import { isAccountantRole } from '../pages/client-books/clientBooksRules';
import { officeOf } from '../pages/client-books/managerRules';
import { useLostAccess } from './lostAccess';
import { useIsLocalMode, useMode } from './mode';
import { WelcomePage } from '../pages/auth/WelcomePage';
import { LapseBanner, LockedScreen } from '../components/LapseGate';
import { PickActiveBusinessDialog } from '../components/PickActiveBusinessDialog';
import { WhereLoggingStartsDialog } from '../components/WhereLoggingStartsDialog';
import { SOLO_TRIAL_CHECKOUT, SoloTrialStep } from '../pages/onboarding/SoloTrialStep';
import { IssueOfferProvider } from '../components/IssueOffer';
import { billingGateOf } from '../data/trialPrompt';
import { mayOpenPath, roleLandingPath } from '../data/roleAccess';
import { pickShellOverlay } from '../data/filters';
import { useSignOut } from './useSignOut';
import { trackPortal, trackWelcomeStepOpened } from '../analytics/portalAnalytics';
import { Scene } from '../components/Scene';
import { readLastProfile, rememberLastProfile, resolveLandingProfileId } from './landingProfile';

/** `/` under the gate: the route the welcome answers for (router.tsx `homeRoute`). */
const HOME_ROUTE_ID = '/authed/';

/**
 * Everything behind sign-in (mut-43-auth-states.md S1, S2, S11, S12). Once the
 * person is known, a failed refetch of `/v1/me` keeps them in place: identity is
 * not a figure, and each view guards its own figures.
 */
export function AuthGate() {
  const mode = useMode();
  // The matched route, not the address: while the router moves on (to /signup, say), the address changes before this
  // gate unmounts, and reading it would send the move to sign-in (MUT-513 QA).
  const atHome = useMatches({ select: (matches) => matches.at(-1)?.routeId === HOME_ROUTE_ID });
  // MUT-513: undecided (nobody signed in, nothing chosen) asks nothing more; the welcome or sign-in answers instead.
  const me = useQuery({ ...meQuery, enabled: mode !== 'undecided' });
  const navigate = useNavigate();
  const adoptAccountLocale = useAdoptAccountLocale();
  // Signed out there is no account to take a language from: a choice here, else Arabic (MUT-286 AC1)
  const local = useIsLocalMode();
  const locale = local ? undefined : me.data?.user.locale;

  // Before paint, so the signed-in view never shows a frame in the wrong language (MUT-209)
  useLayoutEffect(() => {
    if (locale) adoptAccountLocale(locale);
  }, [locale, adoptAccountLocale]);

  // MUT-686 D18: the language picker updates the account's language only while an account is signed in (not on this device's own data)
  const signedInAccount = !local && !!me.data;
  useEffect(() => {
    setPortalSignedIn(signedInAccount);
    return () => setPortalSignedIn(false);
  }, [signedInAccount]);

  // Whom the portal has been shown to since /v1/me last had an answer (adjusted during render, not in an effect,
  // react-hooks v7). A session that starts over (the cache cleared by another tab's sign-in) starts it over too.
  const [shownFor, setShownFor] = useState<string | null>(null);
  const userId = me.data?.user.id ?? null;
  if (!me.data && shownFor !== null) setShownFor(null);
  // MUT-731: the Solo trial step, like the terms, comes before the shell; marking it shown would skip the step.
  const soloTrialStep = !!me.data?.plan?.soloTrialOffer && SOLO_TRIAL_CHECKOUT;
  if (me.data && !me.data.user.closure && me.data.terms?.accepted !== false && !soloTrialStep && shownFor !== userId) setShownFor(userId);
  const shellShown = userId !== null && shownFor === userId;

  // MUT-513 (ADR-230): nobody is signed in and this browser hasn't chosen. `/` is the front door; any other page here
  // is a deep link into an account, so it signs in first, as /connect/approve already did.
  if (mode === 'undecided') return atHome ? <WelcomePage variant="first" /> : <RedirectToSignIn />;

  // MUT-333: a closing account sees only the closing page (the server refuses everything else); before the terms,
  // since a person leaving needn't accept new ones to keep or leave.
  if (me.data?.user.closure) return <AccountClosingPage me={me.data} />;
  // MUT-324: someone behind on the terms reads and accepts them before anything else; null (signed out) never asks.
  // MUT-346: once the portal has been open, terms that change ask in a dialog above it instead, so an open drawer
  // and its draft survive. Before that (boot, sign-in) the step stays the page, with nothing loading behind it.
  if (me.data?.terms?.accepted === false && !shellShown) return <TermsUpdatePage version={me.data.terms.version} />;
  // MUT-731 (Basel Q7): the one-time Solo trial step, before the shell, once (dark until Solo can be bought).
  if (soloTrialStep && !shellShown) return <SoloTrialStep />;
  if (me.data) {
    return (
      <MeProvider me={me.data}>
        <Outlet />
        {me.data.terms?.accepted === false && <TermsUpdateDialog version={me.data.terms.version} />}
        {/* MUT-731 (Basel Q5): on Starter with more than one business, the person picks the active one first (after the terms). */}
        {me.data.terms?.accepted !== false && <PickActiveBusinessDialog />}
      </MeProvider>
    );
  }
  if (me.isPending) return <CheckingSession />;
  if (me.error instanceof ApiError && me.error.status === 401) return <RedirectToSignIn />;
  if (me.error instanceof ApiError && (me.error.code === 'LOCAL_FORMAT_TOO_NEW' || me.error.code === 'LOCAL_SAVE_FAILED')) {
    return <ReloadToContinue stop={me.error.code} />;
  }
  if (me.error instanceof ApiError && me.error.code === 'LOCAL_UNAVAILABLE') {
    return <LocalUnavailable onRetry={() => void me.refetch()} onSignIn={() => void navigate({ to: '/sign-in' })} />;
  }
  // D7: a first visit that couldn't reach the server still gets the welcome, with a Retry. Only a network failure: a
  // server error keeps the can't-connect screen, and a page someone was headed to keeps it too.
  if (me.error instanceof ApiError && me.error.code === 'NETWORK' && mode === 'probe' && atHome) {
    return <WelcomePage variant="offline" onRetry={() => void me.refetch()} retrying={me.isFetching} />;
  }
  return <BootUnreachable onRetry={() => void me.refetch()} retrying={me.isFetching} />;
}

/**
 * Nobody is signed in: go to sign-in, remembering where they were headed. The
 * location is read once, at mount; while the navigation is pending this
 * component still renders with the *new* location, and reading it then would
 * make `next` point at sign-in itself.
 */
export function RedirectToSignIn() {
  const router = useRouter();
  const navigate = useNavigate();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const next = router.state.location.href;
    void navigate({ to: '/sign-in', search: next === '/' ? {} : { next }, replace: true });
  }, [navigate, router]);
  return null;
}

/** The first hosted profile at `to`, or S11 when the account has none. */
function FirstProfileRedirect({ to, search }: { to: string; search?: Record<string, unknown> }) {
  const me = useMe();
  const { profiles } = me;
  // MUT-418 (D14): the shell's drawer keys ride along, so `/?billing=true&step=subscribe` (a mail's link, the lapse
  // gate) opens Billing on the profile it lands on.
  const overlay = pickShellOverlay(useSearch({ strict: false }) as Record<string, unknown>);
  if (profiles.length === 0) return <NoProfiles />;
  return <Navigate to={`/p/${landingProfileOf(me)}${to}`} search={{ ...search, ...overlay } as never} replace />;
}

/** MUT-2124 (ADR-638): the profile `/`, `/capture` and `/start/*` open: the default, else the last opened here, else the first owned business, else Personal. */
function landingProfileOf(me: Me): string {
  return resolveLandingProfileId(me, readLastProfile(me.user.id)) ?? me.profiles[0].id;
}

/** `/`: the person's landing profile (MUT-2124), or S11 when the account has none. */
export function HomeRedirect() {
  const me = useMe();
  const overlay = pickShellOverlay(useSearch({ strict: false }) as Record<string, unknown>);
  // An accountant lands on the desk; their own books sit behind the desk's "My books". A mail's drawer link keeps its profile.
  // MUT-1552: an office member lands on the desk as well, whatever their role; the office is one of their profiles.
  if ((isAccountantRole(me) || officeOf(me) !== null) && Object.keys(overlay).length === 0) return <Navigate to="/client-books" replace />;
  return <FirstProfileRedirect to="" />;
}

/**
 * `/capture`: the desktop-browser fallback for the iOS/Android universal
 * link when the app isn't installed (MUT-111). AuthGate already gives this
 * the same sign-in-then-return dance as every other authed route; there is
 * no profile id in the URL, so it lands on the first profile's expenses page.
 * MUT-2552: with the new-expense drawer open. The daily reminder's "Log an expense" and sign-up's last "Scan a receipt"
 * come here too, and both promise a form.
 */
export function CaptureRedirect() {
  return <FirstProfileRedirect to="/expenses" search={{ newExpense: true }} />;
}

/**
 * MUT-2552: two addresses the receipts-by-email mails have linked to since MUT-1073 with no profile in them. They are
 * pages of their own, not a link rewritten in the mail, so mails already sent open what they name, and a signed-out
 * person signs in and comes back (`/?billing=true` would lose its key on a browser that never chose, ADR-230).
 */
export function PlansRedirect() {
  return <FirstProfileRedirect to="" search={{ billing: true }} />;
}

/** The Gmail forwarding mail's button: the drawer that shows Gmail's confirmation. */
export function EmailReceiptsRedirect() {
  return <FirstProfileRedirect to="" search={{ emailReceipts: true }} />;
}

/** MUT-1806: where each of the welcome mail's step links lands on the person's first profile (the drawer's own key opens it). */
const START_STEPS = {
  client: { to: '/clients', search: { newClient: true } },
  income: { to: '/owed', search: { newIncome: 'received' } },
  owed: { to: '/owed', search: {} },
} as const;

/**
 * MUT-1806: `/start/<client|income|owed>`, the welcome mail's links: the same for everyone (no profile id in them), so
 * this finds the first profile, as `/capture` does, and replaces itself with the step's page, its drawer open. Signed out
 * the gate sends them to sign-in and back here; on this device (local mode) it is the same. `?from=welcome` counts one
 * `welcome_mail_step_opened` per landing and is not carried on, so a reload or Back doesn't count it again. An unknown
 * step is `/`.
 */
export function StartRedirect({ step, fromWelcome }: { step: string; fromWelcome: boolean }) {
  const me = useMe();
  const { profiles } = me;
  const known = Object.hasOwn(START_STEPS, step) ? (step as keyof typeof START_STEPS) : null;
  const counted = useRef(false);
  useEffect(() => {
    if (known && fromWelcome && profiles.length > 0 && !counted.current) {
      counted.current = true;
      trackWelcomeStepOpened(known);
    }
  }, [known, fromWelcome, profiles.length]);
  if (!known) return <Navigate to="/" replace />;
  if (profiles.length === 0) return <NoProfiles />;
  const target = START_STEPS[known];
  return <Navigate to={`/p/${landingProfileOf(me)}${target.to}`} search={target.search as never} replace />;
}

/**
 * S11, MUT-183: no profile yet. Since MUT-182 a person can create their own,
 * so the empty state offers New profile (the shell's drawer) beside Sign out
 * instead of sending them to whoever set up the account.
 */
function NoProfiles() {
  const t = useT();
  const { signOut, signingOut } = useSignOut();
  return (
    <HostedShell profile={null}>
      <NoProfilesBody>
        <Button variant="secondary" onClick={() => void signOut()} disabled={signingOut}>
          {t('hosted.auth.signOut')}
        </Button>
      </NoProfilesBody>
    </HostedShell>
  );
}

/**
 * `/p/$profileId`: the active profile, or S12 when it isn't (or is no longer) one of the person's. MUT-373 (DR3), BAR-69
 * (ux.md §3.2 step 6): when the profile that was open here drops out of `/v1/me` (removed from its team, a co-owner
 * taken off), a full screen says so with one action, Switch profile, instead of S12.
 */
export function ProfileLayout({ profileId }: { profileId: string }) {
  const me = useMe();
  // A boolean select: ProfileLayout re-renders when the person enters or leaves the You page, not on every search change
  const onYouPage = useLocation({ select: (location) => isYouPath(location.pathname) || isProfilePagePath(location.pathname) });
  const { profiles } = me;
  const profile = profiles.find((candidate) => candidate.id === profileId);
  // MUT-305 (DR2): a firm submitter opens on Expenses, and a page their role doesn't have sends them there. A boolean
  // select, as above.
  const sheetOpen = useSearch({ strict: false, select: (search) => (search as Record<string, unknown>).profiles !== undefined });
  const roleBlocked = useLocation({ select: (location) => (profile ? !mayOpenPath(profile, location.pathname) : false) });
  // While the redirect loads, the router still shows the page it left: keep that page unmounted, so it asks for nothing.
  const showsBlocked = useRouterState({ select: (s) => (profile ? !mayOpenPath(profile, (s.resolvedLocation ?? s.location).pathname) : false) });
  const open = useLostAccess((s) => s.open);
  const remember = useLostAccess((s) => s.remember);
  useEffect(() => {
    if (profile) remember(profile.id, profile.name);
  }, [profile, remember]);
  // MUT-2124: the profile opened last in this browser, the landing's second rule
  const profileOpenId = profile?.id;
  useEffect(() => {
    if (profileOpenId) rememberLastProfile(me.user.id, profileOpenId);
  }, [profileOpenId, me.user.id]);
  if (!profile) {
    if (open?.id === profileId) return <RemovedFromTeam name={open.name} />;
    return (
      <HostedShell profile={null}>
        <ProfileUnavailable />
      </HostedShell>
    );
  }
  // MUT-361: a LOCKED profile is one full page (Subscribe, Download my records); a read-only or failing one keeps its
  // pages under a banner that says why.
  // MUT-425 (eng E1, D7): the You page stays reachable on a locked profile, under its banner: Billing, Sign out and
  // the other profiles are exactly what a locked person needs. MUT-1657: so does a profile's own settings page (it was a drawer over any page).
  const locked = billingGateOf(me, profile) === 'locked' && !onYouPage;
  // MUT-1389: a submitter sent to Expenses from the old You › Profiles address keeps the chip's sheet open
  if (roleBlocked) return <Navigate to={roleLandingPath(profile)} search={sheetOpen ? { profiles: 1 } : undefined} replace />;
  if (showsBlocked) return null;
  return (
    <ProfileProvider profile={profile}>
      <BusinessTermsOverlay profile={profile}>
       <ProjectsTermsOverlay>
        <HostedShell profile={profile}>
          {/* Keyed so a switch remounts the views: no state or figure carries across profiles. */}
          <Fragment key={profile.id}>
            {locked ? (
              <LockedScreen profile={profile} />
            ) : (
              // MUT-648: the save toast's Issue offer outlives the page that saved (IssueOfferProvider).
              <IssueOfferProvider profile={profile}>
                <LapseBanner profile={profile} />
                <Outlet />
                <WhereLoggingStartsDialog profile={profile} />
              </IssueOfferProvider>
            )}
          </Fragment>
        </HostedShell>
       </ProjectsTermsOverlay>
      </BusinessTermsOverlay>
    </ProfileProvider>
  );
}

/**
 * BAR-69 (AC7, moments.md): removed while a business is open. One full screen over the app with the `share-ended` art
 * (static, 120 px, decorative) and one action that opens the profile sheet on the person's first profile. Fades in only
 * (`--duration-toggle`, `--ease-spring`); reduced motion shows it at once. `team_access_lost` says whether it answered
 * a refused request or /v1/me's own re-read.
 */
function RemovedFromTeam({ name }: { name: string }) {
  const t = useT();
  const navigate = useNavigate();
  const { profiles } = useMe();
  const forget = useLostAccess((s) => s.forget);
  const refusedAt = useLostAccess((s) => s.refusedAt);
  const actionRef = useRef<HTMLButtonElement>(null);
  const [trigger] = useState<'refused' | 'background'>(() => (refusedAt !== null && Date.now() - refusedAt < REFUSAL_RECENT_MS ? 'refused' : 'background'));
  useEffect(() => {
    void trackPortal('team_access_lost', { trigger });
    actionRef.current?.focus();
  }, [trigger]);
  const target = profiles.find((p) => p.isPersonalDefault) ?? profiles[0];
  const switchProfile = () => {
    const open = useLostAccess.getState().open;
    if (open) forget(open.id);
    if (target) void navigate({ to: `/p/${target.id}` as never, search: { profiles: 1 } as never, replace: true });
  };
  return (
    <section className="hp-removed-team" role="alert">
      <Scene name="share-ended" size={120} />
      <h1 dir="auto">{t('hosted.auth.removedFromTeam.title', { biz: name })}</h1>
      <Button ref={actionRef} onClick={switchProfile}>
        {t('hosted.auth.removedFromTeam.switch')}
      </Button>
    </section>
  );
}

/** A refusal this recent caused the re-read that showed the screen (the re-read itself takes well under this). */
const REFUSAL_RECENT_MS = 10_000;


function ProfileUnavailable() {
  const t = useT();
  const navigate = useNavigate();
  const { profiles } = useMe();
  const first = profiles[0];
  if (!first) return <NoProfilesBody />;
  return (
    <div className="hp-empty">
      <h2>{t('hosted.auth.unavailable.title')}</h2>
      <Button onClick={() => void navigate({ to: `/p/${first.id}` })}>{t('hosted.auth.unavailable.goTo', { name: first.name })}</Button>
    </div>
  );
}

function NoProfilesBody({ children }: { children?: ReactNode }) {
  const t = useT();
  const { openNew } = useProfileDrawers();
  return (
    <div className="hp-empty">
      <h2>{t('hosted.auth.noProfiles.title')}</h2>
      <p>{t('hosted.auth.noProfiles.body')}</p>
      <div className="hp-empty-actions">
        <Button onClick={openNew}>{t('hosted.shell.switcher.newProfile')}</Button>
        {children}
      </div>
    </div>
  );
}
