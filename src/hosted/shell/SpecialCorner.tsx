import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { AllocationCheckIcon, ChequeIcon, ConvertIcon, InsightsIcon, MatterIcon, ReceiptIcon, SpecialIcon, StatementIcon, TaxInvoiceIcon, TripIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { BudgetGlyph, GeneralLedgerGlyph, IssueDocumentGlyph } from '../components/DirectionalIcons';
import type { HostedProfile } from '../api/client';
import { trackMoreItemOpened, type MoreItem } from '../analytics/profileSettingsAnalytics';
import { startQuickEntry, useQuickEntryCompletion } from '../analytics/quickEntryAnalytics';
import { useMe } from '../session/me';
import { useProfileDrawers } from './ProfileDrawers';
import { backOf, sectionOf } from './youRoutes';
import { useTaxAuthorityConnected } from '../data/allocationCheckQueries';
import { omitShellOverlay } from '../data/filters';
import { specialItems, specialPath, type SpecialItem, type SpecialItemId } from './specialItems';
import { QUICK_ENTRY_TEXT, quickEntriesFor, quickEntryTarget, type QuickEntryId } from './quickEntries';
import { useQuickEntryFacts } from './useQuickEntryFacts';

/**
 * The ✦ More corner (MUT-1430, ADR-486; MUT-1661: Reports is its first row): a butter corner that opens a menu, never a page.
 * MUT-1935 (option A): the Add tiles, three across, start something (each opens its drawer); under them the rows, each a
 * link to a page that already has its own URL: an icon and a name. The menu's state is the URL key `?special=1`
 * (Back closes it, as `?profiles=1` does the chip's sheet). A popover under the corner on a desktop, a bottom sheet on a
 * phone (one DOM, CSS decides). A menu: focus goes to the first tile or row, the arrow keys walk them (left and right
 * follow the reading direction), Escape, Tab and a tap outside close it and give focus back to the corner.
 */

export const SPECIAL_CORNER_ID = 'hp-special';
export const SPECIAL_MENU_ID = 'hp-special-menu';

const ICONS = { insights: InsightsIcon, budget: BudgetGlyph, ledger: GeneralLedgerGlyph, convert: ConvertIcon, trip: TripIcon, matter: MatterIcon } as const;

/** The phone's tile icons (`quick_entry_block.dart`), from the generated set. */
const ENTRY_ICONS: Record<QuickEntryId, typeof ReceiptIcon> = {
  issue_document: IssueDocumentGlyph,
  invoice: TaxInvoiceIcon,
  cheque_in: ChequeIcon,
  cheque_out: ChequeIcon,
  expense: ReceiptIcon,
  statement: StatementIcon,
  allocation_check: AllocationCheckIcon,
};

/** The contract's name for each row (`more_item_opened.item`); the Projects row keeps `groups` (the phone's value, MUT-1458). */
const EVENT_ITEM: Record<SpecialItemId, MoreItem> = { reports: 'reports', budget: 'budget', ledger: 'ledger', exchange: 'exchange', groups: 'groups', matters: 'matters', projects: 'groups', events: 'events' };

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
  const items = specialItems(profile, useMe().user.features);
  useQuickEntryCompletion();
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
  const entries = quickEntriesFor(useQuickEntryFacts(profile));
  const drawers = useProfileDrawers();
  const navigate = useNavigate();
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

  // A tile closes the menu and opens its drawer: over this page (Issue document), or on the page that owns it. The
  // menu's history entry is replaced, so Back from the drawer returns to the page the menu was opened on.
  const openEntry = (id: QuickEntryId) => {
    trackMoreItemOpened(id);
    startQuickEntry(id);
    const target = quickEntryTarget(profileId, id, connected);
    if ('overlay' in target) void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...omitShellOverlay(prev), [target.overlay]: true }), replace: true } as never);
    else void navigate({ to: target.to, search: target.search, replace: true } as never);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    const rows = [...(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const rtl = document.documentElement.dir === 'rtl';
    const step = event.key === 'ArrowDown' || event.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 1 : event.key === 'ArrowUp' || event.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? -1 : 0;
    const target = step !== 0 ? (at + step + rows.length) % rows.length : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : -1;
    if (target === -1) return;
    event.preventDefault();
    rows[target].focus();
  };

  return (
    <div className="hp-sheet-layer">
      <div className="hp-sheet-scrim" onClick={dismiss} aria-hidden="true" />
      <div ref={panelRef} id={SPECIAL_MENU_ID} role="menu" aria-label={t('hosted.special.label')} className="hp-special-menu" style={anchor} onKeyDown={onKeyDown}>
        {entries.length > 0 && (
          <div className="hp-special-tiles">
            {entries.map((id) => {
              const Icon = ENTRY_ICONS[id];
              return (
                <button key={id} type="button" role="menuitem" className="hp-special-tile press" data-entry={id} onClick={() => openEntry(id)}>
                  <span className="hp-special-row-icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <span className="hp-special-tile-name">{t(`hosted.special.${QUICK_ENTRY_TEXT[id]}.name`)}</span>
                </button>
              );
            })}
          </div>
        )}
        {items.map((item) => {
          const Icon = ICONS[item.icon];
          const reports = item.id === 'reports';
          // Reports: lit on the Glance and on a profile's own Reports address; pressed on the Glance it returns to where it came from
          const current = reports && (onGlance || sectionOf(pathname) === 'reports');
          const to = reports && onGlance ? (backOf(backParam) ?? `/p/${profileId}`) : specialPath(profileId, item.id);
          return (
            <Link
              key={item.id}
              to={to}
              {...(reports && !onGlance ? { search: { back: pathname } } : {})}
              role="menuitem"
              className="hp-special-row press"
              aria-current={current ? 'page' : undefined}
              onClick={() => trackMoreItemOpened(EVENT_ITEM[item.id])}
            >
              <span className="hp-special-row-icon" aria-hidden="true">
                <Icon size={20} />
              </span>
              <span className="hp-you-row-label">{reports ? t('hosted.reports.title') : item.id === 'ledger' ? t('hosted.ledgerBooks.tab') : t(`hosted.special.${item.id}.name`)}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
