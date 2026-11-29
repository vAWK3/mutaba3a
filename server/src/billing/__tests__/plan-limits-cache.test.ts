import { describe, expect, it, vi } from 'vitest';
import { cachedRows, PLAN_LIMITS_CACHE_MS } from '../plan-limits-cache.js';
import type { PlanLimitRow } from '../plan-limits.js';

/** MUT-950 (AC7): rows are read at most once a minute per process, the last good read survives a failure. */
const ROW: PlanLimitRow = { id: 'r1', plan: 'solo', field: 'documentsPerMonth', value: 80, previousValue: 50, effectiveFrom: new Date('2026-11-01T00:00:00Z'), createdAt: new Date('2026-11-01T00:00:00Z'), createdBy: 'operator:x', batchId: 'b', cancelledAt: null };

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('cachedRows', () => {
  it('reads once and serves the cache until the minute is up (AC7)', async () => {
    const c = clock();
    const read = vi.fn(async () => [ROW]);
    const rows = cachedRows(read, { now: c.now });
    expect(await rows()).toEqual([ROW]);
    c.advance(PLAN_LIMITS_CACHE_MS - 1);
    await rows();
    expect(read).toHaveBeenCalledTimes(1);
    c.advance(1);
    await rows();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('shares one read between concurrent callers', async () => {
    const read = vi.fn(async () => [ROW]);
    const rows = cachedRows(read, { now: () => 5 });
    await Promise.all([rows(), rows(), rows()]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('forgets the cache on invalidate and on a fresh read', async () => {
    const read = vi.fn(async () => [ROW]);
    const rows = cachedRows(read, { now: () => 5 });
    await rows();
    rows.invalidate();
    await rows();
    await rows({ fresh: true });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('serves the last good rows when a later read fails, and logs it', async () => {
    const c = clock();
    const warn = vi.fn();
    let fail = false;
    const rows = cachedRows(async () => { if (fail) throw new Error('db down'); return [ROW]; }, { now: c.now, onError: warn });
    await rows();
    fail = true;
    c.advance(PLAN_LIMITS_CACHE_MS);
    expect(await rows()).toEqual([ROW]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('falls back to no rows (the code values) when the very first read fails', async () => {
    const warn = vi.fn();
    const rows = cachedRows(async () => { throw new Error('db down'); }, { now: () => 1, onError: warn });
    expect(await rows()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a fresh read reports a failure instead of hiding it', async () => {
    const rows = cachedRows(async () => { throw new Error('db down'); }, { now: () => 1 });
    await expect(rows({ fresh: true })).rejects.toThrow('db down');
  });
});
