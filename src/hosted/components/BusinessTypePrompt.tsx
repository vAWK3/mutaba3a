import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import type { BusinessType } from '../api/client';
import { asksTrack, setupAnswerOf, setupComplete, trackAfterTypeChange, typePromptDue, type TrackChoice } from '../data/taxIdentityRules';
import { useTaxIdentity, useTaxIdentityLater, useUpdateTaxIdentity } from '../data/taxIdentityQueries';
import { useOnline } from '../data/useOnline';
import { useMomentGate, useMomentRendered } from '../moments/momentGate';
import { answerMoment } from '../moments/momentLedger';
import { useMe, useOptionalProfile } from '../session/me';
import { BusinessTypeChoice, IncomeTaxTrackChoice } from './BusinessTypeChoice';
import { useShownName } from '../data/businessName';

/**
 * MUT-1409 (epic MUT-1400, AC 3): the Home card, once, for an existing business profile that has no business type: the
 * profile's name, the five types, the income tax track for a dealer, and Later. It draws only when the moments arbiter
 * chose `ask.business_type` (MUT-1222's budget), and the profile's own state ends it: ANSWERED or LATER hides it on every
 * device. Later is the Books check's finding (R9); nothing here asks twice.
 */
export function BusinessTypePrompt() {
  const bizName = useShownName();
  const me = useMe();
  const profile = useOptionalProfile();
  const chosen = useMomentGate('ask.business_type');
  return chosen && profile && typePromptDue(me, profile) ? <Card profileId={profile.id} name={bizName(profile)} /> : null;
}

const NAME = 'hosted-business-type-prompt';

function Card({ profileId, name }: { profileId: string; name: string }) {
  const t = useT();
  const online = useOnline();
  const identity = useTaxIdentity(profileId);
  const update = useUpdateTaxIdentity(profileId);
  const later = useTaxIdentityLater(profileId);
  const [type, setType] = useState<BusinessType | ''>('');
  const [track, setTrack] = useState<TrackChoice | ''>('');
  const [failed, setFailed] = useState(false);
  useMomentRendered('ask.business_type');
  const busy = update.isPending || later.isPending;
  const ready = identity.data !== undefined && setupComplete(type, track, false);

  const save = () => {
    const answer = setupAnswerOf(type, track);
    if (!answer || !identity.data || busy || !online) return;
    setFailed(false);
    update.mutate(
      { body: answer, version: identity.data.version },
      {
        onSuccess: () => {
          void trackPortal('tax_identity_answered', { business_type: answer.businessType.toLowerCase(), at: 'prompt' });
          void answerMoment('ask.business_type', 'accept');
        },
        onError: () => setFailed(true),
      },
    );
  };

  const putOff = () => {
    if (busy || !online) return;
    setFailed(false);
    later.mutate(undefined, {
      onSuccess: () => {
        void trackPortal('tax_identity_later', { at: 'prompt' });
        void answerMoment('ask.business_type', 'later');
      },
      onError: () => setFailed(true),
    });
  };

  // MUT-2913: a Malafat firm's type is its creator's to give.
  if (identity.data?.setInMalafat?.includes('businessType')) return null;

  return (
    <section className="hp-banner hp-banner-info hp-type-prompt" aria-label={t('hosted.taxIdentity.type')}>
      <div className="hp-type-prompt-body">
        <p className="hp-type-prompt-name">
          <bdi dir="auto">{name}</bdi>
        </p>
        <BusinessTypeChoice
          name={`${NAME}-type`}
          value={type}
          onChange={(next) => {
            setType(next);
            setTrack((current) => trackAfterTypeChange(next, current));
          }}
          disabled={busy}
        />
        {asksTrack(type) && <IncomeTaxTrackChoice name={`${NAME}-track`} value={track} onChange={setTrack} disabled={busy} />}
        {failed && (
          <p className="form-error" role="alert">
            {t('hosted.taxIdentity.notSaved')}
          </p>
        )}
        <div className="hp-type-prompt-actions">
          <Button size="sm" onClick={save} disabled={!ready || !online || busy}>
            {update.isPending ? t('common.saving') : t('hosted.taxIdentity.prompt.save')}
          </Button>
          <button type="button" className="hp-link-button" onClick={putOff} disabled={busy || !online}>
            {t('hosted.taxIdentity.later')}
          </button>
        </div>
      </div>
    </section>
  );
}
