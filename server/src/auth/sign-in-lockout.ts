import { hashRateLimitKey } from '../rate-limit-shared.js';
import { SIGN_IN_POLICY, SignInThrottle } from './sessions.js';

/**
 * MUT-1898 (ADR-751): wrong passwords are counted across Cloud Run instances. Five in fifteen minutes lock an address for
 * fifteen, whichever instance answered each of them; before this, every instance counted alone.
 *
 * Keys are normalised emails, whether or not an account exists. What reaches the shared store is their HMAC, never the
 * address.
 */
export interface SignInLockout {
  isLocked(key: string, now: Date): Promise<boolean>;
  /** Counts a failure; the lock-until time when this one locks the key, else null. */
  recordFailure(key: string, now: Date): Promise<Date | null>;
  clear(key: string): Promise<void>;
  /** Drops what this process holds and no longer needs; call it from the server loop. */
  prune(now: Date): void;
}

export interface LockoutPolicy {
  maxFailures: number;
  windowMs: number;
  lockMs: number;
}

/** The one thing that talks to Redis (`sign-in-lockout-upstash.ts`). Every method throws when the store can't answer. */
export interface SharedLockoutStore {
  /** Lock-until in epoch ms, or null. */
  lockedUntil(key: string): Promise<number | null>;
  /** Counts one failure and locks at the policy's limit, in one step; lock-until in epoch ms when it locked. */
  fail(key: string, policy: LockoutPolicy, nowMs: number): Promise<number | null>;
  clear(key: string): Promise<void>;
}

const WARN_EVERY_MS = 60_000;
const KEY_NAME = 'signInLockout';

/**
 * The shared count, with this process's own beside it. While the store can't answer, this process's count decides (the
 * guard the service ran on before): an outage never switches the lockout off, and never keeps anyone out by itself.
 */
export function createSharedSignInLockout(options: {
  store: SharedLockoutStore;
  pepper: string;
  logger: { warn(fields: object, message: string): void };
  policy?: LockoutPolicy;
}): SignInLockout {
  const { store, pepper, logger } = options;
  const policy = options.policy ?? SIGN_IN_POLICY;
  const local = new SignInThrottle(policy);
  const digest = (key: string) => hashRateLimitKey(pepper, KEY_NAME, key);
  let lastWarnAt = -Infinity;

  const degraded = (error: unknown, at: number): void => {
    if (at - lastWarnAt < WARN_EVERY_MS) return;
    lastWarnAt = at;
    logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'shared sign-in lockout unreachable; counting in this instance only');
  };

  return {
    async isLocked(key, now) {
      try {
        const until = await store.lockedUntil(digest(key));
        return until !== null && now.getTime() < until;
      } catch (error) {
        degraded(error, now.getTime());
        return local.isLocked(key, now);
      }
    },
    async recordFailure(key, now) {
      const here = await local.recordFailure(key, now);
      try {
        const until = await store.fail(digest(key), policy, now.getTime());
        return until === null ? null : new Date(until);
      } catch (error) {
        degraded(error, now.getTime());
        return here;
      }
    },
    async clear(key) {
      await local.clear(key);
      try {
        await store.clear(digest(key));
      } catch (error) {
        // The failures expire on their own; a sign-in that succeeded is never undone by this.
        degraded(error, Date.now());
      }
    },
    prune: (now) => local.prune(now),
  };
}
