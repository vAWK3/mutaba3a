import type { ReminderPeriodCounts } from '../repositories/ports.js';

/**
 * MUT-2767: how many of a period's expenses miss a receipt. One marked Without receipt is not missing: the business already
 * said there is none, so the accountant is never told to ask for it. Every "missing" number of a period is this one.
 */
export const missingReceiptsOf = (counts: ReminderPeriodCounts | undefined): number => (counts ? Math.max(0, counts.expenses - counts.withReceipt - counts.waived) : 0);
