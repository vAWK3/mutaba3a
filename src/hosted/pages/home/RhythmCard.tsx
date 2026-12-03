import { useT } from '../../../lib/i18n/core';
import { useAnswerProfilePrompt, useSetRhythm } from '../../data/periodStatusQueries';
import { RhythmForm } from '../../components/RhythmForm';

/**
 * MUT-604 (ux.md F1, option A): one calm card in the Waiting lane asking how often the accountant needs the records. Save
 * writes the owner's rhythm and the card leaves; Later hides it 30 days (the server counts, at most 3). The caller shows it
 * only while the ask is due.
 */
export function RhythmCard({ profileId }: { profileId: string }) {
  const t = useT();
  const save = useSetRhythm(profileId, 'portal_card');
  const answer = useAnswerProfilePrompt(profileId);
  return (
    <section className="hp-home-group hp-rhythm-card" aria-label={t('hosted.rhythm.title')}>
      <RhythmForm
        busy={save.isPending}
        failed={save.isError || answer.isError}
        onSave={({ kind, day }) => save.mutate(kind === 'MONTHLY' || kind === 'BIMONTHLY' ? { kind, recordsDueDay: day } : { kind })}
        onLater={() => answer.mutate({ key: 'rhythm', answer: 'later' })}
      />
    </section>
  );
}
