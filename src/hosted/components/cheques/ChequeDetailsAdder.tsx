import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ApiError, apiErrorReason, type ChequeInput, type Currency } from '../../api/client';
import { ChequeBlock } from './ChequeBlock';
import { chequeReasonKey, draftErrors, hasErrors, toIssuedInput, type ChequeDraft, type ChequeErrors } from './chequeForm';
import './cheques.css';

export interface ChequeDetailsAdderProps {
  profileId: string;
  currency: Currency;
  /** Which money the cheque is added to, for the count. */
  on: 'bill_payment' | 'expense';
  /** The day the money was paid (the cheque's date window is judged against it). */
  handedOn: string;
  /** Saves the cheque on its money; a refusal the server named is shown at the block. */
  save: (cheque: ChequeInput) => Promise<unknown>;
  busy?: boolean;
  /** False where nothing reads a photo (signed out, local mode): typed only. */
  reader?: boolean;
}

/**
 * MUT-1827 (ux.md F1, G6): "Add cheque details" on a CHEQUE payment or expense saved without them, one cheque, camera
 * first. Shared by the bill drawer's payment rows (MUT-1424) and an older CHEQUE expense. The payment is already
 * written, so its account stays as it was.
 */
export function ChequeDetailsAdder({ profileId, currency, on, handedOn, save, busy = false, reader = true }: ChequeDetailsAdderProps) {
  const { t } = useLanguage();
  const [adding, setAdding] = useState(false);
  const [drafts, setDrafts] = useState<ChequeDraft[]>([]);
  const [errors, setErrors] = useState<Record<string, ChequeErrors>>({});
  const [block, setBlock] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const close = () => {
    setAdding(false);
    setDrafts([]);
    setErrors({});
    setBlock(null);
  };

  const submit = async () => {
    const [draft] = drafts;
    if (!draft) return setBlock('hosted.cheques.errors.none');
    const found = draftErrors(draft, currency, handedOn);
    setErrors(hasErrors(found) ? { [draft.key]: found } : {});
    setBlock(null);
    if (hasErrors(found)) return;
    setSaving(true);
    try {
      await save(toIssuedInput(draft));
      void trackPortal('cheque_details_added', { on, source: draft.source });
      close();
    } catch (failure) {
      const key = failure instanceof ApiError ? chequeReasonKey(apiErrorReason(failure)) : null;
      setBlock(key ?? 'hosted.cheques.errors.failed');
    } finally {
      setSaving(false);
    }
  };

  if (!adding) {
    return (
      <button type="button" className="hp-link-button press" onClick={() => setAdding(true)} data-testid="cheque-add-details">
        {t('hosted.cheques.addDetails')}
      </button>
    );
  }
  return (
    <div className="hp-bill-payment-cheque-add" data-testid="bill-payment-cheque-add">
      <ChequeBlock profileId={profileId} direction="ISSUED" currency={currency} drafts={drafts} onChange={setDrafts} errors={errors} blockError={block} reader={reader} max={1} disabled={busy || saving} />
      <div className="hp-cheque-actions">
        <Button type="button" size="sm" isLoading={busy || saving} keepLabelWhileLoading onClick={() => void submit()}>
          {t('hosted.cheques.saveDetails')}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={close}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
