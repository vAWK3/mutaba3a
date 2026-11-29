import { useLanguage } from '../../../lib/i18n/core';
import type { Bill } from '../../api/client';
import { MoneyStrip } from '../MoneyStrip';

/** A bill's Total · Paid · Left (MUT-309, S3/S4), in its own currency; Left is the figure the person acts on. */
export function BillAmounts({ bill }: { bill: Pick<Bill, 'amount' | 'paid' | 'outstanding' | 'currency'> }) {
  const { t } = useLanguage();
  return (
    <MoneyStrip
      className="hp-bill-amounts"
      label={t('hosted.bills.detail.amounts')}
      currency={bill.currency}
      stats={[
        { label: t('hosted.bills.detail.total'), value: bill.amount },
        { label: t('hosted.bills.detail.paid'), value: bill.paid },
        { label: t('hosted.bills.detail.left'), value: bill.outstanding },
      ]}
    />
  );
}
