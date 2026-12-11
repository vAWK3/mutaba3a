import { useLanguage } from '../../../lib/i18n/core';
import { usePrefersReducedMotion } from '../../../lib/motion/mediaQuery';
import type { AccountantClientWithStats, Currency } from '../../api/client';
import { CategoryBars } from '../../components/groups/CategoryBars';
import { bucketCategoryRows, bucketShown } from '../../data/documentFirst';
import { DecimalAmount } from '../../format/DecimalAmount';
import '../../components/documentFirst/documentFirst.css';

/**
 * MUT-1652 (MUT-1650 D10, ADR-258 holds): the client's Without receipt on the accountant's client book: per currency
 * the total and the category %, plus how many expenses Needs receipt lists. Totals only, never a row: the desk's client
 * row carries them (`withoutReceipt`, `needsReceiptCount`), and the bucket's rows are refused to an accountant.
 */
export function ClientWithoutReceipt({ client, categoryNames }: { client: AccountantClientWithStats; categoryNames: ReadonlyMap<string, string> | undefined }) {
  const { t } = useLanguage();
  const reducedMotion = usePrefersReducedMotion();
  const buckets = client.withoutReceipt;
  const needs = client.needsReceiptCount ?? 0;
  if (!bucketShown(buckets ?? undefined) && needs === 0) return null;
  return (
    <section className="hp-client-book-without" aria-label={t('hosted.documentFirst.withoutReceipt')} data-testid="client-without-receipt">
      {needs > 0 && <p className="hp-bucket-meta">{t('hosted.documentFirst.deskNeeds', { count: needs })}</p>}
      {buckets && bucketShown(buckets) && (
        <>
          <h3 className="hp-bucket-label">{t('hosted.documentFirst.withoutReceipt')}</h3>
          {buckets.map((bucket) => (
            <div key={bucket.currency} className="hp-client-book-without-currency">
              <DecimalAmount className="hp-bucket-big" value={bucket.total} currency={bucket.currency as Currency} />
              <CategoryBars
                rows={bucketCategoryRows(bucket, (id) => categoryNames?.get(id), t('hosted.documentFirst.noCategory'))}
                currency={bucket.currency as Currency}
                reducedMotion={reducedMotion}
              />
            </div>
          ))}
        </>
      )}
    </section>
  );
}
