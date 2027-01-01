import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { isolateAmount } from '../../lib/utils';
import type { Currency } from '../api/client';
import { formatDecimal } from '../format/DecimalAmount';
import { minorToDecimal } from '../format/currencies';
import { WITHHOLDING_OPTIONS, withholdingChoice, type WithholdingOption } from './withholding';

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
  /** MUT-2763: the ways offered; Record payment's are the percents. */
  options?: readonly WithholdingOption[];
}

export function WithholdingField({ idPrefix, currency, amountMinor, option, onOptionChange, typed, onTypedChange, submitted, options = WITHHOLDING_OPTIONS }: WithholdingFieldProps) {
  const { t, language } = useLanguage();
  const choice = amountMinor === null ? null : withholdingChoice(option, typed, amountMinor, currency);
  const received = amountMinor !== null && choice && 'withheldMinor' in choice ? minorToDecimal(amountMinor - choice.withheldMinor, currency) : null;
  const invalid = submitted && choice?.kind === 'invalid';
  const labels: Partial<Record<WithholdingOption, string>> = { NONE: t('hosted.withholding.none'), OTHER: t('hosted.withholding.other'), AMOUNT: t('hosted.withholding.amount') };
  return (
    <div className="form-group" data-testid="withholding-field">
      <span className="form-label" id={`${idPrefix}-withholding-label`}>
        {t('hosted.withholding.label')}
      </span>
      <SegmentedControl
        labelledBy={`${idPrefix}-withholding-label`}
        value={option}
        onChange={onOptionChange}
        options={options.map((value) => ({ value, label: labels[value] ?? `${value}%` }))}
      />
      {(option === 'OTHER' || option === 'AMOUNT') && (
        <input
          id={`${idPrefix}-withholding-percent`}
          type="text"
          inputMode="decimal"
          dir="ltr"
          className="input"
          autoComplete="off"
          aria-label={t(option === 'AMOUNT' ? 'hosted.withholding.amountLabel' : 'hosted.withholding.percent')}
          placeholder={option === 'AMOUNT' ? undefined : '%'}
          value={typed}
          aria-invalid={invalid}
          onChange={(event) => onTypedChange(event.target.value)}
        />
      )}
      {received && (
        <p className="hp-settle-line hp-settle-line-owed" role="status" data-testid="withholding-received">
          {t('hosted.withholding.received', { amount: isolateAmount(formatDecimal(received, currency, language)) })}
        </p>
      )}
      {invalid && <p className="form-error">{t(option === 'AMOUNT' ? 'hosted.withholding.amountInvalid' : 'hosted.withholding.invalid')}</p>}
    </div>
  );
}
