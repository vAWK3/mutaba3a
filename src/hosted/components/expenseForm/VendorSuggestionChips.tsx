import { useRef, useState, type KeyboardEvent } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { VendorSuggestion } from '../../api/client';
import { formatDecimal } from '../../format/DecimalAmount';

/**
 * MUT-1031 (epic MUT-1027, ADR-525; ux §9.1, F6-F10, F14): up to three vendor chips under the empty Vendor input of the
 * Record expense drawer. A chip shows the vendor's usual amount while Amount is empty; one click accepts (the caller
 * fills what is empty), the lit chip is clicked again to undo. One Tab stop (roving tabindex), arrows walk the chips in
 * reading direction, Enter/Space accepts. The order never changes while a chip is hovered, focused or pressed: a new
 * ranking waits until the pointer and focus have left the group. Names are cut at 180 px by CSS; the full name is the
 * `title` and the accessible name.
 */
export interface VendorSuggestionChipsProps {
  items: VendorSuggestion[];
  /** The accepted vendor's id: its chip is lit (`aria-pressed`). */
  activeId: string | null;
  /** Amount is empty: chips carry the vendor's usual amount. */
  showAmounts: boolean;
  onAccept: (vendor: VendorSuggestion, rank: number) => void;
  onUndo: () => void;
}

export function VendorSuggestionChips({ items, activeId, showAmounts, onAccept, onUndo }: VendorSuggestionChipsProps) {
  const { t, language } = useLanguage();
  const groupRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(items);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [press, setPress] = useState(false);
  const [cursor, setCursor] = useState(0);
  // A new ranking replaces the shown order only while nothing is under the pointer or focus (adjusting state during render).
  if (!(hover || focus || press) && shown !== items) setShown(items);

  const buttons = () => Array.from(groupRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = groupRef.current?.closest('[dir]')?.getAttribute('dir') === 'rtl';
    const next = rtl ? 'ArrowLeft' : 'ArrowRight';
    const previous = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (event.key !== next && event.key !== previous && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const last = shown.length - 1;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? last : Math.min(last, Math.max(0, cursor + (event.key === next ? 1 : -1)));
    setCursor(target);
    buttons()[target]?.focus();
  };
  const tabbable = Math.min(cursor, Math.max(0, shown.length - 1));

  return (
    <div
      ref={groupRef}
      className="hp-vendor-chips"
      role="group"
      aria-label={t('hosted.expenses.drawer.vendorChips')}
      onKeyDown={onKeyDown}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false);
        setPress(false);
      }}
      onFocus={() => setFocus(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocus(false);
      }}
      onPointerDown={() => setPress(true)}
      onPointerUp={() => setPress(false)}
    >
      {shown.map((vendor, index) => {
        const lit = vendor.id === activeId;
        const usual = showAmounts && !lit && vendor.usualAmount ? formatDecimal(vendor.usualAmount.amount, vendor.usualAmount.currency, language) : null;
        const label = usual ? t('hosted.expenses.drawer.vendorChipAmount', { name: vendor.name, amount: usual }) : t('hosted.expenses.drawer.vendorChip', { name: vendor.name });
        return (
          <button
            key={vendor.id}
            type="button"
            className="hp-vendor-chip"
            aria-pressed={lit}
            aria-label={label}
            title={label}
            tabIndex={index === tabbable ? 0 : -1}
            onFocus={() => setCursor(index)}
            onClick={() => (lit ? onUndo() : onAccept(vendor, index + 1))}
          >
            <bdi className="hp-vendor-chip-name">{vendor.name}</bdi>
            {usual && (
              <bdi className="hp-vendor-chip-amount" dir="ltr">
                {usual}
              </bdi>
            )}
          </button>
        );
      })}
    </div>
  );
}
