import { randomUUID } from 'node:crypto';
import { Redis } from '@upstash/redis';
import type { SharedLockoutStore } from './sign-in-lockout.js';

/**
 * MUT-1898 (ADR-751): `SharedLockoutStore` on Upstash Redis over its REST API, beside the rate limits (ADR-550). Two keys
 * per address digest: the failures' times (a sorted set that expires a window after the last one) and the lock (expires
 * when it ends). A failure is added and counted in one transaction, so of two instances at least one sees the fifth.
 */
const TIMEOUT_MS = 1_500;
const PREFIX = 'mtb3a:lockout';

export function createUpstashLockoutStore(options: { url: string; token: string; redis?: Pick<Redis, 'multi' | 'get' | 'del'> }): SharedLockoutStore {
  const redis = options.redis ?? new Redis({ url: options.url, token: options.token, retry: false, enableTelemetry: false });
  const failures = (key: string) => `${PREFIX}:f:${key}`;
  const lock = (key: string) => `${PREFIX}:l:${key}`;
  const untilOf = (value: unknown): number | null => {
    const until = Number(value ?? 0);
    return Number.isFinite(until) && until > 0 ? until : null;
  };

  return {
    lockedUntil: async (key) => untilOf(await inTime(redis.get(lock(key)))),
    fail: async (key, policy, nowMs) => {
      const [, , count] = await inTime(
        redis.multi().zremrangebyscore(failures(key), 0, nowMs - policy.windowMs).zadd(failures(key), { score: nowMs, member: randomUUID() }).zcard(failures(key)).pexpire(failures(key), policy.windowMs).exec(),
      );
      if (count < policy.maxFailures) return null;
      const until = nowMs + policy.lockMs;
      await inTime(redis.multi().set(lock(key), until, { px: policy.lockMs }).del(failures(key)).exec());
      return until;
    },
    clear: async (key) => {
      await inTime(redis.del(failures(key), lock(key)));
    },
  };
}

/** A slow store counts as unreachable, so a sign-in never waits on it. */
async function inTime<T>(call: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('upstash timed out')), TIMEOUT_MS);
  });
  try {
    return await Promise.race([call, late]);
  } finally {
    clearTimeout(timer);
  }
}
