import { describe, expect, it, vi } from 'vitest';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import {
  createSharedRateLimits,
  hashRateLimitKey,
  type SharedWindowResult,
  type SharedWindowStore,
} from '../rate-limit-shared.js';

/** One sliding window per (name, key), held outside the limiters: what Upstash is to two Cloud Run instances. */
class FakeStore implements SharedWindowStore {
  readonly keysSeen: string[] = [];
  private readonly stamps = new Map<string, number[]>();
  down = false;

  private live(name: string, key: string, windowMs: number, nowMs: number): number[] {
    const id = `${name}:${key}`;
    if (!this.keysSeen.includes(key)) this.keysSeen.push(key);
    const kept = (this.stamps.get(id) ?? []).filter((s) => s > nowMs - windowMs);
    this.stamps.set(id, kept);
    return kept;
  }

  private answer(kept: number[], limit: number, windowMs: number, nowMs: number): SharedWindowResult {
    const remaining = Math.max(0, limit - kept.length);
    return { allowed: remaining > 0, remaining, retryAfterMs: kept.length ? (kept[0]! + windowMs) - nowMs : 0 };
  }

  async hit(name: string, key: string, limit: number, windowMs: number, nowMs: number): Promise<SharedWindowResult> {
    if (this.down) throw new Error('upstash unreachable');
    const kept = this.live(name, key, windowMs, nowMs);
    if (kept.length >= limit) return this.answer(kept, limit, windowMs, nowMs);
    kept.push(nowMs);
    return { allowed: true, remaining: limit - kept.length, retryAfterMs: 0 };
  }

  async peek(name: string, key: string, limit: number, windowMs: number, nowMs: number): Promise<SharedWindowResult> {
    if (this.down) throw new Error('upstash unreachable');
    return this.answer(this.live(name, key, windowMs, nowMs), limit, windowMs, nowMs);
  }
}

const t0 = new Date('2026-12-13T10:00:00Z');
const logger = () => ({ warn: vi.fn() });

describe('shared rate limits (MUT-872)', () => {
  it('holds the limit across two instances that share one store', async () => {
    const store = new FakeStore();
    const a = createSharedRateLimits({ store, pepper: 'p'.repeat(32), logger: logger() }).limiterFor('api-key', 3);
    const b = createSharedRateLimits({ store, pepper: 'p'.repeat(32), logger: logger() }).limiterFor('api-key', 3);
    expect((await a.check('k', t0)).allowed).toBe(true);
    expect((await b.check('k', t0)).allowed).toBe(true);
    expect((await a.check('k', t0)).remaining).toBe(0);
    const refused = await b.check('k', new Date(t0.getTime() + 10_000));
    expect(refused.allowed).toBe(false);
    expect(refused.limit).toBe(3);
    expect(refused.retryAfterSeconds).toBe(50);
    // A single in-process limiter per instance would have let 6 through.
    expect((await a.check('k', new Date(t0.getTime() + 60_001))).allowed).toBe(true);
  });

  it('keeps names and keys apart', async () => {
    const store = new FakeStore();
    const limits = createSharedRateLimits({ store, pepper: 'p'.repeat(32), logger: logger() });
    const one = limits.limiterFor('one', 1);
    const two = limits.limiterFor('two', 1);
    await one.check('k', t0);
    expect((await two.check('k', t0)).allowed).toBe(true);
    expect((await one.check('other', t0)).allowed).toBe(true);
    expect((await one.check('k', t0)).allowed).toBe(false);
  });

  it('peek reads the room without using any', async () => {
    const store = new FakeStore();
    const limiter = createSharedRateLimits({ store, pepper: 'p'.repeat(32), logger: logger() }).limiterFor('peek', 2);
    await limiter.check('k', t0);
    expect((await limiter.peek!('k', t0)).remaining).toBe(1);
    expect((await limiter.peek!('k', t0)).remaining).toBe(1);
  });

  it('never gives the store a raw key: only a keyed hash', async () => {
    const store = new FakeStore();
    const limiter = createSharedRateLimits({ store, pepper: 'p'.repeat(32), logger: logger() }).limiterFor('ip', 5);
    await limiter.check('203.0.113.9', t0);
    expect(store.keysSeen).toHaveLength(1);
    expect(store.keysSeen[0]).not.toContain('203.0.113.9');
    expect(store.keysSeen[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(hashRateLimitKey('p'.repeat(32), 'ip', '203.0.113.9')).toBe(store.keysSeen[0]);
    expect(hashRateLimitKey('q'.repeat(32), 'ip', '203.0.113.9')).not.toBe(store.keysSeen[0]);
    expect(hashRateLimitKey('p'.repeat(32), 'other', '203.0.113.9')).not.toBe(store.keysSeen[0]);
  });

  it('degrades to the in-process limit, logs a warning and counts, when the store is unreachable', async () => {
    const store = new FakeStore();
    store.down = true;
    const log = logger();
    const limits = createSharedRateLimits({ store, pepper: 'p'.repeat(32), logger: log });
    const limiter = limits.limiterFor('api-key', 2);
    expect((await limiter.check('k', t0)).allowed).toBe(true);
    expect((await limiter.check('k', t0)).allowed).toBe(true);
    // Still bounded on this instance, and never throws into the request.
    expect((await limiter.check('k', t0)).allowed).toBe(false);
    expect((await limiter.peek!('k', t0)).remaining).toBe(0);
    expect(limits.degradedCount()).toBe(4);
    expect(log.warn).toHaveBeenCalledTimes(1);
    const [fields, message] = log.warn.mock.calls[0]!;
    expect(message).toMatch(/rate limit/i);
    expect(JSON.stringify(fields)).not.toContain('"k"');
  });

  it('recovers by itself once the store answers again', async () => {
    const store = new FakeStore();
    const limits = createSharedRateLimits({ store, pepper: 'p'.repeat(32), logger: logger() });
    const limiter = limits.limiterFor('api-key', 1);
    store.down = true;
    await limiter.check('k', t0);
    store.down = false;
    expect((await limiter.check('k', t0)).allowed).toBe(true);
    expect((await limiter.check('k', t0)).allowed).toBe(false);
  });

  it('prune is safe to call on a shared limiter', () => {
    const store = new FakeStore();
    const limiter = createSharedRateLimits({ store, pepper: 'p'.repeat(32), logger: logger() }).limiterFor('x', 1);
    expect(() => limiter.prune(t0)).not.toThrow();
  });

  it('the in-process limiter is unchanged and also prunable', () => {
    expect(new SlidingWindowRateLimiter(1).prune).toBeTypeOf('function');
  });
});
