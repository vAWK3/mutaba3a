import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { offers } from '../../data/jurisdiction';

/** MUT-312 (DR1, ux §0): Firm's tabs, Members · VAT · Month close, for an owner and a bookkeeper. */
export function useFirmTabs(profile: Pick<HostedProfile, 'id' | 'jurisdiction'>) {
  const { t } = useLanguage();
  return {
    label: t('hosted.firm.sectionsLabel'),
    tabs: [
      { to: `/p/${profile.id}/firm`, label: t('hosted.members.title'), exact: true },
      ...(offers(profile, 'VAT_PERIODS') ? [{ to: `/p/${profile.id}/firm/vat`, label: t('hosted.vatSummary.tab') }] : []),
      { to: `/p/${profile.id}/firm/close`, label: t('hosted.close.tab') },
    ],
  };
}
