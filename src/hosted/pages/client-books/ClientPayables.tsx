import { useLanguage } from '../../../lib/i18n/core';
import { DecimalAmount, isZeroDecimal } from '../../format/DecimalAmount';
import { useClientPayables } from '../../data/clientBooksQueries';

/**
 * MUT-799 (TD-390): a firm client's "We owe" in the book's side pane, per currency and never summed (ADR-004), read-only.
 * Absent for a client that is not a firm or where the server refuses the read. The desk's rows carry no totals.
 */
/** `overdueOnly` (MUT-2071): the books band already shows Payables, so only a late amount is added here, and only when not zero. */
export function ClientPayables({ profileId, overdueOnly = false }: { profileId: string; overdueOnly?: boolean }) {
  const { t } = useLanguage();
  const payables = useClientPayables(profileId);
  const all = payables.data?.summary?.currencies ?? [];
  const blocks = overdueOnly ? all.filter((block) => !isZeroDecimal(block.overdue)) : all;
  if (blocks.length === 0) return null;
  return (
    <section className="hp-client-book-totals" aria-label={t('hosted.bills.weOwe')} data-testid="client-payables">
      {blocks.map((block) => (
        <dl key={block.currency} className="hp-client-book-currency">
          {!overdueOnly && (
            <>
              <dt>{t('hosted.bills.weOwe')}</dt>
              <dd>
                <DecimalAmount value={block.outstanding} currency={block.currency} />
              </dd>
            </>
          )}
          <dt>{t('hosted.bills.overdue')}</dt>
          <dd>
            <DecimalAmount value={block.overdue} currency={block.currency} />
          </dd>
        </dl>
      ))}
    </section>
  );
}
