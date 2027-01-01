import { useLanguage } from '../../lib/i18n/core';
import type { LookalikePayment } from '../api/client';
import { formatDay } from '../format/dates';
import { MoneyQuestion } from './MoneyQuestion';

/** MUT-2560: before a second payment is saved for money that may be recorded already, the person says which it is. */
export function LookalikeQuestion({ items, busy, onSame }: { items: readonly LookalikePayment[]; busy: boolean; onSame: (item: LookalikePayment) => void }) {
  const { t, language } = useLanguage();
  return (
    <MoneyQuestion
      testId="lookalike"
      title={t('hosted.lookalike.title')}
      action={t('hosted.booksCheck.lib.samePayment')}
      busy={busy}
      onPick={(id) => onSame(items.find((item) => item.id === id)!)}
      rows={items.map((item) => ({
        id: item.id,
        title: item.customer?.name ?? t('hosted.documentsDue.noClient'),
        amount: item.amount,
        currency: item.currency,
        meta: [formatDay(item.receivedOn, language), item.project?.name, t(item.recordedIn === 'MALAFAT' ? 'hosted.madeIn.malafat' : 'hosted.madeIn.mtb3a')].filter(Boolean).join(' · '),
      }))}
    />
  );
}
