import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { isolateAmount } from '../../lib/utils';
import type { Currency } from '../api/client';
import { formatDecimal } from '../format/DecimalAmount';
import { receivedAfterWithholding, WITHHOLDING_OPTIONS, withholdingPercent, type WithholdingOption } from './withholding';

/**
 * MUT-1322 (ADR-705): "Withholding tax" on a payment: None, 5%, 10% or another percent, and the line that says what came
 * in. The same form-group, SegmentedControl and status line as the drawer's other fields (no new pattern).
 */
export interface WithholdingFieldProps {
  idPrefix: string;
  currency: Currency;
  /** The payment's amount in minor units, or null while it can't be read. */
  amountMinor: number | null;
  option: WithholdingOption;
  onOptionChange: (option: WithholdingOption) => void;
  typed: string;
  onTypedChange: (typed: string) => void;
  /** Set once the person tried to save. */
  submitted: boolean;
}

export function WithholdingField({ idPrefix, currency, amountMinor, option, onOptionChange, typed, onTypedChange, submitted }: WithholdingFieldProps) {
  const { t, language } = useLanguage();
  const percent = withholdingPercent(option, typed);
  const received = receivedAfterWithholding(amountMinor, percent, currency);
  return (
    <div className="form-group" data-testid="withholding-field">
      <span className="form-label" id={`${idPrefix}-withholding-label`}>
        {t('hosted.withholding.label')}
      </span>
      <SegmentedControl
        labelledBy={`${idPrefix}-withholding-label`}
        value={option}
        onChange={onOptionChange}
        options={WITHHOLDING_OPTIONS.map((value) => ({ value, label: value === 'NONE' ? t('hosted.withholding.none') : value === 'OTHER' ? t('hosted.withholding.other') : `${value}%` }))}
      />
      {option === 'OTHER' && (
        <input
          id={`${idPrefix}-withholding-percent`}
          type="text"
          inputMode="decimal"
          dir="ltr"
          className="input"
          autoComplete="off"
          aria-label={t('hosted.withholding.percent')}
          placeholder="%"
          value={typed}
          aria-invalid={submitted && percent === 'invalid'}
          onChange={(event) => onTypedChange(event.target.value)}
        />
      )}
      {received && (
        <p className="hp-settle-line hp-settle-line-owed" role="status" data-testid="withholding-received">
          {t('hosted.withholding.received', { amount: isolateAmount(formatDecimal(received, currency, language)) })}
        </p>
      )}
      {submitted && percent === 'invalid' && <p className="form-error">{t('hosted.withholding.invalid')}</p>}
    </div>
  );
}
