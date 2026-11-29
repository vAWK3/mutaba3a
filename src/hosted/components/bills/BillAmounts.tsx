import { useLanguage } from '../../../lib/i18n/core';
import type { Bill } from '../../api/client';
import { CountingAmount } from '../CountingAmount';
import { MoneyStrip } from '../MoneyStrip';

/**
 * A bill's Total · Paid · Left (MUT-309, S3/S4), in its own currency; Left is the figure the person acts on. `countLeft`
 * (after Record payment) lets Left count to its new value on the spring when the bill is read again (motion note 2).
 */
export function BillAmounts({ bill, countLeft = false }: { bill: Pick<Bill, 'amount' | 'paid' | 'outstanding' | 'currency'>; countLeft?: boolean }) {
  const { t } = useLanguage();
  return (
    <MoneyStrip
      className="hp-bill-amounts"
      label={t('hosted.bills.detail.amounts')}
      currency={bill.currency}
      stats={[
        { label: t('hosted.bills.detail.total'), value: bill.amount },
        { label: t('hosted.bills.detail.paid'), value: bill.paid },
        { label: t('hosted.bills.detail.left'), value: bill.outstanding, figure: countLeft ? <CountingAmount value={bill.outstanding} currency={bill.currency} /> : undefined },
      ]}
    />
  );
}
