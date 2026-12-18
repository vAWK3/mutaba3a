import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, HostedProfile } from '../../api/client';
import { useCustomerReminders } from '../../data/reminderQueries';
import { lateCurrencies } from '../../data/reminderRules';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { RemindButton } from './RemindButton';
import { RemindedMark } from './RemindedMark';
import './remind.css';

/**
 * MUT-2212 (W1 final): the customer page's late block, one row per currency the customer is late in (Remind, and the last
 * reminded mark), with the past reminders listed collapsed beneath it (read only once opened). Owner only; nothing here
 * when nothing is late and nothing was sent.
 */
export function CustomerReminders({ profile, customerId, customerName, blocks, lastRemindedAt, canRemind }: { profile: HostedProfile; customerId: string; customerName: string; blocks: readonly { currency: string; overdue: string }[]; lastRemindedAt: string | null | undefined; canRemind: boolean }) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const history = useCustomerReminders(profile.id, customerId, open);
  const lates = lateCurrencies(blocks);
  if (lates.length === 0 && !lastRemindedAt) return null;
  return (
    <section className="hp-remind-card" aria-label={t('hosted.remind.lateGroup')} data-testid="customer-reminders">
      {lates.map((currency) => {
        const block = blocks.find((b) => b.currency === currency)!;
        return (
          <div className="hp-remind-card-head" key={currency}>
            <span>
              {t('hosted.remind.lateGroup')} · <DecimalAmount value={block.overdue} currency={currency as Currency} />
            </span>
            <span>
              <RemindedMark at={lastRemindedAt} />
              {canRemind && <RemindButton profile={profile} customerId={customerId} customerName={customerName} currency={currency as Currency} place="customer_page" variant="secondary" />}
            </span>
          </div>
        );
      })}
      <details className="hp-remind-history" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>{t('hosted.remind.history')}</summary>
        {history.data && history.data.items.length === 0 && <p className="hp-muted">{t('hosted.remind.noHistory')}</p>}
        {history.data && history.data.items.length > 0 && (
          <ul>
            {history.data.items.map((item) => (
              <li key={item.id}>
                <span>{t(`hosted.remind.channel.${item.channel}`)}</span>
                <span>{item.currency}</span>
                <span>{formatDay(item.remindedAt.slice(0, 10), language)}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
