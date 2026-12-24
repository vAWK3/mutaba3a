import { describe, expect, it, vi } from 'vitest';
import { createUpstashLockoutStore } from '../sign-in-lockout-upstash.js';
import { createSharedSignInLockout, type SharedLockoutStore } from '../sign-in-lockout.js';
import { SIGN_IN_POLICY } from '../sessions.js';

const t0 = new Date('2026-12-24T10:00:00Z');
const plus = (ms: number) => new Date(t0.getTime() + ms);
const minute = 60_000;

/** The Redis commands the store uses, on a clock the test moves: what two instances share. */
class FakeRedis {
  now = t0.getTime();
  readonly keys = new Set<string>();
  private readonly sets = new Map<string, { members: Array<{ score: number; member: string }>; expires: number }>();
  private readonly values = new Map<string, { value: unknown; expires: number }>();

  private members(key: string) {
    this.keys.add(key);
    const held = this.sets.get(key);
    if (held && held.expires > this.now) return held;
    const fresh = { members: [], expires: Infinity };
    this.sets.set(key, fresh);
    return fresh;
  }
  async get(key: string) {
    this.keys.add(key);
    const held = this.values.get(key);
    return held && held.expires > this.now ? held.value : null;
  }
  async del(...keys: string[]) {
    for (const key of keys) {
      this.sets.delete(key);
      this.values.delete(key);
    }
    return keys.length;
  }
  multi() {
    const queued: Array<() => unknown> = [];
    const chain = {
      zremrangebyscore: (key: string, min: number, max: number) => {
        queued.push(() => {
          const set = this.members(key);
          set.members = set.members.filter((m) => m.score < min || m.score > max);
          return 0;
        });
        return chain;
      },
      zadd: (key: string, entry: { score: number; member: string }) => {
        queued.push(() => this.members(key).members.push(entry));
        return chain;
      },
      zcard: (key: string) => {
        queued.push(() => this.members(key).members.length);
        return chain;
      },
      pexpire: (key: string, ms: number) => {
        queued.push(() => ((this.members(key).expires = this.now + ms), 1));
        return chain;
      },
      set: (key: string, value: unknown, options: { px: number }) => {
        queued.push(() => (this.keys.add(key), this.values.set(key, { value, expires: this.now + options.px }), 'OK'));
        return chain;
      },
      del: (key: string) => {
        queued.push(() => (this.sets.delete(key), 1));
        return chain;
      },
      exec: async () => queued.map((run) => run()),
    };
    return chain;
  }
}

function twoInstances() {
  const redis = new FakeRedis();
  const logger = { warn: vi.fn() };
  const instance = () => createSharedSignInLockout({ store: createUpstashLockoutStore({ url: '', token: '', redis: redis as never }), pepper: 'p'.repeat(32), logger });
  const at = (ms: number) => ((redis.now = t0.getTime() + ms), plus(ms));
  return { redis, logger, a: instance(), b: instance(), at };
}

describe('the sign-in lockout across instances (MUT-1898)', () => {
  it('locks at the fifth failure whichever instance answered each, for the policy’s time', async () => {
    const { a, b, at } = twoInstances();
    for (const [i, one] of [a, b, a, b].entries()) expect(await one.recordFailure('a@firm.ps', at(i * minute))).toBeNull();
    expect(await a.isLocked('a@firm.ps', at(4 * minute))).toBe(false);
    expect(await a.recordFailure('a@firm.ps', at(4 * minute))).toEqual(plus(4 * minute + SIGN_IN_POLICY.lockMs));
    expect(await b.isLocked('a@firm.ps', at(4 * minute + SIGN_IN_POLICY.lockMs - 1))).toBe(true);
    expect(await b.isLocked('a@firm.ps', at(4 * minute + SIGN_IN_POLICY.lockMs))).toBe(false);
    expect(await b.isLocked('other@firm.ps', at(5 * minute))).toBe(false);
  });

  it('failures older than the window don’t count', async () => {
    const { a, b, at } = twoInstances();
    for (let i = 0; i < 4; i++) await a.recordFailure('a@firm.ps', at(i * minute));
    expect(await b.recordFailure('a@firm.ps', at(SIGN_IN_POLICY.windowMs + 10 * minute))).toBeNull();
  });

  it('a successful sign-in on one instance clears the count for the other', async () => {
    const { a, b, at } = twoInstances();
    for (let i = 0; i < 4; i++) await a.recordFailure('a@firm.ps', at(0));
    await b.clear('a@firm.ps');
    expect(await a.recordFailure('a@firm.ps', at(1))).toBeNull();
  });

  it('never sends the address to the store', async () => {
    const { redis, a, at } = twoInstances();
    for (let i = 0; i < 5; i++) await a.recordFailure('a@firm.ps', at(i));
    await a.isLocked('a@firm.ps', at(6));
    expect([...redis.keys].join()).not.toMatch(/firm|@/);
  });

  it('while the store is down this instance’s own count decides, and it warns once a minute', async () => {
    const down: SharedLockoutStore = { lockedUntil: () => Promise.reject(new Error('down')), fail: () => Promise.reject(new Error('down')), clear: () => Promise.reject(new Error('down')) };
    const logger = { warn: vi.fn() };
    const lockout = createSharedSignInLockout({ store: down, pepper: 'p'.repeat(32), logger });
    expect(await lockout.isLocked('a@firm.ps', t0)).toBe(false);
    for (let i = 0; i < 4; i++) expect(await lockout.recordFailure('a@firm.ps', t0)).toBeNull();
    expect(await lockout.recordFailure('a@firm.ps', t0)).toEqual(plus(SIGN_IN_POLICY.lockMs));
    expect(await lockout.isLocked('a@firm.ps', plus(1))).toBe(true);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    await expect(lockout.clear('a@firm.ps')).resolves.toBeUndefined();
    expect(await lockout.isLocked('a@firm.ps', plus(2))).toBe(false);
  });
});
