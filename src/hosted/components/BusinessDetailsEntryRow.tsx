import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { detailsOpenable } from '../data/taxIdentityRules';
import { useMe } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { useProfileDrawers } from '../shell/ProfileDrawers';
import { RowButton, RowGroup } from './YouRows';

/**
 * MUT-1409 (epic MUT-1400): «This profile» › Business details, for the open business profile its owner may answer for,
 * on a server with CLIENT_IDENTITY on. Nothing elsewhere.
 */
export function BusinessDetailsEntryRow({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const me = useMe();
  const local = useIsLocalMode();
  const drawers = useProfileDrawers();
  if (local || !detailsOpenable(me, profile)) return null;
  return (
    <RowGroup>
      <RowButton label={t('hosted.taxIdentity.title')} onClick={() => drawers.openBusinessDetails(profile.id)} />
    </RowGroup>
  );
}
