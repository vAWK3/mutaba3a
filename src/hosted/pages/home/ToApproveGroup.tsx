import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { HomeGroup } from './HomeGroup';

/**
 * MUT-307 (DR3, ux §3.2): Home's "Expenses to approve · n" for an owner or a bookkeeper. A count, never an amount
 * (home shows no totals); it opens Spent › To approve. The caller hides it at zero.
 */
export function ToApproveGroup({ profileId, count }: { profileId: string; count: number }) {
  const { t } = useLanguage();
  const tp = useTp();
  return (
    <HomeGroup
      title={t('hosted.approval.home.title')}
      count={count}
      countLabel={tp('hosted.approval.home.count', count)}
      seeAll={{ to: `/p/${profileId}/expenses/approve`, label: t('hosted.home.seeAll'), name: t('hosted.approval.home.seeAll') }}
    >
      {null}
    </HomeGroup>
  );
}
