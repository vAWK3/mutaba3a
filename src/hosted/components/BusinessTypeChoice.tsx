import { useT } from '../../lib/i18n/core';
import type { BusinessType } from '../api/client';
import { BUSINESS_TYPES, TRACK_CHOICES, type TrackChoice } from '../data/taxIdentityRules';
import { TRACK_INFO_URL } from '../data/taxAuthorityLinks';
import { OfficialInfoLink } from './OfficialInfoLink';
import { RadioCards } from './RadioCards';

/**
 * MUT-1409 (epic MUT-1400): the business type as five plain radio rows, and for a licensed or exempt dealer the income
 * tax track as two (MUT-1948: each with an (i) to the Tax Authority's page, no explainer line). The heading is the noun, never a question ("Business type"). The cards are the shared `RadioCards`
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
  // MUT-1948: no explainer line; an (i) opens the Tax Authority's page for the track. Its name is the track's, with existing wording.
  const options = TRACK_CHOICES.map((track) => {
    const label = t(`hosted.taxIdentity.track.${track}`);
    const infoName = `${label} · ${t('hosted.invoicing.elsewhere.infoLabel')} ${t('common.opensInNewTab')}`;
    return { value: track as TrackChoice, label, aside: <OfficialInfoLink href={TRACK_INFO_URL[track]} label={infoName} /> };
  });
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
