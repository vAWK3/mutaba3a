import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { api, ApiError, apiErrorReason, type OperatorPartnerTerms, type PartnerTermsState } from '../../api/client';
import { ErrorIcon } from '../../../components/icons/generated';
import { operatorPartnerTermsKey, useOperatorPartnerTerms } from '../../data/operatorPartnerQueries';
import { formatLongDay } from '../../format/dates';
import { OperatorConfirm, StepUpFailureBanner, useOperatorRun } from '../../operator/OperatorStepUp';

/**
 * MUT-1065 (epic MUT-579): the partner terms' status above Operator › Partners. While a draft, one action: "Mark the
 * partner terms final" (confirm in the row, passkey step-up, audited by the server). Once final, "In force from <date>"
 * and how many partners accepted; "Back to draft" only while nobody has. Left out when it can't be read (the program off).
 */
export function OperatorPartnerTermsPanel() {
  const t = useT();
  const { language } = useLanguage();
  const query = useOperatorPartnerTerms();
  const queryClient = useQueryClient();
  const run = useOperatorRun(null);
  const [confirming, setConfirming] = useState<PartnerTermsState | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  if (!query.data) return null;
  const terms = query.data;
  const final = terms.state === 'FINAL';

  async function set(state: PartnerTermsState) {
    setRefusal(null);
    try {
      const next = await run.run(() => api.operatorSetPartnerTermsState(state));
      if (!next) return;
      queryClient.setQueryData<OperatorPartnerTerms>(operatorPartnerTermsKey, next);
      setConfirming(null);
    } catch (error) {
      if (error instanceof ApiError && apiErrorReason(error) === 'TERMS_ACCEPTED') {
        setRefusal(t('hosted.operator.partners.terms.accepted'));
        void queryClient.invalidateQueries({ queryKey: operatorPartnerTermsKey });
      } else run.setFailure('failed');
    }
  }

  const cancel = () => {
    run.clear();
    setRefusal(null);
    setConfirming(null);
  };

  return (
    <section className="hp-card hp-partners-terms" aria-labelledby="hp-partners-terms-title" data-testid="partner-terms-status" data-state={terms.state}>
      <h2 id="hp-partners-terms-title">{t('hosted.operator.partners.terms.title')}</h2>
      <p className="hp-muted">{t('hosted.operator.partners.terms.version', { date: formatLongDay(`${terms.version}T12:00:00Z`, language) })}</p>
      <p data-partner-terms-state>{final && terms.finalAt ? t('hosted.operator.partners.terms.inForce', { date: formatLongDay(terms.finalAt, language) }) : t('hosted.operator.partners.terms.draft')}</p>
      {final && <p className="hp-muted">{t('hosted.operator.partners.terms.acceptances', { count: terms.acceptances })}</p>}
      {confirming ? (
        <div className="hp-operator-confirm">
          <OperatorConfirm
            text={t(confirming === 'FINAL' ? 'hosted.operator.partners.terms.confirmFinal' : 'hosted.operator.partners.terms.confirmDraft')}
            labels={
              confirming === 'FINAL'
                ? { plain: t('hosted.operator.partners.terms.makeFinal'), passkey: t('hosted.operator.partners.terms.makeFinalWithPasskey') }
                : { plain: t('hosted.operator.partners.terms.backToDraft'), passkey: t('hosted.operator.partners.terms.backToDraftWithPasskey') }
            }
            variant={confirming === 'FINAL' ? 'primary' : 'danger'}
            run={run}
            error={refusal && <Refusal text={refusal} />}
            onConfirm={() => void set(confirming)}
            onCancel={cancel}
          />
        </div>
      ) : (
        <>
          {!final && (
            <Button type="button" onClick={() => setConfirming('FINAL')}>
              {t('hosted.operator.partners.terms.makeFinal')}
            </Button>
          )}
          {final && terms.acceptances === 0 && (
            <Button type="button" variant="secondary" onClick={() => setConfirming('DRAFT')}>
              {t('hosted.operator.partners.terms.backToDraft')}
            </Button>
          )}
          {run.failure && <StepUpFailureBanner failure={run.failure} error={run.failureError} />}
          {refusal && <Refusal text={refusal} />}
        </>
      )}
    </section>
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
