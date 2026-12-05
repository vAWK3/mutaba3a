import { createHash } from 'node:crypto';
import type { MomentEventRecord } from '../repositories/ports.js';
import type { MomentChannel } from './budget.js';
import type { MomentEntry } from './catalog.js';
import { DEFAULT_HOLDOUT_PCT, DEFAULT_HOLDOUT_SALT } from './holdout-defaults.js';
import { ledgerRow, serverEventId } from './ledger.js';

/**
 * MUT-1232 (epic MUT-1222, ADR-444): the holdout. A stable share of people (MOMENTS_HOLDOUT_PCT, 10) is never shown a
 * discovery moment, so the operator can compare their goal rate with everyone else's and learn whether a tip changes
 * anything. Nothing is stored: the bucket is a hash of the person and a salt, so it is the same on every surface and
 * every instance, and changing the salt re-draws everyone.
 *
 * The bucket is the first four bytes of sha256(userId + salt) as one unsigned number, modulo 100. The plan wrote "first
 * byte mod 100", but a single byte (0..255) mod 100 puts 56 of the 100 buckets 3-in-256 and the rest 2-in-256, so 10%
 * would be 11.7%; four bytes make every bucket equally likely (off by 1 in 40 million).
 */
export const HOLDOUT_BUCKETS = 100;
export { DEFAULT_HOLDOUT_PCT, DEFAULT_HOLDOUT_SALT };

export interface HoldoutConfig {
  /** Share of people held out, 0..50. */
  pct: number;
  salt: string;
}

export const DEFAULT_HOLDOUT: HoldoutConfig = { pct: DEFAULT_HOLDOUT_PCT, salt: DEFAULT_HOLDOUT_SALT };
/** Nobody held out: what a settings object with no `holdout` means. */
export const NO_HOLDOUT: HoldoutConfig = { pct: 0, salt: '' };

/** 0..99, stable per person and salt. */
export function holdoutBucket(userId: string, salt: string): number {
  return createHash('sha256').update(userId + salt).digest().readUInt32BE(0) % HOLDOUT_BUCKETS;
}

export function inHoldout(userId: string, config: HoldoutConfig = DEFAULT_HOLDOUT): boolean {
  return config.pct > 0 && holdoutBucket(userId, config.salt) < config.pct;
}

/**
 * The `suppressed` row (reason holdout) for a discovery moment a held-out person would have been shown. One per person
 * and moment, ever (the id carries no time), so goal rates compare like with like: its `at` is when they first would have
 * seen it, the start of their goal window (`goals.ts`).
 */
export function holdoutRow(input: { userId: string; entry: MomentEntry; channel: MomentChannel; at: Date; profileId?: string | null }): MomentEventRecord {
  return ledgerRow({
    userId: input.userId,
    entry: input.entry,
    kind: 'suppressed',
    channel: input.channel,
    at: input.at,
    clientEventId: serverEventId('holdout', input.userId, input.entry.id),
    profileId: input.profileId ?? null,
    meta: { reason: 'holdout' },
  });
}
