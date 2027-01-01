import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { formatDecimal } from '../format/DecimalAmount';
import type { Currency } from '../api/client';

export interface MoneyQuestionRow {
  id: string;
  title: string;
  amount: string;
  currency: Currency;
  meta: string;
}

/** MUT-2560, MUT-2829: before money is saved or documented twice, the person says which it is: one button a row, and the drawer's own button for none of them. */
export function MoneyQuestion({ title, rows, action, busy, only, onPick, testId }: { title: string; rows: readonly MoneyQuestionRow[]; action: string; busy: boolean; /** An answer already sent, with nothing back: the one row that can still be pressed. */ only?: string | undefined; onPick: (id: string) => void; testId: string }) {
  const { language } = useLanguage();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section aria-labelledby={`hosted-${testId}-title`} data-testid={`${testId}-question`}>
      <h3 id={`hosted-${testId}-title`} className="hp-settle-subhead" tabIndex={-1} ref={heading}>
        {title}
      </h3>
      <ul className="hp-settle-list">
        {rows.map((row) => (
          <li key={row.id} className="hp-settle-row" data-testid={`${testId}-row`}>
            <div className="hp-settle-row-main" id={`hosted-${testId}-${row.id}`}>
              <span className="hp-settle-row-title">{row.title}</span>
              <span className="hp-settle-row-amount">
                <bdi dir="ltr">{formatDecimal(row.amount, row.currency, language)}</bdi>
              </span>
            </div>
            <p className="hp-settle-row-meta">{row.meta}</p>
            <Button type="button" variant="secondary" size="sm" disabled={busy || (only !== undefined && only !== row.id)} aria-describedby={`hosted-${testId}-${row.id}`} onClick={() => onPick(row.id)}>
              {action}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
