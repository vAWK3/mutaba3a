import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import type { LookalikePayment } from '../api/client';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';

/** MUT-2560: before a second payment is saved for money that may be recorded already, the person says which it is. */
export function LookalikeQuestion({ items, busy, onSame }: { items: readonly LookalikePayment[]; busy: boolean; onSame: (item: LookalikePayment) => void }) {
  const { t, language } = useLanguage();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section aria-labelledby="hosted-lookalike-title" data-testid="lookalike-question">
      <h3 id="hosted-lookalike-title" className="hp-settle-subhead" tabIndex={-1} ref={heading}>
        {t('hosted.lookalike.title')}
      </h3>
      <ul className="hp-settle-list">
        {items.map((item) => (
          <li key={item.id} className="hp-settle-row" data-testid="lookalike-row">
            <div className="hp-settle-row-main">
              <span className="hp-settle-row-title">{item.customer?.name ?? t('hosted.documentsDue.noClient')}</span>
              <span className="hp-settle-row-amount">
                <bdi dir="ltr">{formatDecimal(item.amount, item.currency, language)}</bdi>
              </span>
            </div>
            <p className="hp-settle-row-meta">
              {[formatDay(item.receivedOn, language), item.project?.name, t(item.recordedIn === 'MALAFAT' ? 'hosted.madeIn.malafat' : 'hosted.madeIn.mtb3a')].filter(Boolean).join(' · ')}
            </p>
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => onSame(item)}>
              {t('hosted.booksCheck.lib.samePayment')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
