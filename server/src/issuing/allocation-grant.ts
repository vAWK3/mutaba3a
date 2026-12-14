import type { AllocationOutcome, IssuingRepository } from '../repositories/ports.js';

/**
 * MUT-1953 (ADR-556): the Tax Authority's answer is kept the moment it comes, on the store's own connection, before the
 * issue's transaction can fail. A retry of the same issue (the same Idempotency-Key) reads it back and makes no second
 * approval call; the document then carries the number the Tax Authority first granted.
 *
 * A grant belongs to the document number it was asked for (the approval names it as the invoice's reference number). A
 * retry that would take another number is refused, not issued under a number the Tax Authority never saw.
 */
export interface GrantContext {
  organizationId: string;
  requestKey: string;
  /** Our id for the invoice at the Tax Authority (allocationInvoiceId of the key). */
  invoiceId: string;
  docType: string;
}

export function grantedAllocator(
  store: Pick<IssuingRepository, 'allocationGrant' | 'saveAllocationGrant'>,
  context: GrantContext,
  now: Date,
  inner: (number: number) => Promise<AllocationOutcome>,
): (number: number) => Promise<AllocationOutcome> {
  return async (number) => {
    const grant = await store.allocationGrant(context.organizationId, context.requestKey);
    if (grant) return grant.documentNumber === number ? { kind: 'allocated', number: grant.number, source: 'API' } : { kind: 'grant_number_moved', grantedFor: grant.documentNumber, next: number };
    const outcome = await inner(number);
    if (outcome.kind === 'allocated' && outcome.source === 'API') {
      try {
        await store.saveAllocationGrant({ ...context, documentNumber: number, number: outcome.number }, now);
      } catch {
        // The number is in hand and the issue may still commit; failing it here would orphan the number we just got.
      }
    }
    return outcome;
  };
}

/** How long a grant may wait for its document before the operator sees it as an orphan (a phone retries within minutes). */
export const ORPHAN_GRACE_MS = 15 * 60_000;
