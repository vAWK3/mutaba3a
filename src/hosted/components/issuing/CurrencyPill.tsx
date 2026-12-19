import { useId, useState } from 'react';
import { LockIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { currencyOptionLabel, type CurrencyLock } from '../../data/documentCurrency';

/**
 * MUT-1955 (Basel's pick B): the document's currency as a pill where the amounts are, on the Price column's head and by
 * the totals. A native select (the platform's own menu, keyboard and screen-reader support); the code always reads LTR.
 * Locked (from an income, a To collect, the original, a quote): a lock, the code and the lock's label; a tap shows one
 * line saying why it can't change (Q2), and `onLockedTap` counts it.
 */
export function CurrencyPill({
  currency,
  options,
  lock,
  onChange,
  onLockedTap,
  place,
  withLabel = false,
}: {
  currency: string;
  options: readonly string[];
  lock: CurrencyLock | null;
  onChange: (next: string) => void;
  onLockedTap: () => void;
  /** Where it sits: the lines' head or the totals (each pill has its own test id). */
  place: 'lines' | 'totals';
  /** The lines' pill names the lock and owns the one line; the totals' pill is the code alone. */
  withLabel?: boolean;
}) {
  const { t } = useLanguage();
  const id = useId();
  const [tipOpen, setTipOpen] = useState(false);
  if (lock) {
    const tap = () => {
      if (!tipOpen) onLockedTap();
      setTipOpen(!tipOpen);
    };
    return (
      <span className="hp-currency-locked">
        <button
          type="button"
          className="hp-currency-pill is-locked press"
          aria-expanded={withLabel ? tipOpen : undefined}
          aria-controls={withLabel && tipOpen ? `${id}-tip` : undefined}
          aria-label={`${t('hosted.issue.currency.label')}: ${currency}. ${t(`hosted.issue.currency.locked.${lock}`)}`}
          onClick={withLabel ? tap : undefined}
          disabled={!withLabel}
          data-testid={`issue-currency-${place}`}
          data-locked={lock}
        >
          <LockIcon size={14} aria-hidden="true" />
          <bdi dir="ltr">{currencyOptionLabel(currency)}</bdi>
        </button>
        {withLabel && <span className="hp-muted hp-currency-lock-label">{t(`hosted.issue.currency.locked.${lock}`)}</span>}
        {withLabel && tipOpen && (
          <span className="hp-currency-tip" id={`${id}-tip`} role="status" data-testid="issue-currency-locked-tip">
            {t(`hosted.issue.currency.lockedTip.${lock}`)}
          </span>
        )}
      </span>
    );
  }
  return (
    <span className="hp-currency-pill">
      <label htmlFor={id} className="sr-only">
        {t('hosted.issue.currency.label')}
      </label>
      <select id={id} dir="ltr" value={currency} onChange={(e) => onChange(e.target.value)} data-testid={`issue-currency-${place}`}>
        {options.map((code) => (
          <option key={code} value={code}>
            {currencyOptionLabel(code)}
          </option>
        ))}
      </select>
    </span>
  );
}
