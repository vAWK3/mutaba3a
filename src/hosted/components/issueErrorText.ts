import { ApiError, apiErrorReason } from '../api/client';
import { issueRefusalKey } from '../data/issueRefusals';
import { formatMonth } from '../format/ledger';
import { isoExponent, minorDigitsToDecimal } from '../lib/receiptSuggestion';

/** What an issuing refusal says, by its code; the general failure for one with no message of its own. */
export function refusalMessage(error: ApiError, t: (key: string, vars?: Record<string, string>) => string, language: Parameters<typeof formatMonth>[1], currency: string): string {
  const reason = apiErrorReason(error);
  // MUT-647: the entry already has an invoice issued elsewhere; MTB3A issues none for it while it is attached.
  if (reason === 'EXTERNAL_INVOICE_ATTACHED') return t('hosted.issue.refusals.EXTERNAL_INVOICE_ATTACHED', { number: String((error.details as { number?: unknown }).number ?? '') });
  // MUT-711 (AC3): the previewed number was taken first; the allocation number must be requested again for the new one.
  if (reason === 'ALLOCATION_NUMBER_MOVED') return t('hosted.issue.refusals.ALLOCATION_NUMBER_MOVED', { next: String((error.details as { next?: unknown }).next ?? '') });
  // MUT-643: the credit notes on the original reached its total; `maximum` is in the document's minor units (JOD has 3 decimals).
  if (reason === 'CREDIT_EXCEEDS_ORIGINAL') return t('hosted.issue.refusals.CREDIT_EXCEEDS_ORIGINAL', { maximum: minorDigitsToDecimal(String((error.details as { maximum?: unknown }).maximum ?? '0'), isoExponent(currency) ?? 2) });
  // MUT-1952: a closed month and a rate limit name the month and the wait in their line.
  if (reason === 'PERIOD_CLOSED' || error.code === 'PERIOD_CLOSED') {
    const month = (error.details as { month?: unknown } | null)?.month;
    return t(issueRefusalKey(error), { month: typeof month === 'string' ? formatMonth(month, language) : '' });
  }
  if (error.code === 'RATE_LIMITED') return t(issueRefusalKey(error), { seconds: String(error.retryAfterSeconds ?? 60) });
  // MUT-1952: every other code answers through the map (a code with no message of its own: the general failure).
  return t(issueRefusalKey(error));
}

/** The same for any error, a lost connection included. */
export const issueErrorText = (error: unknown, t: Parameters<typeof refusalMessage>[1], language: Parameters<typeof refusalMessage>[2], currency: string): string => (error instanceof ApiError ? refusalMessage(error, t, language, currency) : t('hosted.issue.failed'));

/** MUT-2829: why a recorded payment wasn't put on an invoice, or taken off it: nothing is issued, so no issuing refusal says it. */
export function moneyMoveErrorText(error: unknown, t: Parameters<typeof refusalMessage>[1], language: Parameters<typeof refusalMessage>[2]): string {
  if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) return t('hosted.settleClient.failed');
  const month = (error.details as { month?: unknown } | null)?.month;
  if (apiErrorReason(error) === 'PERIOD_CLOSED' || error.code === 'PERIOD_CLOSED') return typeof month === 'string' ? t('hosted.expenses.drawer.receipts.refile.closed', { month: formatMonth(month, language) }) : t('hosted.cheques.errors.periodClosed');
  return t(error.code === 'RATE_LIMITED' ? 'hosted.settleClient.failed' : 'hosted.priceList.changedMeanwhile');
}
