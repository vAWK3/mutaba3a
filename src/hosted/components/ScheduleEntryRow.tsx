import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { usePeriodStatus } from '../data/periodStatusQueries';
import { useIsLocalMode } from '../session/mode';
import { useProfileDrawers } from '../shell/ProfileDrawers';
import { RowButton, RowGroup } from './YouRows';
import { useRhythmLabel, type RhythmKind } from './rhythmLabels';

/**
 * MUT-604: You › Profiles' row for the open Business profile's accountant's schedule ("Every two months · by 15"), where the
 * rhythm is edited after the card has gone. Nothing where reminders are off, on a Personal profile or this device's local portal.
 */
export function ScheduleEntryRow({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const label = useRhythmLabel();
  const local = useIsLocalMode();
  const drawers = useProfileDrawers();
  const status = usePeriodStatus(profile.id, !local && profile.type === 'BUSINESS' && profile.owned === true);
  const rhythm = status.data?.rhythm;
  if (!rhythm) return null;
  const kind = rhythm.effectiveKind === 'NONE' ? null : (rhythm.effectiveKind as RhythmKind);
  const sub = kind ? t('hosted.rhythm.value', { rhythm: label(kind), day: String(rhythm.recordsDueDay) }) : rhythm.kind === 'UNSURE' ? label('UNSURE') : undefined;
  return (
    <RowGroup>
      <RowButton label={t('hosted.rhythm.row')} sub={sub} onClick={() => drawers.openSchedule(profile.id)} />
    </RowGroup>
  );
}
