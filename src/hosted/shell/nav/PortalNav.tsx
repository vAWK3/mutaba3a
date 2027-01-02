import { ConversationButton } from '../../conversations/ConversationButton';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { GridIcon } from '../../../components/icons/generated';
import { useT } from '../../../lib/i18n/core';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { trackNavPlaceOpened } from '../../analytics/navAnalytics';
import type { HostedProfile } from '../../api/client';
import { officeOf } from '../../pages/client-books/managerRules';
import { useMe } from '../../session/me';
import { useDotPhase, useSupportUnread } from '../../support/useSupport';
import { NotificationBell } from '../NotificationBell';
import { ProfileChip } from '../ProfileChip';
import { keepTabInside } from '../focusLoop';
import { PortalSearch } from '../search/PortalSearch';
import { initialsOf } from '../initials';
import { isYouPath, settingsPath } from '../youRoutes';
import { noteAddress, useCameFrom } from './cameFrom';
import { PLACE_ICONS } from './placeIcons';
import { useNavSections, type NavItem, type NavModel } from './useNavSections';
import './nav.css';
import { useShownName } from '../../data/businessName';

/**
 * The portal's frame with `portal_nav` on (MUT-2540, ADR-757, the approved sidebar design): a bar on top with the
 * business switcher, + (`add`), the bell and the person, and beside the page a sidebar of places. Below 900 px the
 * sidebar gives way to a bar at the bottom: the first places, +, and All places. What is listed comes from `places.ts`;
 * nothing here knows a role. The page still scrolls the document, as before.
 */
export const NARROW_NAV_QUERY = '(max-width: 899px)';
const GLANCE_PATH = '/reports';
const ALL_ID = 'hp-nav-all';
const ALL_BUTTON_ID = 'hp-nav-all-button';

/** `add` is the + (MUT-2541), drawn in the top bar or, on a narrow screen, in the middle of the bottom bar. */
export function PortalNav({ profile, add }: { profile: HostedProfile | null; add?: ReactNode }) {
  const bizName = useShownName();
  const t = useT();
  const me = useMe();
  const narrow = useMediaQuery(NARROW_NAV_QUERY);
  const model = useNavSections(profile);
  const href = useLocation({ select: (location) => location.href });
  const pathname = useLocation({ select: (location) => location.pathname });
  useEffect(() => noteAddress(href), [href]);
  const office = officeOf(me);
  const officeProfile = me.profiles.find((candidate) => candidate.id === office?.profileId);
  const deskName = officeProfile ? bizName(officeProfile) : t('hosted.clientBooks.title');
  const waiting = model.sections.flatMap((section) => section.items).find((item) => item.id === 'waiting');

  return (
    <>
      <div className="hp-topbar">
        {(profile !== null || me.profiles.length > 0) && <ProfileChip profile={profile} glance={!model.desk && (profile === null || pathname === GLANCE_PATH)} name={model.desk ? deskName : undefined} />}
        {!narrow && <PortalSearch profile={profile} model={model} />}
        <span className="hp-topbar-space" />
        {narrow && <PortalSearch profile={profile} model={model} icon />}
        {!narrow && add}
        {narrow && waiting && <WaitingLink item={waiting} current={model.lit === 'waiting'} />}
        <ConversationButton profile={profile} glance={pathname === GLANCE_PATH} desk={model.desk} />
        <NotificationBell />
        <PersonLink profileId={profile?.id ?? null} />
      </div>
      {model.sections.length > 0 && (narrow ? <BottomBar model={model} add={add} /> : <Sidebar model={model} />)}
    </>
  );
}

function useItemProps(item: NavItem, current: boolean, layout: 'sidebar' | 'bar' | 'all') {
  const t = useT();
  const label = t(item.label);
  return {
    label,
    link: {
      to: item.to,
      ...(item.search ? { search: item.search } : {}),
      // The router marks a link current only on its own exact address, where `current` agrees
      activeOptions: { exact: true, includeSearch: item.to.startsWith('/client-books') },
      className: `hp-nav-link press${current ? ' hp-nav-on' : ''}`,
      'aria-current': current ? ('page' as const) : undefined,
      'aria-label': item.count > 0 ? (item.id === 'waiting' || item.id === 'unassigned' || item.id === 'books' ? `${label}, ${item.count}` : `${label}, ${item.count} ${t('hosted.msg.client.unread')}`) : undefined,
      'data-place': item.id,
      onClick: () => trackNavPlaceOpened(item.id, layout),
    },
  };
}

function Count({ value }: { value: number }) {
  return value > 0 ? (
    <span className="hp-count-badge" aria-hidden="true">
      {value}
    </span>
  ) : null;
}

function PlaceLink({ item, current, layout, onOpen }: { item: NavItem; current: boolean; layout: 'sidebar' | 'bar' | 'all'; onOpen?: () => void }) {
  const { label, link } = useItemProps(item, current, layout);
  const Icon = PLACE_ICONS[item.icon];
  const { onClick, ...rest } = link;
  return (
    <Link
      {...(rest as object)}
      to={item.to}
      onClick={() => {
        onClick();
        onOpen?.();
      }}
    >
      <span className="hp-nav-icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="hp-nav-name">{label}</span>
      <Count value={item.count} />
    </Link>
  );
}

/** The groups as headed lists: the same markup in the sidebar and in All places. */
function Sections({ model, layout, onOpen }: { model: NavModel; layout: 'sidebar' | 'all'; onOpen?: () => void }) {
  const t = useT();
  return model.sections.map(({ group, items }) => {
    const headed = group !== 'top' && group !== 'business';
    const id = `hp-nav-${layout}-${group}`;
    return (
      <div key={group} className={`hp-nav-group hp-nav-group--${group}`}>
        {headed && (
          <h2 id={id} className="hp-nav-heading">
            {t(`hosted.nav.groups.${group}`)}
          </h2>
        )}
        <ul aria-labelledby={headed ? id : undefined}>
          {items.map((item) => (
            <li key={item.id}>
              <PlaceLink item={item} current={model.lit === item.id} layout={layout} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      </div>
    );
  });
}

function Sidebar({ model }: { model: NavModel }) {
  const t = useT();
  return (
    <nav className="hp-sidebar" aria-label={t('hosted.shell.sections')}>
      <Sections model={model} layout="sidebar" />
    </nav>
  );
}

function BottomBar({ model, add }: { model: NavModel; add?: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const all = model.sections.flatMap((section) => section.items);
  const items = model.bar.flatMap((id) => all.filter((item) => item.id === id));
  const rest = all.some((item) => !items.includes(item));
  // + sits in the middle: two places before it, the third after
  const before = items.slice(0, 2);
  const after = items.slice(2);
  const close = () => {
    setOpen(false);
    document.getElementById(ALL_BUTTON_ID)?.focus();
  };
  return (
    <>
      <nav className="hp-bottombar" aria-label={t('hosted.shell.sections')}>
        {before.map((item) => (
          <PlaceLink key={item.id} item={item} current={model.lit === item.id} layout="bar" />
        ))}
        {add}
        {after.map((item) => (
          <PlaceLink key={item.id} item={item} current={model.lit === item.id} layout="bar" />
        ))}
        {rest && (
          <button type="button" id={ALL_BUTTON_ID} className="hp-nav-link press" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? ALL_ID : undefined} aria-label={t('hosted.nav.all')} onClick={() => setOpen(!open)}>
            <span className="hp-nav-icon" aria-hidden="true">
              <GridIcon size={20} />
            </span>
            <span className="hp-nav-name">{t('hosted.nav.allShort')}</span>
          </button>
        )}
      </nav>
      {open && <AllPlaces model={model} onClose={close} onOpen={() => setOpen(false)} />}
    </>
  );
}

/** Every place, grouped, in a sheet from the bottom. Escape, a tap outside and a place all close it. */
function AllPlaces({ model, onClose, onOpen }: { model: NavModel; onClose: () => void; onOpen: () => void }) {
  const t = useT();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('a')?.focus();
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab' && panel.current) keepTabInside(event, panel.current);
  };
  return (
    <div className="hp-sheet-layer">
      <div className="hp-sheet-scrim" onClick={onClose} aria-hidden="true" />
      <div ref={panel} id={ALL_ID} role="dialog" aria-modal="true" aria-label={t('hosted.nav.all')} className="hp-nav-sheet hp-nav-all" onKeyDown={onKeyDown}>
        <Sections model={model} layout="all" onOpen={onOpen} />
      </div>
    </div>
  );
}

/** Narrow: Waiting for you keeps its count in sight, beside the bell. */
function WaitingLink({ item, current }: { item: NavItem; current: boolean }) {
  const t = useT();
  const { link } = useItemProps(item, current, 'bar');
  const Icon = PLACE_ICONS[item.icon];
  return (
    <Link {...(link as object)} to={item.to} className={`hp-topbar-button press${current ? ' hp-nav-on' : ''}`} aria-label={link['aria-label'] ?? t(item.label)}>
      <span aria-hidden="true" className="hp-corner-icon">
        <Icon size={20} />
      </span>
      <Count value={item.count} />
    </Link>
  );
}

/** The person: their Settings, and on Settings the way back to the page they came from. The dot is a team reply not read yet (MUT-1384). */
function PersonLink({ profileId }: { profileId: string | null }) {
  const t = useT();
  const { user } = useMe();
  const dot = useDotPhase(useSupportUnread());
  const onSettings = useLocation({ select: (location) => isYouPath(location.pathname) });
  const back = useCameFrom('settings', profileId ? `/p/${profileId}` : '/');
  return (
    <Link to={onSettings ? back.to : settingsPath(profileId)} search={(onSettings ? back.search : undefined) as never} className={`hp-island press${onSettings ? ' hp-island-on' : ''}`} aria-label={t('hosted.settings.title')} aria-current={onSettings ? 'page' : undefined}>
      <span className="hp-avatar hp-island-avatar" aria-hidden="true">
        {initialsOf(user.displayName)}
      </span>
      {dot && <span className={`hp-island-dot hp-dot-${dot}`} role="img" aria-label={t('hosted.shell.attention')} />}
    </Link>
  );
}
