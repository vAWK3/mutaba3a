import { Fragment, useEffect } from 'react';
import { Link, Navigate } from '@tanstack/react-router';
import { BellIcon, PrivacyIcon } from '../../../components/icons/generated';
import { useT } from '../../../lib/i18n/core';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import type { HostedProfile } from '../../api/client';
import { trackSettingsOpened } from '../../analytics/settingsAnalytics';
import { LanguageControl } from '../../components/Brand';
import { YouAccountantMessagesRow } from '../../components/YouAccountantMessagesRow';
import { RowButton, RowGroup, RowNavLink } from '../../components/YouRows';
import { useGetStarted } from '../../data/getStartedQueries';
import { billingRowOf } from '../../data/trialPrompt';
import { useMe } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { initialsOf } from '../../shell/initials';
import { settingsPath, type SettingsGroup, type YouSearch } from '../../shell/youRoutes';
import { useNavigate } from '@tanstack/react-router';
import { useDotPhase, useSupportUnread } from '../../support/useSupport';
import { YouEnd } from './YouEnd';
import { YouGetStarted } from './YouGetStarted';
import { YouHelp } from './YouHelp';
import { YouNotifications } from './YouNotifications';
import { AboutPane, PlanPane, PrivacyPane, SecurityPane, WaysPane, useBillingRowText } from './SettingsPanes';
import { LOCAL_GROUPS as LOCAL_GROUP_LIST } from './settingsRows';

const NARROW_QUERY = '(max-width: 759px)';

/** The groups the list names, in order (Get started, Help and Sign out have their own places in it). */
const LIST_GROUPS = ['security', 'plan', 'notifications', 'privacy', 'ways', 'about'] as const satisfies readonly SettingsGroup[];

/**
 * MUT-1577 (ADR-49x, epic MUT-1404; replaces the You page of MUT-425/MUT-1389): Settings, one list behind the You island, the
 * same order as the phone: person card, Language, Get started (while there are steps), the groups, Help, Sign out or close
 * account. At 760 px and wider the open group sits beside the list (Sign-in & security by default); below it the list is
 * the page and a group opens as its own route with a back link. Signed out on this device: Language, Privacy & data,
 * About and Help only. `profile` is null on the profile-less `/settings`.
 */
export function SettingsPage({ group, profile, search }: { group: SettingsGroup | null; profile: HostedProfile | null; search: YouSearch }) {
  const t = useT();
  const local = useIsLocalMode();
  const profileId = profile?.id ?? null;
  const steps = useGetStarted();
  // MUT-1384 (AC14): the Help row carries the island's reply dot
  const helpDot = useDotPhase(useSupportUnread());
  const hasSteps = !local && (steps.data?.steps?.length ?? 0) > 0;
  // Below 760 px a group is its own page with a back link; beside the list there is nothing to go back to.
  const narrow = useMediaQuery(NARROW_QUERY);
  const shown: SettingsGroup = group ?? (local ? 'privacy' : 'security');
  const kept = { ...(search.from ? { from: search.from } : {}), ...(search.back ? { back: search.back } : {}) };

  // One opening per screen: the list on the bare route, else the group.
  useEffect(() => {
    trackSettingsOpened(group ?? 'list');
  }, [group]);

  // A group this device does not show is not offered by address either.
  if (local && group !== null && !LOCAL_GROUP_LIST.includes(group) && group !== 'help') return <Navigate to={settingsPath(profileId)} replace />;

  const groups = local ? LIST_GROUPS.filter((g) => LOCAL_GROUP_LIST.includes(g)) : LIST_GROUPS;
  const getStartedLink = { to: settingsPath(profileId, 'get-started'), search: kept, current: shown === 'get-started' };

  return (
    <div className="hp-settings" data-view={group === null ? 'list' : 'group'} data-testid="settings">
      <nav className="hp-settings-list" aria-label={t('hosted.settings.title')}>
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
          {local && <SignInRow />}
          {groups.map((g) => (
            <Fragment key={g}>
              <GroupLink group={g} profileId={profileId} profile={profile} kept={kept} current={shown === g} />
              {/* MUT-1658 (ux R1, D8): what the person's accountants sent, after Notifications */}
              {g === 'notifications' && !local && <YouAccountantMessagesRow />}
            </Fragment>
          ))}
          <RowNavLink label={t('hosted.settings.help')} to={settingsPath(profileId, 'help')} search={kept} current={shown === 'help'} {...(helpDot ? { dot: { phase: helpDot, label: t('hosted.shell.attention') } } : {})} />
        </RowGroup>
        {!local && (
          <RowGroup>
            <RowNavLink label={t('hosted.settings.end')} to={settingsPath(profileId, 'end')} search={kept} current={shown === 'end'} />
          </RowGroup>
        )}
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

function PersonCard() {
  const t = useT();
  const { user } = useMe();
  const local = useIsLocalMode();
  return (
    <header className="hp-you-head hp-settings-person">
      <span className="hp-avatar hp-avatar--large" aria-hidden="true">
        {initialsOf(user.displayName)}
      </span>
      <div className="hp-you-who">
        <p className="hp-you-name" dir="auto">
          {local ? t('hosted.local.onThisDevice') : user.displayName}
        </p>
        {!local && <small dir="ltr">{user.email}</small>}
      </div>
    </header>
  );
}

function SignInRow() {
  const t = useT();
  const navigate = useNavigate();
  return <RowButton tone="action" label={t('hosted.settings.signIn')} onClick={() => void navigate({ to: '/sign-in' })} />;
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
