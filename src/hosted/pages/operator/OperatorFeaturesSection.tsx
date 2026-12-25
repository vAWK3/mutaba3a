import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { api, ApiError, apiErrorReason, type OperatorAccount } from '../../api/client';
import { ErrorIcon } from '../../../components/icons/generated';
import { Input } from '../../../components/ui/Input';
import { RowGroup, RowSwitch } from '../../components/YouRows';
import { trackPortal } from '../../analytics/portalAnalytics';
import { patchOperatorAccount } from '../../data/operatorQueries';
import { formatInstant } from '../../format/dates';
import { useFeatureText } from '../../operator/featureNames';
import { OperatorConfirm, useOperatorRun } from '../../operator/OperatorStepUp';
import { isolated } from '../../operator/text';
import { ME_KEY } from '../../session/me';

/**
 * MUT-462 (design 15A), MUT-2621: one switch per listed feature, showing whether it is really on for this person and
 * why (`featureStates`). Turning it on or off confirms in the row with a reason, which is kept and audited. Both go
 * through the operator step-up. Their own Claude switch, and a feature the server has off altogether, can't be changed.
 *
 * MUT-527: the operator's own account switches too (the E10 amendment), here and on the console's You panel; a feature
 * the portal has no words for shows a humanised name, never its key.
 */
export function OperatorFeaturesSection({ account, stepUpUntil, label }: { account: OperatorAccount; stepUpUntil: string | null; label?: string }) {
  const t = useT();
  return (
    <RowGroup label={label ?? t('hosted.operator.features.title')}>
      {account.featureStates.map((state) => (
        <FeatureRow key={state.feature} account={account} state={state} stepUpUntil={stepUpUntil} />
      ))}
      {account.features.includes('partner_program') && <PartnerTermsLine userId={account.id} />}
    </RowGroup>
  );
}

/** MUT-585: a partner's acceptance of the partner terms, one line under the switches. Left out if it can't be read (the program is off). */
function PartnerTermsLine({ userId }: { userId: string }) {
  const t = useT();
  const { language } = useLanguage();
  const query = useQuery({ queryKey: ['operator', 'accounts', userId, 'partner'], queryFn: ({ signal }) => api.operatorAccountPartner(userId, signal) });
  if (!query.data) return null;
  const terms = query.data.partner.terms;
  return (
    <p className="hp-you-row hp-you-row--note" data-partner-terms>
      {terms ? t('hosted.operator.features.partnerTermsAccepted', { date: formatInstant(terms.acceptedAt, language) }) : t('hosted.operator.features.partnerTermsNone')}
    </p>
  );
}

type FeatureState = OperatorAccount['featureStates'][number];

function FeatureRow({ account, state, stepUpUntil }: { account: OperatorAccount; state: FeatureState; stepUpUntil: string | null }) {
  const t = useT();
  const { language } = useLanguage();
  const { feature, on } = state;
  const text = useFeatureText()(feature);
  const queryClient = useQueryClient();
  const run = useOperatorRun(stepUpUntil);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const inert = state.why === 'turned_off_by_them' || state.why === 'unavailable';

  function close() {
    run.clear();
    setRefusal(null);
    setReason('');
    setMissing(false);
    setConfirming(false);
  }

  async function set(next: boolean) {
    setRefusal(null);
    const why = reason.trim();
    setMissing(!why);
    if (!why) return;
    try {
      const result = await run.run(() => api.setOperatorFeature(account.id, feature, next, why));
      if (!result) return;
      const features = account.features.filter((f) => f !== feature);
      const now: FeatureState = next
        ? { ...state, on: true, why: state.everyone ? 'everyone' : 'them', since: null, reason: null }
        : { ...state, on: false, why: state.everyone ? 'turned_off' : 'not_given', since: state.everyone ? new Date().toISOString() : null, reason: state.everyone ? why : null };
      patchOperatorAccount(queryClient, account.id, { features: next && !state.everyone ? [...features, feature] : features, featureStates: account.featureStates.map((s) => (s.feature === feature ? now : s)) });
      if (next && feature === 'team_access') void trackPortal('team_access_granted', {});
      close();
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        void queryClient.invalidateQueries({ queryKey: ME_KEY });
        return;
      }
      const refused = error instanceof ApiError ? apiErrorReason(error) : undefined;
      if (refused === 'USER_PENDING_REVIEW') setRefusal(t('hosted.operator.features.pendingRefused'));
      // An API from before MUT-527 still refuses the operator's own flags.
      else if (refused === 'OWN_ACCOUNT') setRefusal(t('hosted.operator.accounts.ownRefused'));
      else run.setFailure('failed');
    }
  }

  if (confirming) {
    const email = isolated(account.email);
    return (
      <div className="hp-operator-confirm">
        <OperatorConfirm
          text={on ? text.confirmOff(email) : t('hosted.operator.features.confirmOn', { email, feature: text.label })}
          labels={
            on
              ? { plain: t('hosted.operator.features.turnOff'), passkey: t('hosted.operator.features.turnOffWithPasskey') }
              : { plain: t('hosted.operator.features.turnOn'), passkey: t('hosted.operator.features.turnOnWithPasskey') }
          }
          variant={on ? 'danger' : 'primary'}
          run={run}
          error={
            <>
              <Input label={t('hosted.operator.features.reason')} value={reason} maxLength={500} dir="auto" error={missing ? t('hosted.operator.features.reasonMissing') : undefined} onChange={(e) => setReason(e.target.value)} />
              {refusal && <Refusal text={refusal} />}
            </>
          }
          onConfirm={() => void set(!on)}
          onCancel={close}
        />
      </div>
    );
  }

  const detail = [
    text.sub,
    t(`hosted.operator.features.state.${state.why}`),
    state.since ? formatInstant(state.since, language) : null,
    state.reason ? isolated(state.reason) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div data-feature-row={feature}>
      <RowSwitch label={text.label} sub={detail} on={on} busy={run.busy} inert={inert} onToggle={() => setConfirming(true)} />
    </div>
  );
}

function Refusal({ text }: { text: string }) {
  return (
    <div className="hp-banner hp-banner-error" role="alert">
      <ErrorIcon className="hp-banner-icon" />
      <span>{text}</span>
    </div>
  );
}
