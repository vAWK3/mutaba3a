import { useState } from 'react';
import { ApiError, apiErrorReason, type CreateProfileRequest } from '../api/client';
import { EMPTY_TRANSFER_FORM, hasTransferErrors, transferFieldOfRefusal, transferFormErrors, transferFields, type TransferFieldError, type TransferForm } from './transferRules';

/**
 * MUT-1578: the transfer question's draft while a business profile is being made (sign-up's step, New profile): the
 * answer, the typed fields, whether Continue was pressed and the field a 422 named. Nothing is saved until the profile's
 * own create carries it (one call). Never kept past the screen; digits go nowhere else.
 */
export type TransferAnswer = 'yes' | 'no' | null;

type TransferExtra = Pick<CreateProfileRequest, 'customersPayByTransfer' | 'transferAccount'>;

export function useTransferDraft() {
  const [answer, setAnswerState] = useState<TransferAnswer>(null);
  const [form, setForm] = useState<TransferForm>(EMPTY_TRANSFER_FORM);
  const [showErrors, setShowErrors] = useState(false);
  const [serverField, setServerField] = useState<TransferFieldError | null>(null);

  /** The holder starts as the business's name; the person may change it. */
  const choose = (next: 'yes' | 'no', holderDefault: string) => {
    setAnswerState(next);
    setServerField(null);
    if (next === 'yes') setForm((current) => (current.holder ? current : { ...current, holder: holderDefault }));
  };
  const patch = (changes: Partial<TransferForm>) => {
    setForm((current) => ({ ...current, ...changes }));
    setServerField(null);
  };
  /** What the create request adds; null while a Yes has fields that do not pass (the errors then show). */
  const extra = (): TransferExtra | null => {
    if (answer === 'no') return { customersPayByTransfer: false };
    if (answer !== 'yes') return {};
    if (hasTransferErrors(transferFormErrors(form))) {
      setShowErrors(true);
      return null;
    }
    return { customersPayByTransfer: true, transferAccount: transferFields(form) };
  };
  /** A refusal naming a field of the details shows on it; anything else is the caller's generic failure. */
  const refused = (error: unknown): boolean => {
    if (!(error instanceof ApiError) || error.status !== 422) return false;
    const details = error.details as { field?: unknown } | null;
    const reason = apiErrorReason(error);
    if (!reason || reason === 'FEATURE_OFF' || !['BANK_DETAILS_INVALID', 'IBAN_INVALID', 'IBAN_MISMATCH', 'TAIL_MISMATCH', 'FIELD_TOO_LONG', 'TRANSFER_DETAILS_REQUIRED', 'BANK_CODE_INVALID'].includes(reason)) return false;
    setServerField(transferFieldOfRefusal(details?.field, reason));
    return true;
  };
  return { answer, form, showErrors, serverField, choose, patch, extra, refused };
}
