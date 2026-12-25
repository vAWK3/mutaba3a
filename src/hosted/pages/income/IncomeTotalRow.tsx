import { useId } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { IncomeAmountsPage } from '../../api/client';
import { DecimalAmount } from '../../format/DecimalAmount';

/**
 * MUT-2616 (ADR-789): the first row under Income's headings: the total of every row the filters keep, one amount per
 * currency (ADR-004). The server adds it up over all pages; none with no amounts. It stays in view while the list scrolls.
 */
export function IncomeTotalRow({ totals }: { totals: NonNullable<IncomeAmountsPage['rowTotals']> }) {
  const { t } = useLanguage();
  const labelId = useId();
  if (totals.length === 0) return null;
  return (
    <li className="hp-idoc-item hp-income-item hp-income-total" data-testid="income-totals">
      <span />
      <div className="hp-idoc-row hp-idoc-row--static" role="group" aria-labelledby={labelId}>
        <span className="hp-idoc-doc" id={labelId}>
          {t('hosted.moneyPages.total')}
        </span>
        <span className="hp-idoc-amount">
          {totals.map((total) => (
            <span key={total.currency} data-total={total.currency}>
              <DecimalAmount value={total.amount} currency={total.currency} />
            </span>
          ))}
        </span>
      </div>
    </li>
  );
}
