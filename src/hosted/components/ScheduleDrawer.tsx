import { useT } from '../../lib/i18n/core';
import { useSetRhythm, usePeriodStatus } from '../data/periodStatusQueries';
import { Drawer } from './Drawer';
import { QueryView } from './QueryView';
import { RhythmForm } from './RhythmForm';
import { useRhythmLabel, type RhythmKind } from './rhythmLabels';

/**
 * MUT-604 (ux.md F1, `?schedule=<profileId>`): You › Profiles › the accountant's schedule. The owner edits the rhythm and the
 * due day; where the accountant set it the value reads as theirs and stays read-only (the accountant wins, MUT-603).
 */
export function ScheduleDrawer({ profileId, onClose }: { profileId: string; onClose: () => void }) {
  const t = useT();
  return (
    <Drawer title={t('hosted.rhythm.row')} onClose={onClose} closeLabel={t('common.close')}>
      <ScheduleBody profileId={profileId} onSaved={onClose} />
    </Drawer>
  );
}

/** MUT-1657: the schedule's form, in this drawer and in the Accountant section of the profile's settings page. */
export function ScheduleBody({ profileId, onSaved }: { profileId: string; onSaved?: () => void }) {
  const t = useT();
  const label = useRhythmLabel();
  const status = usePeriodStatus(profileId, true);
  const save = useSetRhythm(profileId, 'portal_settings');
  return (
      <QueryView queries={[status]} data={status.data ?? undefined}>
        {(data) => {
          const rhythm = data.rhythm;
          if (!rhythm.editable) {
            const kind = (rhythm.effectiveKind === 'NONE' ? null : (rhythm.effectiveKind as RhythmKind | null)) ?? null;
            return (
              <div className="hp-rhythm-readonly">
                {kind && <p>{t('hosted.rhythm.value', { rhythm: label(kind), day: String(rhythm.recordsDueDay) })}</p>}
                <p className="hp-muted">{t('hosted.rhythm.setBy', { accountant: t('hosted.rhythm.accountant') })}</p>
              </div>
            );
          }
          return (
            <RhythmForm
              initial={{ kind: rhythm.kind, day: rhythm.recordsDueDay || 15 }}
              busy={save.isPending}
              failed={save.isError}
              onSave={({ kind, day }) => save.mutate(kind === 'MONTHLY' || kind === 'BIMONTHLY' ? { kind, recordsDueDay: day } : { kind }, { onSuccess: onSaved })}
            />
          );
        }}
      </QueryView>
  );
}
