import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { HomeGroup } from './HomeGroup';

/**
 * MUT-1899 (ADR-662 d6): clients still without a tax ID, one calm count (never a filter, never a chip on a row). It opens
 * the first such client, whose own details carry the flag and the Add button. The caller hides it at zero.
 */
export function NoTaxIdGroup({ profileId, count, firstClientId }: { profileId: string; count: number; firstClientId: string }) {
  const { t } = useLanguage();
  const tp = useTp();
  return (
    <HomeGroup
      title={t('hosted.home.noTaxId.title')}
      count={count}
      countLabel={tp('hosted.home.noTaxId.count', count)}
      seeAll={{ to: `/p/${profileId}/clients/${firstClientId}`, search: { tab: 'details' }, label: t('hosted.home.seeAll'), name: t('hosted.home.noTaxId.seeAll') }}
    >
      {null}
    </HomeGroup>
  );
}
