import { useId } from 'react';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { isolateAmount } from '../../lib/utils';
import type { Currency } from '../api/client';
import { formatDecimal } from '../format/DecimalAmount';

/** Why less came in than was owed: the client withheld the rest at source, or still owes it. */
export type ShortfallAnswer = 'WITHHELD' | 'OWED';

/**
 * MUT-2763 (wireframe C): money came in short of what was owed. Neither answer is chosen for the person: one closes the
 * entry and counts tax, the other leaves it open. Record payment asks it here; a statement's row in ShortInvoice.
 */
export function ShortfallQuestion({ short, currency, value, onChange, missing }: { short: string; currency: Currency; value: ShortfallAnswer | null; onChange: (value: ShortfallAnswer) => void; missing: boolean }) {
  const { t, language } = useLanguage();
  const id = useId();
  return (
    <div className="form-group" data-testid="shortfall-question">
      <span className="form-label" id={id}>
        {t('hosted.withholding.short', { amount: isolateAmount(formatDecimal(short, currency, language)) })}
      </span>
      <SegmentedControl
        labelledBy={id}
        value={value}
        onChange={onChange}
        options={[
          { value: 'WITHHELD', label: t('hosted.withholding.withheld') },
          { value: 'OWED', label: t('hosted.withholding.still') },
        ]}
      />
      {missing && value === null && (
        <p className="form-error" role="alert">
          {t('hosted.ownTax.errors.choose')}
        </p>
      )}
    </div>
  );
}
