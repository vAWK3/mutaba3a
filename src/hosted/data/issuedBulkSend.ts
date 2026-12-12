import type { Schemas } from '../api/client';
import { countBucket } from './issuedZip';

/**
 * MUT-1595: the bulk send's pure parts. The dry run (`dryRun: true`) tells the confirm what will happen; the real send
 * answers what went and what was skipped, each with a reason.
 */
export const BULK_SEND_MAX = 50;
export type BatchSkipReason = Schemas['SendBatchResult']['skipped'][number]['reason'];
export type BulkPlan = Schemas['SendBatchDryRun'];
export type BulkResult = Schemas['SendBatchResult'];

/** The reasons in the order the confirm lists them, with how many documents each holds. */
export function reasonCounts(skipped: ReadonlyArray<{ reason: BatchSkipReason }>): Array<{ reason: BatchSkipReason; n: number }> {
  const order: BatchSkipReason[] = ['NO_EMAIL', 'NO_CONSENT', 'CANCELLED', 'NOT_FOUND', 'RATE_LIMITED', 'FAILED'];
  return order.map((reason) => ({ reason, n: skipped.filter((s) => s.reason === reason).length })).filter((r) => r.n > 0);
}

/** The ids the person can try again: not sent for now (rate limit) or not sent for a failure. */
export const retryable = (skipped: ReadonlyArray<{ id: string; reason: BatchSkipReason }>): string[] => skipped.filter((s) => s.reason === 'RATE_LIMITED' || s.reason === 'FAILED').map((s) => s.id);

/** `documents_bulk_sent`'s properties from a finished send (never a name, an address, a number or a count). */
export function bulkSentProps(result: BulkResult, resent: boolean, capped: boolean): Record<string, string | boolean> {
  const has = (reason: BatchSkipReason) => result.skipped.some((s) => s.reason === reason);
  return { sent_bucket: countBucket(result.sent.length), skipped_no_contact: has('NO_EMAIL'), skipped_no_consent: has('NO_CONSENT'), skipped_cancelled: has('CANCELLED'), resent, failed: has('FAILED') || has('RATE_LIMITED'), capped };
}
