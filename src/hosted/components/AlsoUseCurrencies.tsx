import { useId } from 'react';
import { useT } from '../../lib/i18n/core';
import { HOSTED_CURRENCIES, type HostedCurrency } from '../format/currencies';

/** MUT-2773: «Also use», the currencies beside the default one, each a toggle. */
export function AlsoUseCurrencies({ defaultCurrency, value, onChange, disabled = false }: { defaultCurrency: string; value: readonly HostedCurrency[]; onChange: (next: HostedCurrency[]) => void; disabled?: boolean }) {
  const t = useT();
  const labelId = useId();
  return (
    <div className="form-group">
      <span className="form-label" id={labelId}>
        {t('hosted.profiles.alsoUse')}
      </span>
      <div className="hp-desk-chips" role="group" aria-labelledby={labelId}>
        {HOSTED_CURRENCIES.filter((code) => code !== defaultCurrency).map((code) => (
          <button
            key={code}
            type="button"
            className="hp-chip"
            aria-pressed={value.includes(code)}
            disabled={disabled}
            onClick={() => onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code])}
          >
            <bdi dir="ltr">{code}</bdi>
          </button>
        ))}
      </div>
    </div>
  );
}
