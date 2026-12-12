import { useLanguage } from '../../../lib/i18n/core';
import type { Bill } from '../../api/client';
import { CountingAmount } from '../CountingAmount';
import { MoneyStrip } from '../MoneyStrip';

/**
 * A bill's Total · Credit (when a supplier credit took something off, MUT-1809) · Paid · Left (MUT-309, S3/S4), in its own currency; Left is the figure the person acts on. `countLeft`
 * (after Record payment) lets Left count to its new value on the spring when the bill is read again (motion note 2).
 */
export function BillAmounts({ bill, countLeft = false }: { bill: Pick<Bill, 'amount' | 'paid' | 'outstanding' | 'currency'> & { credited?: string }; countLeft?: boolean }) {
  const { t } = useLanguage();
  return (
    <MoneyStrip
      className="hp-bill-amounts"
      label={t('hosted.bills.detail.amounts')}
      currency={bill.currency}
      stats={[
        { label: t('hosted.bills.detail.total'), value: bill.amount },
        // MUT-1809: Credit shows only once a supplier credit took something off.
        ...(bill.credited && /[1-9]/.test(bill.credited) ? [{ label: t('hosted.credits.amountsLabel'), value: bill.credited }] : []),
        { label: t('hosted.bills.detail.paid'), value: bill.paid },
        { label: t('hosted.bills.detail.left'), value: bill.outstanding, figure: countLeft ? <CountingAmount value={bill.outstanding} currency={bill.currency} /> : undefined },
      ]}
    />
  );
}
