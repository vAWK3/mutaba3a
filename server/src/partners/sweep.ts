import type { LedgerStore } from '../repositories/ports.js';

/** MUT-580: rows per UPDATE, and at most this many batches a run (the job runs daily; a backlog drains over runs). */
export const REFERRAL_SWEEP_POLICY = { batchSize: 500, maxBatches: 20 } as const;

/**
 * MUT-580 (ADR-374, AC6): SIGNED_UP referrals with no first payment 90 days on → EXPIRED. Bounded batches; a second run
 * the same day moves nothing more (idempotent: only SIGNED_UP rows past their window move, once).
 */
export async function runReferralSweep(store: Pick<LedgerStore, 'partners'>, now: Date): Promise<{ expired: number; batches: number }> {
  let expired = 0;
  let batches = 0;
  while (batches < REFERRAL_SWEEP_POLICY.maxBatches) {
    const moved = await store.partners.expireDue(now, REFERRAL_SWEEP_POLICY.batchSize);
    batches += 1;
    expired += moved;
    if (moved < REFERRAL_SWEEP_POLICY.batchSize) break;
  }
  return { expired, batches };
}
