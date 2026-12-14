import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { useClientHolds, useDecideHold, type AllocationHold, type HoldChoice } from '../../data/allocationHolds';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatLongDay } from '../../format/dates';
import { minorDigitsToDecimal } from '../../lib/receiptSuggestion';
import { TwoFactorIssuingPrompt } from '../../twoFactor/TwoFactorIssuingPrompt';

/**
 * MUT-1952 part 2 (ADR-560, Basel 2026-12-14): a client's issues the Tax Authority is holding for an allocation number, on
 * the accountant's desk. The owner can only cancel; the accountant chooses: issue without a number (an approval: the
 * owner's client then sends the issue again), cancel the invoice, or ask the Tax Authority for a review. Each asks once.
 * Disabled while the grant does not write (`canWrite`). Nothing shows while the client has no open hold.
 */
const CHOICES: readonly { choice: HoldChoice; key: string; event: 'continue' | 'cancel' | 'review'; from: readonly AllocationHold['status'][] }[] = [
  { choice: 'CONTINUE', key: 'issueWithout', event: 'continue', from: ['HELD', 'REVIEW_REQUESTED'] },
  { choice: 'FURTHER_OBJECTION', key: 'askReview', event: 'review', from: ['HELD'] },
  { choice: 'CANCEL', key: 'cancelInvoice', event: 'cancel', from: ['HELD', 'REVIEW_REQUESTED', 'CONTINUE_APPROVED'] },
];

export function ClientHolds({ profileId }: { profileId: string }) {
  const { t, language } = useLanguage();
  const query = useClientHolds(profileId);
  const decide = useDecideHold(profileId);
  const [confirming, setConfirming] = useState<{ heldKey: string; choice: HoldChoice } | null>(null);
  const holds = query.data?.holds ?? [];
  if (holds.length === 0) return null;
  const canWrite = query.data?.canWrite === true;
  const label = (key: string) => t(`hosted.issue.refusals.actions.${key}`);

  const run = (hold: AllocationHold, choice: (typeof CHOICES)[number]) => {
    setConfirming(null);
    decide.mutate(
      { heldKey: hold.heldKey, choice: choice.choice },
      {
        onSuccess: () => void trackPortal('issue_allocation_decision', { choice: choice.event, by: 'accountant', result: 'done' }),
        onError: () => void trackPortal('issue_allocation_decision', { choice: choice.event, by: 'accountant', result: 'failed' }),
      },
    );
  };

  return (
    <section className="hp-client-holds" aria-labelledby={`holds-${profileId}`} data-testid="client-holds">
      <h2 id={`holds-${profileId}`}>{t('hosted.clientBooks.holds.title')}</h2>
      <TwoFactorIssuingPrompt error={decide.error} />
      <ul>
        {holds.map((hold) => (
          <li key={hold.heldKey} data-testid="client-hold">
            <p>
              <b>{t(`hosted.issue.types.${hold.docType}`)}</b> · {formatLongDay(hold.documentDate, language)}
              {hold.customerName ? (
                <>
                  {' · '}
                  <bdi dir="auto">{hold.customerName}</bdi>
                </>
              ) : null}{' '}
              · <bdi dir="ltr">{formatDecimal(minorDigitsToDecimal(hold.grossMinor, 2), hold.currency as 'ILS', language)}</bdi>
              {hold.status === 'REVIEW_REQUESTED' && <> · {t('hosted.clientBooks.holds.review')}</>}
              {hold.status === 'CONTINUE_APPROVED' && <> · {t('hosted.clientBooks.holds.approved')}</>}
            </p>
            {confirming?.heldKey === hold.heldKey ? (
              <div className="hp-rate-actions" data-testid="client-hold-confirm">
                {CHOICES.filter((c) => c.choice === confirming.choice).map((c) => (
                  <span key={c.choice} className="hp-rate-actions">
                    <span>{t('hosted.issue.refusals.actions.confirm', { action: label(c.key) })}</span>
                    <Button type="button" size="sm" isLoading={decide.isPending} keepLabelWhileLoading onClick={() => run(hold, c)} data-testid={`client-hold-${c.choice}-confirm`}>
                      {label(c.key)}
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={() => setConfirming(null)}>
                      {t('common.cancel')}
                    </Button>
                  </span>
                ))}
              </div>
            ) : (
              <div className="hp-rate-actions">
                {CHOICES.filter((c) => c.from.includes(hold.status)).map((c) => (
                  <Button key={c.choice} type="button" size="sm" variant={c.choice === 'CANCEL' ? 'secondary' : 'primary'} disabled={!canWrite || decide.isPending} onClick={() => setConfirming({ heldKey: hold.heldKey, choice: c.choice })} data-testid={`client-hold-${c.choice}`}>
                    {label(c.key)}
                  </Button>
                ))}
              </div>
            )}
            {hold.authorityMessage && (
              <details className="hp-issue-original">
                <summary>{label('showOriginal')}</summary>
                <p dir="auto">{hold.authorityMessage}</p>
              </details>
            )}
          </li>
        ))}
      </ul>
      {decide.isError && (
        <p className="input-error-message" role="alert">
          {t('hosted.support.banner.saveFailed')}
        </p>
      )}
    </section>
  );
}
