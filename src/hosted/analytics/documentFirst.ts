import { countBucket } from '../data/booksCheckRules';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1652 (contract 2.87.0, epic MUT-1650): the document-first events. `trackPortal` sends only where the person said
 * yes and never signed out (ADR-024); the server sends none of these. Never an amount, a vendor, a category or a month.
 */
export function trackNeedsMonthWaived(count: number): void {
  if (count > 0) void trackPortal('needs_receipt_month_waived', { count_bucket: countBucket(count) });
}

/** `undo`: the toast after the month mark. `bucket`: Needs a receipt on a row of the Without receipt drawer. */
export function trackNeedsUnwaived(where: 'undo' | 'bucket'): void {
  void trackPortal('needs_receipt_unwaived', { source: where });
}

export function trackBucketOpened(direction: 'expense' | 'income'): void {
  void trackPortal('no_receipt_bucket_opened', { direction });
}
