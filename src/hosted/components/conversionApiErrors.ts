import type { UseFormSetError } from 'react-hook-form';
import { ApiError, apiErrorBound, apiErrorField, apiErrorReason } from '../api/client';
import type { ConversionFormValues } from './conversionFormSchema';

/**
 * Maps the MUT-161 error vocabulary onto the drawer, mirroring
 * expenseApiErrors.ts's shape. AMOUNT_INVALID carries which leg failed in
 * `details.field` ('amount' or 'toAmount') since a conversion has two
 * independently-validated amounts, unlike an expense's one.
 */
export interface ConversionErrorLabels {
  amountInvalid: string;
  toAmountInvalid: string;
  dateInvalid: string;
  /** MUT-227: the server's ten-year floor (details.bound past). */
  dateTooOld: string;
  sameCurrency: string;
  conflict: string;
  network: string;
  /** MUT-361: the lapse gate refused the write (the profile went read-only under the page). */
  lapsed: string;
}

export function applyConversionApiError(
  error: unknown,
  setError: UseFormSetError<ConversionFormValues>,
  labels: ConversionErrorLabels,
  showToast: (message: string) => void,
): void {
  if (!(error instanceof ApiError)) {
    showToast(labels.network);
    return;
  }

  if (error.code === 'SUBSCRIPTION_LAPSED') {
    showToast(labels.lapsed);
    return;
  }

  const reason = apiErrorReason(error);

  if (error.code === 'VALIDATION_FAILED') {
    switch (reason) {
      case 'AMOUNT_INVALID':
        if (apiErrorField(error) === 'toAmount') setError('toAmount', { type: 'manual', message: labels.toAmountInvalid });
        else setError('fromAmount', { type: 'manual', message: labels.amountInvalid });
        return;
      case 'DATE_INVALID':
        setError('occurredAt', { type: 'manual', message: apiErrorBound(error) === 'past' ? labels.dateTooOld : labels.dateInvalid });
        return;
      case 'SAME_CURRENCY':
        setError('toCurrency', { type: 'manual', message: labels.sameCurrency });
        return;
      default:
        showToast(labels.network);
        return;
    }
  }

  if (error.code === 'CONFLICT') {
    showToast(labels.conflict);
    return;
  }

  showToast(labels.network);
}
