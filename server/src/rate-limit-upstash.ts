import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import type { SharedWindowResult, SharedWindowStore } from './rate-limit-shared.js';

/**
 * MUT-872 (ADR-544): `SharedWindowStore` on Upstash Redis over its REST API (no connection to hold, so it suits Cloud
 * Run). The sliding window is @upstash/ratelimit's: two counters per key, each expiring with its window, so a key
 * leaves Redis one window after its last request (the TTL; the day budgets live 24 hours, the minute ones 60 seconds).
 *
 * `analytics` stays off (nothing but the counters reaches Upstash) and so does the library's in-memory block cache
 * (a refused key is asked again, so every instance sees the same answer). A call slower than `TIMEOUT_MS` counts as
 * unreachable: the caller's degraded path answers instead of the request waiting on the network.
 */
const TIMEOUT_MS = 1_500;
const PREFIX = 'mtb3a:rl';

export function createUpstashWindowStore(options: { url: string; token: string; redis?: Redis }): SharedWindowStore {
  const redis = options.redis ?? new Redis({ url: options.url, token: options.token });
  const limiters = new Map<string, Ratelimit>();

  const limiterOf = (name: string, limit: number, windowMs: number): Ratelimit => {
    const id = `${name}|${limit}|${windowMs}`;
    let limiter = limiters.get(id);
    if (!limiter) {
      limiter = new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(limit, `${windowMs} ms`),
        prefix: `${PREFIX}:${name}`,
        analytics: false,
        ephemeralCache: false,
        timeout: TIMEOUT_MS,
      });
      limiters.set(id, limiter);
    }
    return limiter;
  };

  const retryAfterMs = (reset: number, nowMs: number): number => Math.max(0, reset - nowMs);

  return {
    async hit(name, key, limit, windowMs, nowMs): Promise<SharedWindowResult> {
      const result = await limiterOf(name, limit, windowMs).limit(key);
      // The library answers "allowed" on a timeout (reason: 'timeout'); here that is an unreachable store.
      if (result.reason === 'timeout') throw new Error('upstash timed out');
      return { allowed: result.success, remaining: result.remaining, retryAfterMs: result.success ? 0 : retryAfterMs(result.reset, nowMs) };
    },
    async peek(name, key, limit, windowMs, nowMs): Promise<SharedWindowResult> {
      const { remaining, reset } = await limiterOf(name, limit, windowMs).getRemaining(key);
      return { allowed: remaining > 0, remaining, retryAfterMs: remaining > 0 ? 0 : retryAfterMs(reset, nowMs) };
    },
  };
}
