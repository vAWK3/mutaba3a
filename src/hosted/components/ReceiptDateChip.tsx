import { DateInput } from '../../components/ui/DateInput';
import { useLanguage } from '../../lib/i18n/core';
import { useMediaQuery } from '../../lib/motion/mediaQuery';
import { usePopover } from '../shell/usePopover';
import { WIDE_QUERY, type DateChoice } from '../data/receiptFilters';
import { orderedRange, presetOffered, RECEIPT_DATE_PRESETS, rangeLabel, rangeOf, type ReceiptDatePreset, type VatRhythm } from '../lib/receiptDatePresets';

/**
 * MUT-1334: one date filter of the Receipts page, "Invoice date" or "Added": a chip that opens a popover from itself
 * (desktop) or a bottom sheet (tablet and phone) with the presets, each beside its real range, a custom From/To, and on
 * Invoice date "No date yet". The chip shows the chosen range and carries its own remove button. Hidden choices
 * (the VAT preset on a rhythm that has none) are not offered.
 */
export interface ReceiptDateChipProps {
  /** `inv` offers "No date yet". */
  kind: 'inv' | 'added';
  label: string;
  value: DateChoice;
  today: string;
  vat: VatRhythm;
  onChange: (next: DateChoice) => void;
}

const PRESET_KEYS: Record<ReceiptDatePreset, string> = {
  thisMonth: 'hosted.receipts.library.preset.thisMonth',
  lastMonth: 'hosted.receipts.library.preset.lastMonth',
  vat: 'hosted.receipts.library.preset.vat',
  thisYear: 'hosted.receipts.library.preset.thisYear',
};

export function ReceiptDateChip({ kind, label, value, today, vat, onChange }: ReceiptDateChipProps) {
  const { t, language } = useLanguage();
  const wide = useMediaQuery(WIDE_QUERY);
  const { open, close, toggle, buttonRef, panelRef } = usePopover<HTMLButtonElement>();
  const active = value !== null;
  const range = value && value !== 'none' ? rangeOf(value, today, vat) : null;
  const shown = value === 'none' ? t('hosted.receipts.library.preset.noDate') : range ? rangeLabel(range, language) : null;
  const custom = value && value !== 'none' && !value.preset ? value : null;
  // A half-set custom range stays in the URL, so the inputs are the URL's: no state of their own.
  const from = custom?.from ?? '';
  const to = custom?.to ?? '';

  const choose = (next: DateChoice) => {
    onChange(next);
    if (wide) close();
  };
  const setCustom = (nextFrom: string, nextTo: string) => {
    const ordered = orderedRange(nextFrom || undefined, nextTo || undefined);
    onChange(ordered.from || ordered.to ? ordered : null);
  };

  const checked = (preset: ReceiptDatePreset) => Boolean(value && value !== 'none' && value.preset === preset);
  return (
    <span className={`hp-datechip ${active ? 'hp-datechip-on' : ''}`} data-filter={kind}>
      <button ref={buttonRef} type="button" className="hp-datechip-button press" aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
        {shown ? t('hosted.receipts.library.filter.value', { label, value: shown }) : label}
      </button>
      {active && (
        <button type="button" className="hp-datechip-remove press" aria-label={t('hosted.receipts.library.filter.remove', { label })} onClick={() => onChange(null)}>
          <span aria-hidden="true">×</span>
        </button>
      )}
      {open && (
        <div ref={panelRef} role="dialog" aria-label={label} className={`hp-datechip-panel ${wide ? 'hp-datechip-popover' : 'hp-datechip-sheet'}`}>
          <div role="menu" aria-label={label} className="hp-datechip-options">
            <button type="button" role="menuitemradio" aria-checked={!active} className="hp-datechip-option press" onClick={() => choose(null)}>
              {t('hosted.receipts.library.preset.any')}
            </button>
            {RECEIPT_DATE_PRESETS.filter((preset) => presetOffered(preset, vat)).map((preset) => (
              <button key={preset} type="button" role="menuitemradio" aria-checked={checked(preset)} className="hp-datechip-option press" onClick={() => choose({ preset })}>
                <span>{t(PRESET_KEYS[preset])}</span>
                <bdi className="hp-datechip-range">{rangeLabel(rangeOf({ preset }, today, vat) ?? {}, language)}</bdi>
              </button>
            ))}
            {kind === 'inv' && (
              <button type="button" role="menuitemradio" aria-checked={value === 'none'} className="hp-datechip-option hp-datechip-option-none press" onClick={() => choose('none')}>
                {t('hosted.receipts.library.preset.noDate')}
              </button>
            )}
          </div>
          <fieldset className="hp-datechip-custom">
            <legend>{t('hosted.receipts.library.preset.custom')}</legend>
            <label>
              <span>{t('hosted.receipts.library.preset.from')}</span>
              <DateInput value={from} onChange={(e) => setCustom(e.target.value, to)} />
            </label>
            <label>
              <span>{t('hosted.receipts.library.preset.to')}</span>
              <DateInput value={to} onChange={(e) => setCustom(from, e.target.value)} />
            </label>
          </fieldset>
          {!wide && (
            <button type="button" className="hp-datechip-done press" onClick={() => close()}>
              {t('hosted.receipts.library.done')}
            </button>
          )}
        </div>
      )}
    </span>
  );
}
