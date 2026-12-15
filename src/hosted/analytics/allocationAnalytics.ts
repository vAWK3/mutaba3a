import type { AllocationCheck } from '../api/client';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-574 (contract 2.161.0): `allocation_number_checked` once per answer, `allocation_number_filled` once per use of
 * what the Tax Authority reported. Never the number, a VAT number, a name or an amount (`mismatch_gross` is the sum
 * with VAT: `amount` is a banned token). Leaves through `trackPortal`, so only an opted-in person is counted.
 */
export type AllocationEntry = 'more' | 'expense' | 'review';
export type AllocationTrigger = 'typed' | 'scan' | 'approve';

export function trackAllocationChecked(answer: Pick<AllocationCheck, 'status' | 'reason' | 'mismatches'>, context: { entry: AllocationEntry; trigger: AllocationTrigger }): void {
  const differs = (field: string) => answer.mismatches.some((m) => m.field === field);
  void trackPortal('allocation_number_checked', {
    result: answer.status,
    ...(answer.status === 'couldnt_check' && answer.reason ? { reason: answer.reason } : {}),
    entry: context.entry,
    trigger: context.trigger,
    mismatch_issuer: differs('issuer'),
    mismatch_gross: differs('amount'),
    mismatch_vat: differs('vat'),
    mismatch_date: differs('date'),
  });
}

export function trackAllocationFilled(context: { entry: AllocationEntry; readDiffered: boolean }): void {
  void trackPortal('allocation_number_filled', { entry: context.entry, read_differed: context.readDiffered });
}
