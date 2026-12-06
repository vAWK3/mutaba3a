import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { HomeGroup } from './HomeGroup';

/**
 * MUT-1296 (ADR-455, Q7): Home's «Invoices to review · N» in To issue's place, while the profile issues its invoices in
 * another system and the invoice inbox serves it. A count and the way to Income › Invoices; no amounts (home shows
 * no totals).
 */
export function InvoicesToReviewGroup({ profileId, count }: { profileId: string; count: number }) {
  const { t } = useLanguage();
  const tp = useTp();
  return (
    <HomeGroup
      title={t('hosted.invoices.home.title')}
      count={count}
      countLabel={tp('hosted.invoices.home.count', count)}
      seeAll={{ to: `/p/${profileId}/owed/invoices`, label: t('hosted.home.seeAll'), name: t('hosted.invoices.home.seeAll') }}
    >
      {null}
    </HomeGroup>
  );
}
