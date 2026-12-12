import { ApiError, apiErrorReason } from '../../api/client';
import type { BillFormValues } from '../billForm/billForm';

/**
 * MUT-309: what a refused bill write means to the person (brief §7). A refusal tied to one field goes under that
 * field; the rest go in the drawer's banner slot (DESIGN.md: never toast-only). `reread` asks the drawer to fetch the
 * bill again (it changed on the server).
 */
export type BillRefusal =
  | { at: 'field'; field: keyof BillFormValues | 'payAmount' | 'paidOn'; key: string; vars?: Record<string, string> }
  | { at: 'banner'; key: string; reread?: boolean };

const FIELD_REASONS: Record<string, { field: keyof BillFormValues | 'paidOn'; key: string }> = {
  DUE_BEFORE_ISSUE: { field: 'dueDate', key: 'hosted.bills.errors.dueBeforeIssue' },
  VENDOR_REQUIRED: { field: 'vendor', key: 'hosted.bills.errors.vendorRequired' },
  AMOUNT_INVALID: { field: 'amount', key: 'hosted.bills.errors.amountInvalid' },
  AMOUNT_REQUIRED: { field: 'amount', key: 'hosted.bills.errors.amountInvalid' },
  VAT_RATE_INVALID: { field: 'vatRate', key: 'hosted.bills.errors.vatRateInvalid' },
};

const BANNER_REASONS: Record<string, { key: string; reread?: boolean }> = {
  BILL_HAS_PAYMENTS: { key: 'hosted.bills.errors.hasPayments', reread: true },
  BILL_HAS_CREDITS: { key: 'hosted.credits.errors.deleteHasCredit', reread: true },
  VERSION_MISMATCH: { key: 'hosted.bills.errors.stale', reread: true },
  BILL_NOT_OPEN: { key: 'hosted.bills.errors.notOpen', reread: true },
  BILL_NOT_FOUND: { key: 'hosted.bills.errors.gone', reread: true },
  ALREADY_REVERSED: { key: 'hosted.correct.errors.alreadyReversed', reread: true },
  RECEIPT_NOT_READY: { key: 'hosted.receipts.errors.notReady' },
  NOT_A_FIRM: { key: 'hosted.bills.notHere' },
  CATEGORY_NOT_FOUND: { key: 'hosted.bills.errors.category' },
  CATEGORY_ARCHIVED: { key: 'hosted.bills.errors.category' },
};

/**
 * `formatOutstanding` words the server's `outstanding` (ALLOCATION_EXCEEDS_OUTSTANDING) in the bill's currency.
 * A date refusal on a payment is `paidOn`'s; on a bill it is the bill date's.
 */
export function billRefusal(error: unknown, context: 'bill' | 'payment', formatOutstanding?: (outstanding: string) => string): BillRefusal {
  if (!(error instanceof ApiError)) return { at: 'banner', key: 'hosted.bills.errors.unreachable' };
  const reason = apiErrorReason(error);
  if (reason === 'ALLOCATION_EXCEEDS_OUTSTANDING') {
    const outstanding = (error.details as { outstanding?: unknown } | null)?.outstanding;
    if (typeof outstanding === 'string' && formatOutstanding) return { at: 'field', field: 'payAmount', key: 'hosted.bills.errors.overLeft', vars: { amount: formatOutstanding(outstanding) } };
    return { at: 'banner', key: 'hosted.bills.errors.stale', reread: true };
  }
  if (reason === 'DATE_INVALID') return context === 'payment' ? { at: 'field', field: 'paidOn', key: 'hosted.bills.errors.paidOnInvalid' } : { at: 'field', field: 'issueDate', key: 'hosted.bills.errors.dateInvalid' };
  if (reason && FIELD_REASONS[reason]) return { at: 'field', ...FIELD_REASONS[reason]! };
  if (reason && BANNER_REASONS[reason]) return { at: 'banner', ...BANNER_REASONS[reason]! };
  if (error.status === 404) return { at: 'banner', key: 'hosted.bills.errors.gone', reread: true };
  if (error.status === 0 || error.status >= 500) return { at: 'banner', key: 'hosted.bills.errors.unreachable' };
  return { at: 'banner', key: 'hosted.bills.errors.generic' };
}

/** A 4xx is final under its Idempotency-Key, so the next try needs a new one; a network error or a 5xx keeps it. */
export function endsAttempt(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}
