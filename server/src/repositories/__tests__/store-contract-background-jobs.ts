import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/** MUT-1640 (ADR-742) contract, in memory and on Postgres. Each case works its own job by id: the queue is shared. */
export function describeBackgroundJobsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const T = new Date('2026-12-22T08:00:00Z');
  const plus = (ms: number) => new Date(T.getTime() + ms);
  const LIMITS = { gl_replay: 1000 };

  async function setup() {
    const store = await makeStore();
    const org = async () => (await store.organizations.create({ name: 'B', slug: `j-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } as never)).id;
    const organizationId = await org();
    const enqueue = (over: { key?: string; organizationId?: string; at?: Date } = {}) => store.backgroundJobs.enqueue({ id: randomUUID(), kind: 'gl_replay', organizationId, key: 'books', input: { a: 1 }, at: T, ...over });
    const claim = (id: string, at = T, leaseId = randomUUID()) => store.backgroundJobs.claim({ at, leaseId, leaseUntil: new Date(at.getTime() + 60_000), limits: LIMITS, id });
    return { store, org, organizationId, enqueue, claim };
  }

  describe(`${name} background jobs (MUT-1640)`, () => {
    it('asked for at once, one live job; another key, profile or a finished one makes a new job', async () => {
      const s = await setup();
      const asked = await Promise.all([1, 2, 3, 4].map(() => s.enqueue()));
      expect(new Set(asked.map((a) => a.job.id)).size).toBe(1);
      expect(asked.filter((a) => a.created)).toHaveLength(1);
      expect((await s.enqueue({ key: 'other' })).created).toBe(true);
      expect((await s.enqueue({ organizationId: await s.org() })).created).toBe(true);
      const { id } = asked[0]!.job;
      const held = await s.claim(id);
      expect((await s.enqueue()).job.id).toBe(id);
      await s.store.backgroundJobs.save(id, held!.leaseId!, { kind: 'done', progress: { n: 1 }, at: T });
      const again = await s.enqueue({ at: plus(1000) });
      expect(again.created).toBe(true);
      expect((await s.store.backgroundJobs.latest(s.organizationId, 'gl_replay'))!.id).toBe(again.job.id);
      expect((await s.store.backgroundJobs.find(s.organizationId, 'gl_replay', 'books'))!.id).toBe(again.job.id);
      expect(await s.store.backgroundJobs.find(s.organizationId, 'gl_replay', 'none')).toBeNull();
    });

    it('one run holds a job; a dead run’s is taken up where it stopped, and the dead run saves nothing', async () => {
      const s = await setup();
      const { id } = (await s.enqueue()).job;
      const runs = await Promise.all([1, 2, 3].map(() => s.claim(id)));
      const [first] = runs.filter((r) => r !== null);
      expect(runs.filter((r) => r !== null)).toHaveLength(1);
      expect(await s.store.backgroundJobs.save(id, first!.leaseId!, { kind: 'step', cursor: { at: 7 }, progress: { n: 7 }, leaseUntil: plus(60_000) })).toBe(true);
      expect(await s.claim(id, plus(59_000))).toBeNull();
      const second = await s.claim(id, plus(60_000));
      expect(second).toMatchObject({ id, cursor: { at: 7 }, progress: { n: 7 }, startedAt: T });
      expect(await s.store.backgroundJobs.save(id, first!.leaseId!, { kind: 'done', progress: {}, at: plus(61_000) })).toBe(false);
      expect(await s.store.backgroundJobs.save(id, second!.leaseId!, { kind: 'release', at: plus(62_000) })).toBe(true);
      expect(await s.claim(id, plus(62_000))).toMatchObject({ cursor: { at: 7 } });
    });

    it('waits out a retry, counts failures in a row, and is never taken again once given up', async () => {
      const s = await setup();
      const { id } = (await s.enqueue()).job;
      const fail = async (at: Date, next: Date) => s.store.backgroundJobs.save(id, (await s.claim(id, at))!.leaseId!, { kind: 'retry', error: 'TypeError', nextRunAt: next });
      await fail(T, plus(5000));
      expect(await s.claim(id, plus(4999))).toBeNull();
      const held = await s.claim(id, plus(5000));
      expect(held).toMatchObject({ attempts: 1, lastError: 'TypeError' });
      await s.store.backgroundJobs.save(id, held!.leaseId!, { kind: 'failed', error: 'TypeError', at: plus(5000) });
      expect(await s.claim(id, plus(9_000_000))).toBeNull();
      expect(await s.store.backgroundJobs.latest(s.organizationId, 'gl_replay')).toMatchObject({ status: 'FAILED', attempts: 2 });
    });

    it('leaves a kind alone that is not worked here, or is at its limit', async () => {
      const s = await setup();
      const { id } = (await s.enqueue()).job;
      const claim = (limits: Record<string, number>) => s.store.backgroundJobs.claim({ at: T, leaseId: randomUUID(), leaseUntil: plus(1), limits, id });
      expect(await claim({})).toBeNull();
      expect(await claim({ gl_replay: 0 })).toBeNull();
      expect(await claim({ gl_replay: 1000 })).not.toBeNull();
    });
  });
}
