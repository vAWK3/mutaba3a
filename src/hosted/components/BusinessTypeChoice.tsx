import { useT } from '../../lib/i18n/core';
import type { BusinessType } from '../api/client';
import { BUSINESS_TYPES, TRACK_CHOICES, type TrackChoice } from '../data/taxIdentityRules';
import { RadioCards } from './RadioCards';

/**
 * MUT-1409 (epic MUT-1400): the business type as five plain radio rows, and for a licensed or exempt dealer the income
 * tax track as two. The heading is the noun, never a question ("Business type"). The cards are the shared `RadioCards`
 * in one column. Neither has a default: the person chooses (or, at setup, says Later).
 */

export function BusinessTypeChoice({ name, value, onChange, disabled }: { name: string; value: BusinessType | ''; onChange: (type: BusinessType) => void; disabled?: boolean }) {
  const t = useT();
  const labelId = `${name}-label`;
  const options = BUSINESS_TYPES.map((type) => ({ value: type as BusinessType, label: t(`hosted.taxIdentity.types.${type}`) }));
  return (
    <div className="form-group hp-type-cards-stack">
      <span className="form-label" id={labelId}>
        {t('hosted.taxIdentity.type')}
      </span>
      <fieldset disabled={disabled} className="hp-bare-fieldset">
        <RadioCards name={name} options={options} value={value} onChange={onChange} labelledBy={labelId} />
      </fieldset>
    </div>
  );
}

export function IncomeTaxTrackChoice({ name, value, onChange, disabled }: { name: string; value: TrackChoice | ''; onChange: (track: TrackChoice) => void; disabled?: boolean }) {
  const t = useT();
  const labelId = `${name}-label`;
  const options = TRACK_CHOICES.map((track) => ({ value: track as TrackChoice, label: t(`hosted.taxIdentity.track.${track}`), note: t(`hosted.taxIdentity.track.${track}_line`) }));
  return (
    <div className="form-group hp-type-cards-stack">
      <span className="form-label" id={labelId}>
        {t('hosted.taxIdentity.track.title')}
      </span>
      <fieldset disabled={disabled} className="hp-bare-fieldset">
        <RadioCards name={name} options={options} value={value} onChange={onChange} labelledBy={labelId} />
      </fieldset>
    </div>
  );
}
