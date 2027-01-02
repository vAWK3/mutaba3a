import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { ProfileLogo } from '../components/ProfileLogo';
import { RowButton, RowGroup } from '../components/YouRows';
import { SettingsIcon } from '../../components/icons/generated';
import { profileMarkOf } from '../data/profileRules';
import { useMe } from '../session/me';
import { isVisibleProfile } from '../data/visibleProfiles';
import { usePersonalVisibility } from '../session/personalVisibility';
import { PROFILE_CHIP_ID, PROFILE_SHEET_ID } from './ProfileChip';
import { useProfileDrawers } from './ProfileDrawers';
import { keepTabInside } from './focusLoop';
import { NewProfileRow } from './NewProfileRow';
import { switchTarget } from './profileSwitch';
import { navSwitchTarget } from './nav/navSwitch';
import { useDeskOpen } from './nav/useNavSections';
import { isDeskPath, navKindOf } from './places';
import { usePortalNav } from '../session/features';
import { officeOf } from '../pages/client-books/managerRules';
import { profilePagePath } from './youRoutes';
import type { ProfileSettingsEntry } from '../analytics/profileSettingsAnalytics';
import { doorTarget } from '../conversations/conversationRules';
import { useConversationDrawers } from '../conversations/useConversationDrawers';
import { useConversationsOn, useProfileConversations, useStartConversation, useUnreadByProfile } from '../conversations/useConversations';
import { useDotPhase } from '../support/useSupport';
import { useShownName } from '../data/businessName';

/**
 * The profile chip's sheet (MUT-1389, Model 2; MUT-1658): every profile with one mark (Yours, Co-owned, Personal, Member; a
 * firm's invitation says Invited) and, on each other profile, a gear to its settings page; then the open profile's
 * settings (the door) and New profile. What «This profile» and Manage profiles held lives on that page (MUT-1657). A popover under the chip on a desktop and a bottom sheet on a phone
 * (one DOM, CSS decides). Its state is the URL key `?profiles=1` (Back closes it), so the old You › Profiles address can
 * open it. A dialog: focus goes in, Tab stays in, the arrow keys walk the profiles, Escape and a tap outside close it and
 * give focus back to the chip. `active` is null on the Glance's cross-profile page only when no profile is open.
 */

/**
 * Where the sheet's start edge and top go to sit under the chip; only the desktop layout reads them (the phone's is a
 * bottom sheet). Measured once when the sheet mounts, which is when it opens.
 */
function chipAnchor(): CSSProperties | undefined {
  const chip = document.getElementById(PROFILE_CHIP_ID);
  if (!chip) return undefined;
  const rect = chip.getBoundingClientRect();
  const rtl = document.documentElement.dir === 'rtl';
  return { '--hp-sheet-x': `${rtl ? window.innerWidth - rect.right : rect.left}px`, '--hp-sheet-top': `${rect.bottom + 8}px` } as CSSProperties;
}

/** The sheet's fade before the settings page takes over (MUT-1658 AC3). */
const SHEET_FADE_MS = 150;

export function ProfileSheet({ active }: { active: HostedProfile | null }) {
  const drawers = useProfileDrawers();
  if (!drawers.state.profiles) return null;
  return <OpenSheet active={active} />;
}

function OpenSheet({ active }: { active: HostedProfile | null }) {
  const bizName = useShownName();
  const t = useT();
  const me = useMe();
  const drawers = useProfileDrawers();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  // MUT-2540: with the sidebar on, this sheet only switches: settings live on Business, and the accountant's desk is a row of its own.
  const nav = usePortalNav();
  const deskOpen = useDeskOpen() && nav;
  const office = me.profiles.find((profile) => profile.id === officeOf(me)?.profileId);
  const panelRef = useRef<HTMLDivElement>(null);
  const [anchor] = useState(chipAnchor);
  const conversations = useConversationDrawers();
  const conversationsOn = useConversationsOn();
  const unread = useUnreadByProfile();
  // MUT-1712 (alternative A): «من محاسبك» with a count, never on Personal. MUT-1732: also with an active accountant and no
  // conversation yet; the one there could be starts empty, with the composer.
  const listed = useProfileConversations(active && conversationsOn && !active.isPersonalDefault && active.type !== 'PERSONAL' ? active.id : null).data;
  const door = doorTarget(listed?.threads ?? [], listed?.startable ?? []);
  const start = useStartConversation();
  const openDoor = () => {
    if (!active) return;
    if (door.kind === 'thread') conversations.openThread(door.id, 'list');
    else if (door.kind === 'start') start.mutate({ profileId: active.id, grantId: door.grantId, place: 'chip' });
    else if (door.kind === 'list') conversations.openList(active.id);
  };
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  /** The sheet fades out (150 ms) and the page takes over; Reduce motion skips the wait. */
  const openSettings = (profile: HostedProfile, entry: Exclude<ProfileSettingsEntry, 'deeplink'>) => {
    if (!active) return;
    const go = () => void navigate({ to: profilePagePath(active.id, profile.id), search: { entry } as never });
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return go();
    setLeaving(true);
    timer.current = window.setTimeout(go, SHEET_FADE_MS);
  };
  // MUT-2125: a hidden Personal is not listed (the open one stays, so a direct link still reads), and its last row brings it back.
  const personalVisibility = usePersonalVisibility();
  const listedProfiles = me.profiles.filter((profile) => nav || isVisibleProfile(me, profile) || profile.id === active?.id);
  // MUT-2455: with the sidebar on, You comes first, hidden before or not, then the businesses
  const you = nav ? listedProfiles.find((profile) => navKindOf(profile) === 'you') : undefined;
  const businesses = listedProfiles.filter((profile) => profile !== you);
  const others = !you || businesses.length > 0 || deskOpen || (me.invitations ?? []).length > 0 || (me.teamNoAccess ?? []).length > 0;

  const dismiss = useCallback(() => {
    drawers.close();
    document.getElementById(PROFILE_CHIP_ID)?.focus();
  }, [drawers]);

  // Focus goes in: the open profile's row, else the first
  useEffect(() => {
    const panel = panelRef.current;
    const start = panel?.querySelector<HTMLElement>('[data-profile-row][aria-current="true"]') ?? panel?.querySelector<HTMLElement>('[data-profile-row]');
    start?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (!panel) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      dismiss();
      return;
    }
    if (event.key === 'Tab') {
      keepTabInside(event, panel);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const rows = [...panel.querySelectorAll<HTMLElement>('[data-profile-row]')];
      const at = rows.indexOf(document.activeElement as HTMLElement);
      if (at === -1) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      rows[(at + step + rows.length) % rows.length].focus();
    }
  };

  const profileRow = (profile: HostedProfile) => {
    const current = profile.id === active?.id;
    const row = (
      <RowButton
        key={profile.id}
        current={current}
        lead={
          <span className="hp-check" aria-hidden="true">
            {current ? '✓' : ''}
          </span>
        }
        label={
          <span className="hp-option-line">
            <ProfileLogo profile={profile} />
            <span dir="auto">{nav && navKindOf(profile) === 'you' ? t('hosted.nav.you') : bizName(profile)}</span>
          </span>
        }
        tail={
          <>
            {(unread.get(profile.id) ?? 0) > 0 && !current && <ConversationDot />}
            <span className="hp-profile-mark">{t(`hosted.shell.chip.mark.${profileMarkOf(profile)}`)}</span>
          </>
        }
        profileRow
        onClick={() => void navigate({ to: nav ? navSwitchTarget(pathname, profile, me.user.features) : switchTarget(pathname, profile.id, profile) })}
      />
    );
    if (current || !active || nav) return row;
    // MUT-1658: a quiet gear opens that profile's settings without switching the work profile.
    return (
      <div key={profile.id} className="hp-profile-row-gear">
        {row}
        <button type="button" className="hp-profile-gear press" aria-label={t('hosted.shell.chip.settingsOf', { name: bizName(profile) })} onClick={() => openSettings(profile, 'gear')}>
          <SettingsIcon size={20} />
        </button>
      </div>
    );
  };

  return (
    <div className="hp-sheet-layer">
      <div className="hp-sheet-scrim" onClick={dismiss} aria-hidden="true" />
      <div
        ref={panelRef}
        id={PROFILE_SHEET_ID}
        role="dialog"
        aria-modal="true"
        aria-label={t(nav ? 'hosted.nav.switch' : 'hosted.shell.chip.sheet')}
        className="hp-sheet"
        data-leaving={leaving || undefined}
        style={anchor}
        onKeyDown={onKeyDown}
      >
        {you && <RowGroup>{profileRow(you)}</RowGroup>}
        {others && (
          <RowGroup label={you && businesses.length > 0 ? t('hosted.nav.businesses') : undefined}>
            {businesses.map(profileRow)}
            {deskOpen && (
              <RowButton
                current={isDeskPath(pathname)}
                lead={
                  <span className="hp-check" aria-hidden="true">
                    {isDeskPath(pathname) ? '✓' : ''}
                  </span>
                }
                label={<span dir="auto">{office ? bizName(office) : t('hosted.clientBooks.title')}</span>}
                tail={<span className="hp-profile-mark">{t('hosted.nav.office')}</span>}
                profileRow
                onClick={() => void navigate({ to: '/client-books' })}
              />
            )}
            {/* MUT-1130 (MUT-306): a firm that invited this person; the row reopens "Join {firm}?" */}
            {(me.invitations ?? []).map((invitation) => (
              <RowButton
                key={invitation.id}
                lead={<span className="hp-check" aria-hidden="true" />}
                label={
                  <span className="hp-option-line">
                    <span dir="auto">{bizName({ name: invitation.firmName, names: invitation.firmNames })}</span>
                  </span>
                }
                tail={<span className="hp-profile-mark">{t('hosted.members.invited')}</span>}
                onClick={() => void navigate({ to: '/firm-invite', search: { id: invitation.id } })}
              />
            ))}
            {/* BAR-69 (ux.md §3.2): a business whose team the person is on with no MTB3A role stays in view, greyed, never opened. */}
            {(me.teamNoAccess ?? []).map((row) => (
              <RowButton
                key={`team-${row.id}`}
                inert
                className="hp-profile-no-access"
                lead={<span className="hp-check" aria-hidden="true" />}
                label={
                  <span className="hp-option-line">
                    <span dir="auto">{row.name ?? t('hosted.shell.chip.unnamed')}</span>
                  </span>
                }
                tail={<span className="hp-profile-mark">{t('hosted.shell.chip.noAccess')}</span>}
                onClick={() => undefined}
              />
            ))}
            {!nav && personalVisibility.hidden && (
              <RowButton tone="action" label={t('hosted.personalVisibility.show')} inert={personalVisibility.show.isPending} onClick={() => personalVisibility.show.mutate()} />
            )}
          </RowGroup>
        )}
        <RowGroup>
          {!nav && active && door.kind !== 'none' && (
            <RowButton
              label={t('hosted.msg.client.title')}
              tail={(unread.get(active.id) ?? 0) > 0 ? <span className="hp-profile-mark" data-testid="sheet-conversations-count">{unread.get(active.id)}</span> : undefined}
              onClick={openDoor}
            />
          )}
          {!nav && active && <RowButton tone="action" label={t('hosted.shell.chip.settingsOf', { name: bizName(active) })} onClick={() => openSettings(active, 'chip')} />}
          <NewProfileRow />
        </RowGroup>
      </div>
    </div>
  );
}


/** The unread dot on another profile's row: settles in once; Reduce motion shows it at once (CSS). */
function ConversationDot() {
  const t = useT();
  const phase = useDotPhase(true);
  return <span className={`hp-support-unread-dot${phase === 'in' ? ' hp-dot-in' : ''}`} role="img" aria-label={t('hosted.msg.client.unread')} data-testid="sheet-profile-dot" />;
}
