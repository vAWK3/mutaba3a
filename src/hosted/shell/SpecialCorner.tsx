import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { AllocationCheckIcon, ConvertIcon, InsightsIcon, SpecialIcon, TripIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { trackMoreItemOpened, type MoreItem } from '../analytics/profileSettingsAnalytics';
import { useProfileDrawers } from './ProfileDrawers';
import { backOf, sectionOf } from './youRoutes';
import { useTaxAuthorityConnected } from '../data/allocationCheckQueries';
import { specialItems, specialPath, specialSearch, type SpecialItem, type SpecialItemId } from './specialItems';

/**
 * The ✦ More corner (MUT-1430, ADR-486; MUT-1661: Reports is its first row): a butter corner that opens a menu, never a page. Each row is a
 * link to a page that already has its own URL: an icon, a name and one line. The menu's state is the URL key `?special=1`
 * (Back closes it, as `?profiles=1` does the chip's sheet). A popover under the corner on a desktop, a bottom sheet on a
 * phone (one DOM, CSS decides). A menu: focus goes to the first row, the arrow keys walk the rows, Escape, Tab and a tap
 * outside close it and give focus back to the corner. Nothing renders when no row applies.
 */

export const SPECIAL_CORNER_ID = 'hp-special';
export const SPECIAL_MENU_ID = 'hp-special-menu';

const ICONS = { insights: InsightsIcon, convert: ConvertIcon, allocation: AllocationCheckIcon, trip: TripIcon } as const;

/** The contract's name for each row (`more_item_opened.item`). */
const EVENT_ITEM: Record<SpecialItemId, MoreItem> = { reports: 'reports', exchange: 'exchange', allocation: 'allocation_check', groups: 'groups' };

/** The Glance's address; a second press on its row returns to the page it was opened from (MUT-448). */
const GLANCE_PATH = '/reports';

/** Where the menu's start edge and top go to sit under the corner; only the desktop layout reads them. */
function cornerAnchor(): CSSProperties | undefined {
  const corner = document.getElementById(SPECIAL_CORNER_ID);
  if (!corner) return undefined;
  const rect = corner.getBoundingClientRect();
  const rtl = document.documentElement.dir === 'rtl';
  return { '--hp-special-x': `${rtl ? window.innerWidth - rect.right : rect.left}px`, '--hp-special-top': `${rect.bottom + 8}px` } as CSSProperties;
}

export function SpecialCorner({ profile, first }: { profile: HostedProfile; first?: boolean }) {
  const t = useT();
  const drawers = useProfileDrawers();
  const items = specialItems(profile);
  if (items.length === 0) return null;
  const open = drawers.state.special === true;
  return (
    <>
      <button
        type="button"
        id={SPECIAL_CORNER_ID}
        className={`hp-special hp-glass press${first ? ' hp-corner-first' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? SPECIAL_MENU_ID : undefined}
        aria-label={t('hosted.special.label')}
        onClick={() => (open ? drawers.close() : drawers.openSpecial())}
      >
        <span aria-hidden="true" className="hp-corner-icon">
          <SpecialIcon size={20} />
        </span>
      </button>
      {open && <SpecialMenu profile={profile} items={items} />}
    </>
  );
}

function SpecialMenu({ profile, items }: { profile: HostedProfile; items: SpecialItem[] }) {
  const t = useT();
  const profileId = profile.id;
  const connected = useTaxAuthorityConnected(profile);
  const drawers = useProfileDrawers();
  const panelRef = useRef<HTMLDivElement>(null);
  const [anchor] = useState(cornerAnchor);
  const pathname = useLocation({ select: (location) => location.pathname });
  const backParam = useLocation({ select: (location) => (location.search as Record<string, unknown>).back });
  const onGlance = pathname === GLANCE_PATH;

  const dismiss = useCallback(() => {
    drawers.close();
    document.getElementById(SPECIAL_CORNER_ID)?.focus();
  }, [drawers]);

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    const rows = [...(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const target =
      event.key === 'ArrowDown' ? (at + 1) % rows.length : event.key === 'ArrowUp' ? (at - 1 + rows.length) % rows.length : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : -1;
    if (target === -1) return;
    event.preventDefault();
    rows[target].focus();
  };

  return (
    <div className="hp-sheet-layer">
      <div className="hp-sheet-scrim" onClick={dismiss} aria-hidden="true" />
      <div ref={panelRef} id={SPECIAL_MENU_ID} role="menu" aria-label={t('hosted.special.label')} className="hp-special-menu" style={anchor} onKeyDown={onKeyDown}>
        {items.map((item) => {
          const Icon = ICONS[item.icon];
          const reports = item.id === 'reports';
          // Reports: lit on the Glance and on a profile's own Reports address; pressed on the Glance it returns to where it came from
          const current = reports && (onGlance || sectionOf(pathname) === 'reports');
          const to = reports && onGlance ? (backOf(backParam) ?? `/p/${profileId}`) : specialPath(profileId, item.id, connected);
          const rowSearch = specialSearch(item.id, connected);
          return (
            <Link
              key={item.id}
              to={to}
              {...(reports && !onGlance ? { search: { back: pathname } } : rowSearch ? { search: rowSearch } : {})}
              role="menuitem"
              className="hp-special-row press"
              aria-current={current ? 'page' : undefined}
              onClick={() => trackMoreItemOpened(EVENT_ITEM[item.id])}
            >
              <span className="hp-special-row-icon" aria-hidden="true">
                <Icon size={20} />
              </span>
              <span className="hp-you-row-text">
                <span className="hp-you-row-label">{reports ? t('hosted.reports.title') : t(`hosted.special.${item.id}.name`)}</span>
                {!reports && <small>{t(`hosted.special.${item.id}.sub`)}</small>}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
