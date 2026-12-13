import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import type { SharedWindowResult, SharedWindowStore } from './rate-limit-shared.js';

/**
 * MUT-872 (ADR-550): `SharedWindowStore` on Upstash Redis over its REST API (no connection to hold, so it suits Cloud
 * Run). The sliding window is @upstash/ratelimit's: one counter per (key, fixed window), each set to expire
 * `2 × window + 1 s` after its last request (its own PEXPIRE, read in the package's source), so a key leaves Redis
 * at most two windows and a second after its last request: 2 minutes for the per-minute budgets, 2 days for the
 * daily ones. Nothing is kept longer.
 *
 * `analytics` stays off (nothing but the counters reaches Upstash) and so does the library's in-memory block cache
 * (a refused key is asked again, so every instance sees the same answer). A call slower than `TIMEOUT_MS` counts as
 * unreachable: the caller's degraded path answers instead of the request waiting on the network. The Redis client's own
 * retries are off (it would otherwise retry in the background for seconds after the fallback answered) and so is its
 * SDK telemetry header.
 */
const TIMEOUT_MS = 1_500;
const PREFIX = 'mtb3a:rl';

export function createUpstashWindowStore(options: { url: string; token: string; redis?: Redis }): SharedWindowStore {
  const redis = options.redis ?? new Redis({ url: options.url, token: options.token, retry: false, enableTelemetry: false });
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
