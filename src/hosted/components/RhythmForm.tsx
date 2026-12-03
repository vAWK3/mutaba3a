import { useId, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import type { RhythmKind } from './rhythmLabels';
const KINDS: readonly RhythmKind[] = ['MONTHLY', 'BIMONTHLY', 'YEARLY', 'UNSURE'];
const KIND_KEY: Record<RhythmKind, string> = { MONTHLY: 'monthly', BIMONTHLY: 'bimonthly', YEARLY: 'yearly', UNSURE: 'unsure' };
const DUE_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

/**
 * MUT-604 (ux.md F1): the rhythm question, shared by the Home card and the schedule drawer: Monthly, Every two months, Once a
 * year, Not sure; then "by which day of the next month" (1 to 28, default 15) for the two that have one. Save writes the
 * owner's answer; Later (the card only) hides the ask for 30 days.
 */
export function RhythmForm({ initial, busy, failed, onSave, onLater }: { initial?: { kind: RhythmKind | null; day: number }; busy: boolean; failed: boolean; onSave: (value: { kind: RhythmKind; day: number }) => void; onLater?: () => void }) {
  const { t } = useLanguage();
  const name = useId();
  const dayId = useId();
  const [kind, setKind] = useState<RhythmKind | null>(initial?.kind ?? null);
  const [day, setDay] = useState(initial?.day ?? 15);
  const hasDay = kind === 'MONTHLY' || kind === 'BIMONTHLY';
  return (
    <form
      className="hp-rhythm-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (kind) onSave({ kind, day });
      }}
    >
      <fieldset className="hp-rhythm-kinds">
        <legend>{t('hosted.rhythm.title')}</legend>
        {KINDS.map((k) => (
          <label key={k} className="hp-rhythm-kind">
            <input type="radio" name={name} value={k} checked={kind === k} onChange={() => setKind(k)} />
            <span>{t(`hosted.rhythm.${KIND_KEY[k]}`)}</span>
          </label>
        ))}
      </fieldset>
      {hasDay && (
        <div className="hp-rhythm-day">
          <label htmlFor={dayId}>{t('hosted.rhythm.day')}</label>
          <select id={dayId} className="input" value={day} onChange={(event) => setDay(DUE_DAYS.find((d) => String(d) === event.target.value) ?? 15)}>
            {DUE_DAYS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      )}
      {failed && (
        <p className="hp-field-error" role="alert">
          {t('hosted.rhythm.saveFailed')}
        </p>
      )}
      <div className="hp-rhythm-actions">
        <Button type="submit" disabled={kind === null} isLoading={busy} keepLabelWhileLoading>
          {t('hosted.rhythm.save')}
        </Button>
        {onLater && (
          <Button type="button" variant="secondary" onClick={onLater} disabled={busy}>
            {t('hosted.rhythm.later')}
          </Button>
        )}
      </div>
    </form>
  );
}
