import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useNavigate, useRouter, useRouterState, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { Button } from '../../components/ui/Button';
import { ApiError, type Me } from '../api/client';
import { setPortalSignedIn, useAdoptAccountLocale } from '../i18n/HostedLanguageProvider';
import { BootUnreachable, CheckingSession } from '../pages/auth/BootScreens';
import { TermsUpdateDialog, TermsUpdatePage } from '../pages/auth/TermsUpdatePage';
import { AccountClosingPage } from '../pages/auth/AccountClosingPage';
import { BarmajiyatDoorPage } from '../pages/auth/identity/BarmajiyatDoorPage';
import { isOperatorPath } from './safeNext';
import { HostedShell } from '../shell/HostedShell';
import { isProfilePagePath, isYouPath } from '../shell/youRoutes';
import { placeOf } from '../shell/places';
import { FoundHost } from '../shell/search/FoundHost';
import { CreateHost } from '../shell/create/CreateHost';
import { usePortalNav } from './features';
import { useProfileDrawers } from '../shell/ProfileDrawers';
import { MeProvider, ProfileProvider, meQuery, useMe } from './me';
import { BusinessTermsOverlay } from '../i18n/BusinessTerms';
import { ProjectsTermsOverlay } from '../i18n/ProjectsTerms';
import { CoreTermsOverlay } from '../i18n/CoreTerms';
import { isAccountantRole } from '../pages/client-books/clientBooksRules';
import { officeOf, onlySubmitsToOffice, submitterOfficeOf } from '../pages/client-books/managerRules';
import { useLostAccess } from './lostAccess';
import { LapseBanner, LockedScreen } from '../components/LapseGate';
import { PickActiveBusinessDialog } from '../components/PickActiveBusinessDialog';
import { WhereLoggingStartsDialog } from '../components/WhereLoggingStartsDialog';
import { IssueOfferProvider } from '../components/IssueOffer';
import { billingGateOf } from '../data/trialPrompt';
import { mayOpenPath, roleLandingPath } from '../data/roleAccess';
import { pickShellOverlay } from '../data/filters';
import { useSignOut } from './useSignOut';
import { trackPortal, trackWelcomeStepOpened } from '../analytics/portalAnalytics';
import { Scene } from '../components/Scene';
import { readLastProfile, rememberLastProfile, resolveLandingProfileId } from './landingProfile';
import { useShownName } from '../data/businessName';

/**
 * Everything behind sign-in (mut-43-auth-states.md S1, S2, S11, S12). Once the
 * person is known, a failed refetch of `/v1/me` keeps them in place: identity is
 * not a figure, and each view guards its own figures.
 */
export function AuthGate() {
  const me = useQuery(meQuery);
  const adoptAccountLocale = useAdoptAccountLocale();
  const locale = me.data?.user.locale;

  // Before paint, so the signed-in view never shows a frame in the wrong language (MUT-209)
  useLayoutEffect(() => {
    if (locale) adoptAccountLocale(locale);
  }, [locale, adoptAccountLocale]);

  // MUT-686 D18: the language picker updates the account's language only while an account is signed in
  const signedInAccount = !!me.data;
  useEffect(() => {
    setPortalSignedIn(signedInAccount);
    return () => setPortalSignedIn(false);
  }, [signedInAccount]);

  // An operator who isn't linked yet keeps the console (the server does too), never their own books.
  const path = useRouterState({ select: (s) => s.location.pathname });
  const owesLink = me.data?.barmajiyatRequired === true && !(me.data.user.operator && isOperatorPath(path));

  // Whom the portal has been shown to since /v1/me last had an answer (adjusted during render, not in an effect,
  // react-hooks v7). A session that starts over (the cache cleared by a sign-out) starts it over too.
  const [shownFor, setShownFor] = useState<string | null>(null);
  const userId = me.data?.user.id ?? null;
  if (!me.data && shownFor !== null) setShownFor(null);
  if (me.data && !me.data.user.closure && !owesLink && me.data.terms?.accepted !== false && shownFor !== userId) setShownFor(userId);
  const shellShown = userId !== null && shownFor === userId;

  // MUT-333: a closing account sees only the closing page (the server refuses everything else); before the terms,
  // since a person leaving needn't accept new ones to keep or leave.
  if (me.data?.user.closure) return <AccountClosingPage me={me.data} />;
  // No Barmajiyat account, no MTB3A (Basel, 30 December 2026): in place of the portal, one that was open included.
  if (owesLink) return <BarmajiyatDoorPage />;
  // MUT-324: someone behind on the terms reads and accepts them before anything else; null never asks.
  // MUT-346: once the portal has been open, terms that change ask in a dialog above it instead, so an open drawer
  // and its draft survive. Before that (boot, sign-in) the step stays the page, with nothing loading behind it.
  if (me.data?.terms?.accepted === false && !shellShown) return <TermsUpdatePage version={me.data.terms.version} />;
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
  return <BootUnreachable onRetry={() => void me.refetch()} retrying={me.isFetching} />;
}

/**
 * Nobody is signed in: go to sign-in, remembering where they were headed, the
 * query too (a mail's `/?billing=true` comes back as it was, MUT-2544). The
 * location is read once, at mount; while the navigation is pending this
 * component still renders with the *new* location, and reading it then would
 * make `next` point at sign-in itself.
 */
function RedirectToSignIn() {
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
  // MUT-2553: with the sidebar on, office staff who only submit expenses land like anyone else
  const noDesk = usePortalNav() && onlySubmitsToOffice(me);
  // An accountant lands on the desk; their own books sit behind the desk's "My books". A mail's drawer link keeps its profile.
  // MUT-1552: an office member lands on the desk as well, whatever their role; the office is one of their profiles.
  if (!noDesk && (isAccountantRole(me) || officeOf(me) !== null) && Object.keys(overlay).length === 0) return <Navigate to="/client-books" replace />;
  // MUT-2569: with submitting to an office their only work, "/" is the office's Expenses, or Personal while the office is
  // locked. A profile they chose as their default still wins (ADR-638), and a mail's drawer link keeps its profile.
  const office = noDesk && !me.user.defaultProfileId && Object.keys(overlay).length === 0 ? submitterOfficeOf(me) : null;
  if (office) {
    const personal = me.profiles.find((p) => p.isPersonalDefault);
    if (billingGateOf(me, office) !== 'locked') return <Navigate to={roleLandingPath(office) as never} replace />;
    if (personal) return <Navigate to={`/p/${personal.id}` as never} replace />;
  }
  return <FirstProfileRedirect to="" />;
}

/** MUT-2553: the desk's own address, from an old link or the address bar, for someone with nothing to work there. */
export function DeskGate({ children }: { children: ReactNode }) {
  const me = useMe();
  return usePortalNav() && onlySubmitsToOffice(me) ? <Navigate to="/" replace /> : children;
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
 * person signs in and comes back.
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
 * the gate sends them to sign-in and back here. `?from=welcome` counts one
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
  const bizName = useShownName();
  const me = useMe();
  const nav = usePortalNav();
  // A boolean select: ProfileLayout re-renders when the person enters or leaves the You page, not on every search change
  const onYouPage = useLocation({ select: (location) => isYouPath(location.pathname) || isProfilePagePath(location.pathname) || (placeOf(location.pathname) === 'business' && location.pathname.endsWith('/business')) });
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
    if (profile) remember(profile.id, bizName(profile));
  }, [profile, remember, bizName]);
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
       <CoreTermsOverlay profile={profile}>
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
                {nav && <CreateHost profile={profile} />}
                {nav && <FoundHost profile={profile} />}
              </IssueOfferProvider>
            )}
          </Fragment>
        </HostedShell>
       </CoreTermsOverlay>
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
  const bizName = useShownName();
  const t = useT();
  const navigate = useNavigate();
  const { profiles } = useMe();
  const first = profiles[0];
  if (!first) return <NoProfilesBody />;
  return (
    <div className="hp-empty">
      <h2>{t('hosted.auth.unavailable.title')}</h2>
      <Button onClick={() => void navigate({ to: `/p/${first.id}` })}>{t('hosted.auth.unavailable.goTo', { name: bizName(first) })}</Button>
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
