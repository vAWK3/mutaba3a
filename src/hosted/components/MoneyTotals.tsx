import { useLanguage } from '../../lib/i18n/core';
import type { Currency } from '../api/client';
import { DecimalAmount } from '../format/DecimalAmount';

/** One line per currency (amounts of two currencies never meet, ADR-4): each amount with its word after it. */
export interface MoneyTotalsLine {
  currency: Currency;
  parts: { key: string; amount: string; word: string }[];
}

/** MUT-2539: the totals above Income's and Expenses' lists. They come from the server over the whole list, never from the rows loaded. */
export function MoneyTotals({ lines, testId }: { lines: readonly MoneyTotalsLine[]; testId: string }) {
  const { t } = useLanguage();
  if (lines.length === 0) return null;
  return (
    <ul className="hp-money-totals" data-testid={testId} aria-label={t('hosted.moneyPages.totals')}>
      {lines.map((line) => (
        <li key={line.currency}>
          {line.parts.map((part) => (
            <span key={part.key} data-total={part.key}>
              <DecimalAmount value={part.amount} currency={line.currency} /> {part.word}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
