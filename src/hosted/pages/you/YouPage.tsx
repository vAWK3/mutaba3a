import { useT } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { SectionTabs } from '../../components/SectionTabs';
import { useGetStarted } from '../../data/getStartedQueries';
import { useMe } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { initialsOf } from '../../shell/initials';
import { youPath, type YouPart, type YouSearch } from '../../shell/youRoutes';
import { YouAccount } from './YouAccount';
import { YouApp } from './YouApp';
import { YouEnd } from './YouEnd';
import { YouGetStarted } from './YouGetStarted';
import { YouHelp } from './YouHelp';
import { YouNotifications } from './YouNotifications';
import { useDotPhase, useSupportUnread } from '../../support/useSupport';

/**
 * The You page (MUT-425, epic MUT-423 round 4 variation 3): who you are, then Account · Notifications · App · Help, one
 * part at a time so no part is ever long. MUT-1389 (Model 2): the page is the person's only; the profiles and what
 * belongs to a profile moved to the profile chip's sheet, and Help joined. Each part is its own route, so the tabs are links that carry `from` (eng D2/D3) and
 * the island's `back` (MUT-426 D7), and every row opens the shell's existing drawer by its URL key (ProfileDrawers,
 * AccountDrawers): no drawer of its own.
 * MUT-676: a fourth part, Get started, when the person has steps (`YouGetStarted`).
 * `profile` is null on the profile-less `/you` (no profile yet, or one the person lost: eng D3).
 */
export function YouPage({ part, profile, search }: { part: YouPart; profile: HostedProfile | null; search: YouSearch }) {
  const t = useT();
  const profileId = profile?.id ?? null;
  // MUT-676: Get started is offered only where it has steps to list (never on this device, never to an accountant with a grant)
  const getStarted = (useGetStarted().data?.steps?.length ?? 0) > 0;
  // MUT-1384 (AC14): the Help tab carries the island's reply dot
  const helpDot = useDotPhase(useSupportUnread());
  const tabs = [
    { to: youPath(profileId, 'account'), label: t('hosted.you.parts.account') },
    { to: youPath(profileId, 'notifications'), label: t('hosted.you.parts.notifications') },
    { to: youPath(profileId, 'app'), label: t('hosted.you.parts.app') },
    { to: youPath(profileId, 'help'), label: t('hosted.you.parts.help'), ...(helpDot ? { dot: { phase: helpDot, label: t('hosted.shell.attention') } } : {}) },
    ...(getStarted ? [{ to: youPath(profileId, 'get-started'), label: t('hosted.you.parts.getStarted') }] : []),
  ].map((tab) => ({ ...tab, search: { ...(search.from ? { from: search.from } : {}), ...(search.back ? { back: search.back } : {}) } }));

  return (
    <div className="hp-you">
      <YouHeader />
      <SectionTabs variant="segmented" label={t('hosted.you.title')} tabs={tabs} />
      {part === 'account' && <YouAccount profile={profile} search={search} />}
      {part === 'notifications' && <YouNotifications />}
      {part === 'end' && <YouEnd />}
      {part === 'app' && <YouApp profile={profile} />}
      {part === 'help' && <YouHelp />}
      {part === 'get-started' && <YouGetStarted profileId={profileId} />}
    </div>
  );
}

function YouHeader() {
  const t = useT();
  const { user } = useMe();
  const local = useIsLocalMode();
  return (
    <header className="hp-you-head">
      <span className="hp-avatar hp-avatar--large" aria-hidden="true">
        {initialsOf(user.displayName)}
      </span>
      <div className="hp-you-who">
        <h1 className="hp-you-name" dir="auto">
          {local ? t('hosted.local.onThisDevice') : user.displayName}
        </h1>
        {!local && <small dir="ltr">{user.email}</small>}
      </div>
    </header>
  );
}
