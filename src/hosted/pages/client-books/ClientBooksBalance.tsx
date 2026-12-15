import { useLanguage } from '../../../lib/i18n/core';
import { useClientBooksBalance } from '../../data/clientBooksQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { Skeleton } from '../../components/QueryView';
import type { Period } from './clientBooksRules';
import { booksLines } from './clientBooksBalanceRules';

/** The books band under Spent / Received, per currency and never summed (ADR-004), read-only. Nothing on an error. */
export function ClientBooksBalance({ profileId, period }: { profileId: string; period: Period }) {
  const { t } = useLanguage();
  const books = useClientBooksBalance(profileId, period, true);
  if (books.isPending) return <Skeleton rows={2} />;
  if (books.isError || books.data.currencies.length === 0) return null;
  const { vatExempt } = books.data;
  return (
    <div className="hp-client-book-totals" data-testid="client-books-balance">
      {books.data.currencies.map((block) => (
        <dl key={block.currency} className="hp-client-book-currency">
          {booksLines(block, vatExempt).map((key) => (
            <div key={key} className="hp-client-book-line" data-line={key}>
              <dt>{t(`hosted.clientBooks.totals.${key}`)}</dt>
              <dd>
                <DecimalAmount value={block[key]} currency={block.currency} />
              </dd>
            </div>
          ))}
        </dl>
      ))}
    </div>
  );
}
