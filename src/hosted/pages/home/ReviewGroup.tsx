import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { HomeGroup } from './HomeGroup';

/**
 * MUT-1491 (epic MUT-1402): Home's one «To review · N», in the place of the receipts, invoice copies and statements groups
 * while the server has To review on. A count and the way to the list; no amounts (home shows no totals).
 */
export function ReviewGroup({ profileId, count }: { profileId: string; count: number }) {
  const { t } = useLanguage();
  const tp = useTp();
  return (
    <HomeGroup title={t('hosted.review.title')} count={count} countLabel={tp('hosted.review.count', count)} seeAll={{ to: `/p/${profileId}/review`, label: t('hosted.home.seeAll'), name: t('hosted.review.seeAll') }}>
      {null}
    </HomeGroup>
  );
}
