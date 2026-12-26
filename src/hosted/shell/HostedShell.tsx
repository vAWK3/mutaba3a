import { useWaitingOn } from '../data/waitingQueries';
import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';
import { syncPortalUsage } from '../analytics/portalAnalytics';
import { USAGE_CONSENT_ID } from '../consent/catalog';
import { useUsageAskShown } from '../consent/useUsageAsk';
import { MomentsProvider } from '../moments/MomentsProvider';
import { UsageAskMoment } from '../moments/UsageAskMoment';
import { ReceiptAiAskMoment } from '../moments/ReceiptAiAskMoment';
import { setReporterUser } from '../observability/errorReporting';
import type { HostedProfile } from '../api/client';
import { ClientBooksIcon, HomeIcon } from '../../components/icons/generated';
import { billingGateOf } from '../data/trialPrompt';
import { isAccountantRole } from '../pages/client-books/clientBooksRules';
import { officeOf } from '../pages/client-books/managerRules';
import { useMe } from '../session/me';
import { useMoneyInOn } from '../data/moneyIn';
import { AccountDrawers } from './AccountDrawers';
import { destinationOf, destinationPath } from './destinations';
import { destinationsFor } from '../data/roleAccess';
import { ProfileDrawers } from './ProfileDrawers';
import { TrialWelcomeOpener } from './TrialWelcomeOpener';
import { PilotWelcomeOpener } from './PilotWelcomeOpener';
import { SaveMomentHost } from '../components/SaveMoment/SaveMoment';
import { TipSaveCardHost } from '../moments/TipCard';
import { PilotMilestones } from './PilotMilestones';
import { PilotRecapMoment } from './PilotRecapMoment';
import { PilotStarterMoment } from './PilotStarterMoment';
import { TesterCohort } from './TesterCohort';
import { ProfileChip } from './ProfileChip';
import { SpecialCorner } from './SpecialCorner';
import { specialItems } from './specialItems';
import { ProfileSheet } from './ProfileSheet';
import { useReviewWaiting } from '../data/reviewQueries';
import { useTp } from '../../lib/i18n/plural';
import { YouIsland } from './YouIsland';
import { NotificationBell } from './NotificationBell';
import { isProfilePagePath, isYouPath } from './youRoutes';
import { usePortalNav } from '../session/features';
import { PortalNav } from './nav/PortalNav';
import { PlusMenu } from './create/PlusMenu';

/**
 * `HostedShell` (hosted-portal.md §7.1, MUT-426): no sidebar and no header bar. Three glass objects float over the
 * page: the Reports corner icon (MUT-424 eng D2), the pill with home and the four destinations (MUT-424, ADR-192, MUT-1430 ADR-486: Home, Income,
 * Expenses, Customers; everything else one level in or in the ✦ Special menu; MUT-657 put home first) and the You island (the profile, and the way to the You page). DOM
 * order is their reading order on both layouts, so the keyboard meets Reports, the tabs, then the island. One DOM for
 * every width: CSS puts the pill at the top on a desktop and at the bottom on a phone. The page still scrolls the
 * document, and reserves the chrome's space, so nothing is hidden at rest. There is no "+ Add" menu: the one create
 * action in the portal is the expense drawer, opened from the Expenses list itself. Signed in or out, the sections are
 * the same (MUT-287, epic MUT-284 decision 4).
 */

/** MUT-448: the account-level Reports (the Glance). */
const GLANCE_PATH = '/reports';
/** MUT-562: the accountant's Client books desk, outside any profile. */
const CLIENT_BOOKS_PATH = '/client-books';

/**
 * `pill` (MUT-562): a page outside any profile can bring its own pill (the desk's "Client books | My books"); a
 * profile's four destinations show otherwise.
 */
export function HostedShell(props: { profile: HostedProfile | null; children: ReactNode; pill?: ReactNode }) {
  // MUT-1226: the moments arbiter's client wraps the whole shell, so the asks inside it (and the pages' own) can ask it.
  return (
    <MomentsProvider hasProfile={props.profile !== null}>
      <Frame {...props} />
    </MomentsProvider>
  );
}

/** MUT-2540: the sidebar with `portal_nav` on, the pill and its corners otherwise. */
function Frame(props: { profile: HostedProfile | null; children: ReactNode; pill?: ReactNode }) {
  return usePortalNav() ? <NavFrame profile={props.profile}>{props.children}</NavFrame> : <ShellFrame {...props} />;
}

/** What every frame starts: the person's usage choice and the crash reports' user. Returns whether to ask about usage. */
function useShellStart(): boolean {
  const me = useMe();
  const userId = me.user.id;
  // MUT-155: another account's choice is reset; a stored "on" starts counting this visit.
  // MUT-1115: the server's copy of the person's answer decides, and whether to ask; one read of `/v1/me`, nothing extra.
  const usageConsent = me.consents?.find((consent) => consent.id === USAGE_CONSENT_ID) ?? null;
  useEffect(() => {
    void syncPortalUsage(userId, usageConsent);
  }, [userId, usageConsent]);
  // MUT-149: crash reports carry the internal user id, nothing else about the person (AC3, eng D5)
  useEffect(() => {
    setReporterUser(userId);
  }, [userId]);
  return useUsageAskShown();
}

function NavFrame({ profile, children }: { profile: HostedProfile | null; children: ReactNode }) {
  const t = useT();
  const me = useMe();
  const askUsage = useShellStart();
  const open = profile !== null && billingGateOf(me, profile) === 'open';
  const onGlance = useLocation({ select: (location) => location.pathname === GLANCE_PATH });
  return (
    <div className={askUsage ? 'hp-shell hp-shell--nav hp-shell-consent' : 'hp-shell hp-shell--nav'}>
      <div className="hp-chrome" role="navigation" aria-label={t('hosted.brand')}>
        <PortalNav profile={profile} add={open ? <PlusMenu profile={profile} /> : undefined} />
      </div>
      <main className="hp-page">{children}</main>
      <ShellLayers profile={profile} askUsage={askUsage} sheet={<ProfileSheet active={onGlance ? null : profile} />} />
    </div>
  );
}

function ShellFrame({ profile, children, pill }: { profile: HostedProfile | null; children: ReactNode; pill?: ReactNode }) {
  const t = useT();
  const me = useMe();
  const pathname = useLocation({ select: (location) => location.pathname });
  const onGlance = pathname === GLANCE_PATH;
  // MUT-1389: the profile chip is on a profile's pages and the Glance; never on the You pages (the person's) or the operator console.
  // MUT-1657: nor on a profile's settings page, which names its own profile (a chip there could name another one).
  const chip = profile !== null && !isYouPath(pathname) && !isProfilePagePath(pathname) && !pathname.startsWith('/operator');
  // MUT-424 (E6): one map lights the destination, so /receivables lights Owed without being nested under it
  const lit = destinationOf(pathname);
  // MUT-1630: a dot on the Home pill while To review has items, on every page but Home and To review itself
  const tp = useTp();
  // MUT-2542: the sidebar carries its own count, so the dot is not read there
  const waitingOn = useWaitingOn();
  // MUT-2622: You's Income reads Money in.
  const moneyIn = useMoneyInOn(profile);
  const waiting = useReviewWaiting(profile?.id, waitingOn || lit === 'home' || pathname.endsWith('/review'));
  // MUT-361: a LOCKED profile has one page (ProfileLayout's LockedScreen), so no sections to move between.
  const sections = profile !== null && billingGateOf(me, profile) !== 'locked';
  // MUT-1430, MUT-1661: the ✦ More corner (Reports is its first row, so it always shows on a profile that is not locked)
  const special = sections && profile !== null && specialItems(profile).length > 0;
  // MUT-562 (13246): the Client books corner while any client is listed (active, or ended and not yet removed)
  const onDesk = pathname === CLIENT_BOOKS_PATH || pathname.startsWith(`${CLIENT_BOOKS_PATH}/`);
  // The corner is the accountant role's, with or without a client yet (the phone's tab does the same); a grant alone does not open the desk.
  const clientBooks = isAccountantRole(me) || officeOf(me) !== null;
  const askUsage = useShellStart();

  return (
    <div className={askUsage ? 'hp-shell hp-shell-consent' : 'hp-shell'}>
      {/* One landmark for the whole chrome, so Reports and the island sit in one too (axe region); the pill is its
          own "Sections" nav inside it */}
      <nav className="hp-chrome" aria-label={t('hosted.brand')}>
        <div className="hp-fade hp-fade-top" />
        <div className="hp-fade hp-fade-bottom" />
        {special && <SpecialCorner profile={profile} first />}
        {clientBooks && (
          <Link
            to={CLIENT_BOOKS_PATH}
            className={`hp-client-books-corner hp-glass press${special ? ' hp-corner-slot-2' : ' hp-corner-first'}`}
            aria-label={t('hosted.clientBooks.corner')}
            aria-current={onDesk ? 'page' : undefined}
          >
            {/* Decorative: the link's label says Client books (MUT-558's drawn icon) */}
            <span aria-hidden="true" className="hp-corner-icon">
              <ClientBooksIcon size={18} />
            </span>
          </Link>
        )}
        <div className="hp-chrome-bar">
          {pill}
          {!pill && (chip || sections) && (
            <div className={sections ? "hp-pillrow" : "hp-pillrow hp-pillrow--solo"}>
              {/* MUT-1389: the profile chip at the pill's start; its sheet is under the drawers below. A locked profile has
                  no sections, and the chip is then the way to the person's other profiles. */}
              {chip && <ProfileChip profile={profile} glance={onGlance} />}
              {sections && (
                <nav className="hp-pill hp-glass" aria-label={t('hosted.shell.sections')}>
                  {/* MUT-305 (DR2): a firm submitter's nav is Expenses only */}
                  {destinationsFor(profile).map((destination) => (
                    <Link
                      key={destination.key}
                      to={destinationPath(profile.id, destination.key)}
                      // TanStack adds aria-current to any active link; exact keeps that to the destination's own page,
                      // where `lit` agrees, so home's bare /p/:id isn't lit on every page under it.
                      activeOptions={{ exact: true, includeSearch: false }}
                      className={[destination.key === 'home' ? 'hp-tab-home' : '', lit === destination.key ? 'hp-tab-on' : ''].filter(Boolean).join(' ') || undefined}
                      aria-current={lit === destination.key ? 'page' : undefined}
                      // MUT-657 (E-2): on a phone home is its icon only, so the label names it there
                      aria-label={destination.key === 'home' ? (waiting > 0 ? `${t('hosted.destinations.home')}, ${tp('hosted.review.count', waiting)}` : t('hosted.destinations.home')) : undefined}
                    >
                      {destination.key === 'home' && (
                        <span className="hp-tab-icon" aria-hidden="true">
                          <HomeIcon size={18} />
                        </span>
                      )}
                      <span className="hp-tab-label">{t(moneyIn && destination.key === 'income' ? 'hosted.moneyIn.title' : `hosted.destinations.${destination.key}`)}</span>
                      {destination.key === 'home' && <span className="hp-home-dot" data-on={waiting > 0 ? 'true' : 'false'} aria-hidden="true" />}
                    </Link>
                  ))}
                </nav>
              )}
            </div>
          )}
          {/* MUT-1389: the You island is the person only (Account, Notifications, App, Help); the profile is the chip's */}
          <NotificationBell />
          <YouIsland profile={profile} />
        </div>
      </nav>
      <main className="hp-page">
        {children}
      </main>
      <ShellLayers profile={profile} askUsage={askUsage} sheet={chip && <ProfileSheet active={onGlance ? null : profile} />} />
    </div>
  );
}

/** Everything over the page, the same in both frames: the asks and moments, then the drawers opened by URL. */
function ShellLayers({ profile, askUsage, sheet }: { profile: HostedProfile | null; askUsage: boolean; sheet: ReactNode }) {
  return (
    <>
      {/* MUT-1115: the usage ask (MUT-155's banner, replaced), a drawer on Home until answered. MUT-1226: the moments arbiter
          chooses when (consent.usage_analytics); with it off, the ask shows as it always did. */}
      {askUsage && <UsageAskMoment />}
      {/* MUT-1647: the AI reading ask over Home, the start screen (people who signed up before) or the Home drawer; nothing unless the arbiter chose it. */}
      {profile && <ReceiptAiAskMoment approach="start" />}
      {profile && <ReceiptAiAskMoment approach="home" />}
      {/* MUT-183: New profile / Manage profiles, opened by URL from the chip's sheet or the empty state. */}
      <ProfileDrawers active={profile} />
      {/* MUT-1389: the profile chip's sheet (`?profiles=1`). */}
      {sheet}
      {/* MUT-237: Change password and the other account drawers, opened by URL from You › Account. */}
      <AccountDrawers />
      {/* MUT-418: the first-run trial step for a first sign-in that didn't come through /setup. */}
      {profile && <TrialWelcomeOpener />}
      {/* MUT-755: the pilot Welcome, once per account. */}
      {profile && <PilotWelcomeOpener />}
      {/* Pilot milestones: the first scan and the first invoice. */}
      <PilotMilestones />
      {/* MUT-1694: the pilot cohort on every analytics event while the person is on a pilot. */}
      <TesterCohort />
      {/* MUT-1697: the recap sheet at 7 days, once; nothing unless the arbiter chose it. */}
      {profile && <PilotRecapMoment />}
      {profile && <PilotStarterMoment />}
      {/* MUT-628: the save confirmation over the expense and income drawers. */}
      <SaveMomentHost />
      {/* MUT-1248: the tip card after a save (after main, so landmark navigation reaches it); nothing unless the arbiter chose a tip for after_save. */}
      <TipSaveCardHost />
    </>
  );
}
