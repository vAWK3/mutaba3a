import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import { DecimalAmount, isZeroDecimal } from '../../format/DecimalAmount';
import { inItsSense } from './ledgerRules';

/** A balance in its own sense: a credit one carries the word, never a minus (ux.md §7). */
export function Balance({ value, currency }: { value: string; currency: Currency }) {
  const { t } = useLanguage();
  const { amount, credit } = inItsSense(value);
  return (
    <>
      {/* Before the amount, so the digits of a column still line up. */}
      {credit && <span className="hp-gl-sense">{t('hosted.ledgerBooks.creditSense')} </span>}
      <DecimalAmount value={amount} currency={currency} />
    </>
  );
}

/** A debit or credit cell: nothing where there is nothing, so the eye finds the side. */
export function Side({ value, currency }: { value: string | null; currency: Currency }) {
  return value === null || isZeroDecimal(value) ? null : <DecimalAmount value={value} currency={currency} />;
}
