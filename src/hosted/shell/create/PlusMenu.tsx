import { useCallback, useEffect, useRef, type ComponentType, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import {
  AddIcon, AllocationCheckIcon, ChequeIcon, ClientIcon, ConvertIcon, EmployeesIcon, ExpenseIcon, FileIcon, GoalIcon, IncomeIcon, MatterIcon,
  StatementIcon, TaxInvoiceIcon, TripIcon, UploadIcon,
} from '../../../components/icons/generated';
import type { IconProps } from '../../../components/icons/generated/types';
import { useT } from '../../../lib/i18n/core';
import { trackCreateMenuOpened } from '../../analytics/navAnalytics';
import { trackMoreItemOpened } from '../../analytics/profileSettingsAnalytics';
import { startQuickEntry, useQuickEntryCompletion } from '../../analytics/quickEntryAnalytics';
import type { HostedProfile } from '../../api/client';
import { DeliveryNoteGlyph, QuoteGlyph, TruckGlyph } from '../../components/DirectionalIcons';
import { omitShellOverlay } from '../../data/filters';
import { useProfileDrawers } from '../ProfileDrawers';
import { placeOf } from '../places';
import { createGroupsFor, createLabel, type CreateId } from './createEntries';
import { useCreateFacts } from './useCreateFacts';

/**
 * + (MUT-2541): a menu that only makes things. Its state is `?special=1`, the address the ✦ menu used, so Back closes it.
 * Picking an entry puts its form over the page in the menu's place in history: Back from the form is the page. A menu:
 * the arrows walk it, Escape, Tab and a tap outside close it, and focus returns to the button.
 */
const BUTTON_ID = 'hp-plus';
const MENU_ID = 'hp-plus-menu';

/** A bill has no icon of its own in the set yet, so it shows none. */
const ICONS: Partial<Record<CreateId, ComponentType<IconProps>>> = {
  issue_document: TaxInvoiceIcon,
  quote: QuoteGlyph,
  delivery_note: DeliveryNoteGlyph,
  invoice: FileIcon,
  income: IncomeIcon,
  expense: ExpenseIcon,
  cheque_in: ChequeIcon,
  cheque_out: ChequeIcon,
  conversion: ConvertIcon,
  statement: StatementIcon,
  receipt: UploadIcon,
  customer: ClientIcon,
  supplier: TruckGlyph,
  employee: EmployeesIcon,
  goal: GoalIcon,
  set_aside: GoalIcon,
  project: MatterIcon,
  event: TripIcon,
  allocation_check: AllocationCheckIcon,
};

export function PlusMenu({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const drawers = useProfileDrawers();
  const pathname = useLocation({ select: (location) => location.pathname });
  useQuickEntryCompletion();
  const open = drawers.state.special === true;
  const toggle = () => {
    if (open) return drawers.close();
    trackCreateMenuOpened(placeOf(pathname) ?? 'none');
    drawers.openSpecial();
  };
  return (
    <>
      <button type="button" id={BUTTON_ID} className="hp-plus press" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? MENU_ID : undefined} aria-label={t('hosted.nav.new')} onClick={toggle}>
        <AddIcon size={20} aria-hidden="true" />
        <span className="hp-plus-name">{t('hosted.nav.new')}</span>
      </button>
      {open && <Menu profile={profile} />}
    </>
  );
}

function Menu({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const drawers = useProfileDrawers();
  const navigate = useNavigate();
  const panel = useRef<HTMLDivElement>(null);
  const facts = useCreateFacts(profile);
  const groups = createGroupsFor(facts);
  const first = groups[0]?.ids[0];

  const dismiss = useCallback(() => {
    drawers.close();
    document.getElementById(BUTTON_ID)?.focus();
  }, [drawers]);

  // The first entry may arrive once the server has said what is on; focus waits for it, and never moves again
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !first) return;
    placed.current = true;
    panel.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [first]);

  const pick = (id: CreateId) => {
    trackMoreItemOpened(id, 'plus');
    startQuickEntry(id, 'plus');
    void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...omitShellOverlay(prev), create: id }), replace: true } as never);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const rtl = document.documentElement.dir === 'rtl';
    const next = rtl ? 'ArrowLeft' : 'ArrowRight';
    const previous = rtl ? 'ArrowRight' : 'ArrowLeft';
    const target =
      event.key === 'ArrowDown' || event.key === next ? (at + 1) % items.length
      : event.key === 'ArrowUp' || event.key === previous ? (at - 1 + items.length) % items.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : -1;
    if (target < 0 || items.length === 0) return;
    event.preventDefault();
    items[target].focus();
  };

  return (
    <div className="hp-sheet-layer">
      <div className="hp-sheet-scrim" onClick={dismiss} aria-hidden="true" />
      <div ref={panel} id={MENU_ID} role="menu" aria-label={t('hosted.nav.new')} className="hp-nav-sheet hp-plus-menu" onKeyDown={onKeyDown}>
        {groups.map(({ group, ids }) => (
          <div key={group} role="group" aria-label={groups.length > 1 ? t(`hosted.nav.create.groups.${group}`) : undefined}>
            {groups.length > 1 && (
              <p className="hp-nav-heading" aria-hidden="true">
                {t(`hosted.nav.create.groups.${group}`)}
              </p>
            )}
            <div className="hp-plus-grid">
              {ids.map((id) => {
                const Icon = ICONS[id];
                return (
                  <button key={id} type="button" role="menuitem" className="hp-plus-item press" data-create={id} onClick={() => pick(id)}>
                    {Icon && (
                      <span className="hp-nav-icon" aria-hidden="true">
                        <Icon size={20} />
                      </span>
                    )}
                    {t(createLabel(id, facts.kind, facts.moneyIn))}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
