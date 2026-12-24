import { Fragment, useEffect } from 'react';
import { Link } from '@tanstack/react-router';
import { BellIcon, PrivacyIcon } from '../../../components/icons/generated';
import { useT } from '../../../lib/i18n/core';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import type { HostedProfile } from '../../api/client';
import { trackSettingsOpened } from '../../analytics/settingsAnalytics';
import { LanguageControl } from '../../components/Brand';
import { RowButton, RowGroup, RowNavLink } from '../../components/YouRows';
import { useGetStarted } from '../../data/getStartedQueries';
import { billingRowOf } from '../../data/trialPrompt';
import { usePortalNav } from '../../session/features';
import { useMe } from '../../session/me';
import { useSignOut } from '../../session/useSignOut';
import { initialsOf } from '../../shell/initials';
import { useCameFrom } from '../../shell/nav/cameFrom';
import { navKindOf } from '../../shell/places';
import { profilePagePath, settingsPath, type SettingsGroup, type YouSearch } from '../../shell/youRoutes';
import { useDotPhase, useSupportUnread } from '../../support/useSupport';
import { YouEnd } from './YouEnd';
import { YouGetStarted } from './YouGetStarted';
import { YouHelp } from './YouHelp';
import { YouNotifications } from './YouNotifications';
import { AboutPane, PlanPane, PrivacyPane, SecurityPane, WaysPane, useBillingRowText } from './SettingsPanes';

const NARROW_QUERY = '(max-width: 759px)';

/** The groups the list names, in order (Get started, Help and Sign out have their own places in it). */
const LIST_GROUPS = ['security', 'plan', 'notifications', 'privacy', 'ways', 'about'] as const satisfies readonly SettingsGroup[];

/**
 * MUT-1577 (ADR-49x, epic MUT-1404; replaces the You page of MUT-425/MUT-1389): Settings, one list behind the You island, the
 * same order as the phone: person card, Language, Get started (while there are steps), the groups, Help, Sign out or close
 * account. At 760 px and wider the open group sits beside the list (Sign-in & security by default); below it the list is
 * the page and a group opens as its own route with a back link. `profile` is null on the profile-less `/settings`.
 */
export function SettingsPage({ group, profile, search }: { group: SettingsGroup | null; profile: HostedProfile | null; search: YouSearch }) {
  const t = useT();
  const profileId = profile?.id ?? null;
  const steps = useGetStarted();
  // MUT-1384 (AC14): the Help row carries the island's reply dot
  const helpDot = useDotPhase(useSupportUnread());
  const hasSteps = (steps.data?.steps?.length ?? 0) > 0;
  // Below 760 px a group is its own page with a back link; beside the list there is nothing to go back to.
  const narrow = useMediaQuery(NARROW_QUERY);
  const shown: SettingsGroup = group ?? 'security';
  const nav = usePortalNav();
  const back = useCameFrom('settings', profileId ? `/p/${profileId}` : '/');
  const kept = { ...(search.from ? { from: search.from } : {}), ...(search.back ? { back: search.back } : {}) };

  // One opening per screen: the list on the bare route, else the group.
  useEffect(() => {
    trackSettingsOpened(group ?? 'list');
  }, [group]);

  const getStartedLink = { to: settingsPath(profileId, 'get-started'), search: kept, current: shown === 'get-started' };

  return (
    <div className="hp-settings" data-view={group === null ? 'list' : 'group'} data-testid="settings">
      <nav className="hp-settings-list" aria-label={t('hosted.settings.title')}>
        {nav && (
          <Link className="hp-link-button hp-profile-page-back" to={back.to} search={back.search as never}>
            ‹ {t('hosted.profilePage.back')}
          </Link>
        )}
        <PersonCard />
        <RowGroup>
          <div className="hp-you-row hp-you-row--static hp-settings-lang">
            <LanguageControl source="settings" />
          </div>
        </RowGroup>
        {hasSteps && (
          <RowGroup>
            <RowNavLink label={t('hosted.settings.getStarted')} {...getStartedLink} />
          </RowGroup>
        )}
        <RowGroup>
          {LIST_GROUPS.map((g) => (
            <Fragment key={g}>
              <GroupLink group={g} profileId={profileId} profile={profile} kept={kept} current={shown === g} />
            </Fragment>
          ))}
          <RowNavLink label={t('hosted.settings.help')} to={settingsPath(profileId, 'help')} search={kept} current={shown === 'help'} {...(helpDot ? { dot: { phase: helpDot, label: t('hosted.shell.attention') } } : {})} />
        </RowGroup>
        {/* MUT-2540: a profile with no Business page (Personal, a submitter's view of a firm) keeps its own settings here. */}
        {nav && profile && navKindOf(profile) !== 'business' && (
          <RowGroup>
            <RowNavLink label={t('hosted.shell.chip.settingsOf', { name: profile.name })} to={profilePagePath(profile.id, profile.id)} />
          </RowGroup>
        )}
        {nav && <SignOutRow />}
        <RowGroup>
          <RowNavLink label={t(nav ? 'hosted.closeAccount.menu' : 'hosted.settings.end')} to={settingsPath(profileId, 'end')} search={kept} current={shown === 'end'} />
        </RowGroup>
      </nav>
      <section className="hp-settings-pane" aria-labelledby="hp-settings-pane-title">
        {narrow && (
          <Link className="hp-link-button hp-settings-back" to={settingsPath(profileId)} search={kept}>
            {t('hosted.settings.back')}
          </Link>
        )}
        <h1 id="hp-settings-pane-title" className="hp-settings-pane-title">
          {titleOf(shown, t)}
        </h1>
        <Pane group={shown} profile={profile} profileId={profileId} />
      </section>
    </div>
  );
}

function titleOf(group: SettingsGroup, t: ReturnType<typeof useT>): string {
  if (group === 'help') return t('hosted.settings.help');
  if (group === 'end') return t('hosted.settings.end');
  if (group === 'get-started') return t('hosted.settings.getStarted');
  return t(`hosted.settings.group.${group}`);
}

function Pane({ group, profile, profileId }: { group: SettingsGroup; profile: HostedProfile | null; profileId: string | null }) {
  switch (group) {
    case 'security':
      return <SecurityPane />;
    case 'plan':
      return <PlanPane profile={profile} />;
    case 'notifications':
      return <YouNotifications />;
    case 'privacy':
      return <PrivacyPane />;
    case 'ways':
      return <WaysPane profile={profile} />;
    case 'about':
      return <AboutPane />;
    case 'help':
      return <YouHelp />;
    case 'get-started':
      return <YouGetStarted profileId={profileId} />;
    case 'end':
      return <YouEnd />;
  }
}

/** MUT-2540: Sign out is one press from Settings; closing the account keeps its own screen. */
function SignOutRow() {
  const t = useT();
  const { signOut, signingOut } = useSignOut();
  return (
    <RowGroup>
      <RowButton label={t('hosted.auth.signOut')} disabled={signingOut} onClick={() => void signOut()} />
    </RowGroup>
  );
}

function PersonCard() {
  const { user } = useMe();
  return (
    <header className="hp-you-head hp-settings-person">
      <span className="hp-avatar hp-avatar--large" aria-hidden="true">
        {initialsOf(user.displayName)}
      </span>
      <div className="hp-you-who">
        <p className="hp-you-name" dir="auto">
          {user.displayName}
        </p>
        <small dir="ltr">{user.email}</small>
      </div>
    </header>
  );
}

function GroupLink({ group, profileId, profile, kept, current }: { group: (typeof LIST_GROUPS)[number]; profileId: string | null; profile: HostedProfile | null; kept: Record<string, unknown>; current: boolean }) {
  const t = useT();
  const me = useMe();
  const planText = useBillingRowText(group === 'plan' ? billingRowOf(me, profile, new Date()) : null);
  return (
    <RowNavLink
      label={t(`hosted.settings.group.${group}`)}
      sub={group === 'plan' ? planText : undefined}
      lead={
        group === 'privacy' ? (
          <span className="hp-you-row-icon" aria-hidden="true">
            <PrivacyIcon size={22} />
          </span>
        ) : group === 'notifications' ? (
          <span className="hp-you-row-icon" aria-hidden="true">
            <BellIcon size={22} />
          </span>
        ) : undefined
      }
      to={settingsPath(profileId, group)}
      search={kept}
      current={current}
    />
  );
}
