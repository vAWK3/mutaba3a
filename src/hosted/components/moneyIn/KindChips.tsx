import { useLanguage } from '../../../lib/i18n/core';
import { MONEY_KINDS, moneyKindKey, type MoneyKind } from '../../data/moneyIn';
import './moneyIn.css';

/** What the money is: one tap, never required. Pressing the pressed one takes it off. */
export function KindChips({ value, onChange, disabled }: { value: MoneyKind | null; onChange: (kind: MoneyKind | null) => void; disabled?: boolean | undefined }) {
  const { t } = useLanguage();
  return (
    <div className="hp-mi-chips" role="group" aria-label={t('hosted.moneyIn.kind')}>
      {MONEY_KINDS.map((kind) => (
        <button key={kind} type="button" className="hp-doc-chip press" aria-pressed={value === kind} disabled={disabled} onClick={() => onChange(value === kind ? null : kind)}>
          {t(moneyKindKey(kind))}
        </button>
      ))}
    </div>
  );
}
