import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason } from '../../api/client';
import { TwoFactorIssuingPrompt } from '../../twoFactor/TwoFactorIssuingPrompt';
import { isTwoFactorRefusal } from '../../twoFactor/twoFactor';
import type { PaperModel } from './setupSteps';

/** What every step of the invoicing setup shares: its props, its Save error, its buttons. */
type Preview = (patch: Partial<PaperModel>) => void;
export interface StepProps {
  profileId: string;
  onPreview: Preview;
  onDone: () => void;
}

export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SaveError({ error }: { error: unknown }) {
  const t = useT();
  if (!error) return null;
  // MUT-710 (D10): the business details sent to the Tax Authority need two-step sign-in first.
  if (isTwoFactorRefusal(error)) return <TwoFactorIssuingPrompt error={error} />;
  const reason = error instanceof ApiError ? apiErrorReason(error) : null;
  const key = reason === 'VERSION_MISMATCH' ? 'hosted.invoicing.changedElsewhere' : reason === 'VAT_ID_INVALID' ? 'hosted.invoicing.details.invalid' : reason === 'COUNTRY_LOCKED' ? 'hosted.invoicing.details.countryLocked' : 'hosted.invoicing.saveFailed';
  return (
    <p className="input-error-message" role="alert">
      {t(key)}
    </p>
  );
}

export function StepActions({ pending, blocked = false, onLater }: { pending: boolean; blocked?: boolean; onLater?: () => void }) {
  const t = useT();
  return (
    <div className="hp-setup-actions">
      <Button type="submit" variant="primary" disabled={pending || blocked}>
        {pending ? t('common.saving') : t('hosted.invoicing.next')}
      </Button>
      {onLater && (
        <Button type="button" variant="secondary" onClick={onLater} disabled={pending}>
          {t('hosted.invoicing.later')}
        </Button>
      )}
    </div>
  );
}
