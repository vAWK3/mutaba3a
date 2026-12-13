import { createHmac } from 'node:crypto';
import { SlidingWindowRateLimiter, type PrunableRateLimiter, type RateLimitDecision, type SharedLimiterFactory } from './rate-limit.js';

/**
 * MUT-872 (ADR-544): the rate limiter's budgets shared across Cloud Run instances, in Upstash Redis.
 *
 * `SharedWindowStore` is the one thing that talks to Redis (`rate-limit-upstash.ts`); this file holds what is ours:
 *  - keys are an HMAC of the budget's name and the key (an address, a person id, an API key id), never the raw value,
 *    so Upstash holds no address and no id;
 *  - when the store is unreachable the request is not refused: it is counted by this instance's in-process window
 *    (the budget the service ran on before this), a warning is logged (at most one a minute) and `degradedCount` goes up.
 */
export interface SharedWindowResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export interface SharedWindowStore {
  /** Counts one request in the (name, key) window and says whether it fits. Throws when the store can't answer. */
  hit(name: string, key: string, limit: number, windowMs: number, nowMs: number): Promise<SharedWindowResult>;
  /** The room left in the window, without using any. */
  peek(name: string, key: string, limit: number, windowMs: number, nowMs: number): Promise<SharedWindowResult>;
}

export interface SharedRateLimits extends SharedLimiterFactory {
  /** Requests that fell back to the in-process window because the store didn't answer. */
  degradedCount(): number;
}

const HASH_HEX_LENGTH = 32;
const WARN_EVERY_MS = 60_000;

export function hashRateLimitKey(pepper: string, name: string, key: string): string {
  return createHmac('sha256', pepper).update(`${name}\0${key}`).digest('hex').slice(0, HASH_HEX_LENGTH);
}

export function createSharedRateLimits(options: {
  store: SharedWindowStore;
  pepper: string;
  logger: { warn(fields: object, message: string): void };
  now?: () => number;
}): SharedRateLimits {
  const { store, pepper, logger } = options;
  const clock = options.now ?? Date.now;
  let degraded = 0;
  let lastWarnAt = -Infinity;

  const degrade = (name: string, error: unknown): void => {
    degraded += 1;
    const at = clock();
    if (at - lastWarnAt < WARN_EVERY_MS) return;
    lastWarnAt = at;
    logger.warn({ budget: name, degradedTotal: degraded, error: error instanceof Error ? error.message : String(error) }, 'shared rate limit store unreachable; counting in this instance only');
  };

  return {
    degradedCount: () => degraded,
    limiterFor(name, limit, windowMs = 60_000): PrunableRateLimiter {
      const local = new SlidingWindowRateLimiter(limit, windowMs);
      const decision = (r: SharedWindowResult): RateLimitDecision => ({
        allowed: r.allowed,
        limit,
        remaining: r.remaining,
        retryAfterSeconds: r.retryAfterMs > 0 ? Math.max(1, Math.ceil(r.retryAfterMs / 1000)) : 0,
      });
      return {
        async check(key, now) {
          try {
            return decision(await store.hit(name, hashRateLimitKey(pepper, name, key), limit, windowMs, now.getTime()));
          } catch (error) {
            degrade(name, error);
            return local.check(key, now);
          }
        },
        async peek(key, now) {
          try {
            return decision(await store.peek(name, hashRateLimitKey(pepper, name, key), limit, windowMs, now.getTime()));
          } catch (error) {
            degrade(name, error);
            return local.peek(key, now);
          }
        },
        prune: (now) => local.prune(now),
      };
    },
  };
}
