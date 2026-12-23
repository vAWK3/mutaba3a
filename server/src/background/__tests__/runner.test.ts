import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { accountantHarness, JOB } from '../../__tests__/helpers/accountants.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { BackgroundJob } from '../records.js';
import { JobRunner, LEASE_MS, MAX_ATTEMPTS, type JobHandler } from '../runner.js';

/** MUT-1640 (ADR-742): the runner over the queue, with a movable clock. */
async function setup(step: JobHandler['step'], stepMs = 1000) {
  const store = new MemoryLedgerStore();
  let now = new Date('2026-12-22T08:00:00Z').getTime();
  const reported: unknown[] = [];
  const quiet = { info: () => {}, warn: () => {}, error: () => {} };
  const handler: JobHandler = { concurrency: 1, step: async (job, at) => ((now += stepMs), step(job, at)) };
  const runner = new JobRunner({ store, handlers: { gl_replay: handler }, now: () => new Date(now), logger: quiet as never, report: (e) => reported.push(e) });
  const organizationId = randomUUID();
  await store.backgroundJobs.enqueue({ id: randomUUID(), kind: 'gl_replay', organizationId, key: 'books', input: {}, at: new Date(now) });
  const job = async () => (await store.backgroundJobs.latest(organizationId, 'gl_replay'))!;
  return { run: (ms: number) => runner.run({ until: new Date(now + ms) }), job, wait: (ms: number) => void (now += ms), reported };
}
const at = (job: BackgroundJob) => (job.cursor as number | null) ?? 0;

describe('the job runner', () => {
  it('goes on over several runs, each step once, and stops when done', async () => {
    const seen: number[] = [];
    const s = await setup(async (job) => (seen.push(at(job)), { done: at(job) === 4, cursor: at(job) + 1, progress: { n: at(job) + 1 } }));
    expect(await s.run(2000)).toEqual({ steps: 2, finished: 0, retried: 0, failed: 0 });
    expect(await s.job()).toMatchObject({ status: 'QUEUED', cursor: 2, progress: { n: 2 } });
    expect(await s.run(60_000)).toMatchObject({ steps: 3, finished: 1 });
    expect(seen).toEqual([0, 1, 2, 3, 4]);
    expect(await s.job()).toMatchObject({ status: 'DONE', progress: { n: 5 } });
    expect(await s.run(60_000)).toMatchObject({ steps: 0 });
  });

  it('tries a failed step again later, from where it stood, keeps no message, and gives up after the cap', async () => {
    const s = await setup(async (job) => {
      if (at(job) === 1) throw new TypeError('Rana Haddad 100.00');
      return { done: false, cursor: 1, progress: { n: 1 } };
    });
    expect(await s.run(60_000)).toMatchObject({ steps: 1, retried: 1 });
    expect(await s.job()).toMatchObject({ status: 'QUEUED', cursor: 1, attempts: 1, lastError: 'TypeError' });
    expect(await s.run(1000)).toMatchObject({ steps: 0, retried: 0 });
    for (let i = 1; i < MAX_ATTEMPTS; i += 1) {
      s.wait(3_600_000);
      await s.run(10_000);
    }
    expect(await s.job()).toMatchObject({ status: 'FAILED', attempts: MAX_ATTEMPTS, lastError: 'TypeError' });
    expect(s.reported).toHaveLength(1);
  });

  it('a step that outlives its lease saves nothing once another run took the job', async () => {
    let nested: (() => Promise<unknown>) | null = null;
    const s = await setup(async (job) => {
      const inner = nested;
      nested = null;
      if (inner) {
        s.wait(LEASE_MS);
        await inner();
      }
      return { done: true, cursor: null, progress: { by: inner ? 'late' : 'second', from: at(job) } };
    });
    nested = () => s.run(60_000);
    expect(await s.run(LEASE_MS * 2)).toMatchObject({ steps: 1, finished: 0 });
    expect(await s.job()).toMatchObject({ status: 'DONE', progress: { by: 'second' } });
  });
});

describe('the Scheduler’s routes', () => {
  it('take only the job token', async () => {
    const h = accountantHarness();
    for (const path of ['/jobs/v1/background/run', '/jobs/v1/fx-rates/store']) {
      expect((await h.app.request(path, { method: 'POST' })).status).toBe(401);
      expect((await h.app.request(path, { method: 'POST', headers: JOB })).status).toBe(200);
    }
  });

  it('store each business day once, under the day it was published, and make up missed ones (MUT-2407)', async () => {
    const asked: string[] = [];
    // The harness's today is Friday 2026-11-06. Monday the 2nd is a bank holiday: the provider answers Friday's rate.
    const fetch = async (url: URL) => {
      const day = url.pathname.split('/').at(-1)!;
      asked.push(day);
      if (day === '2026-10-28') return new Response('no', { status: 500 });
      return Response.json({ base: 'EUR', date: day === '2026-11-02' ? '2026-10-30' : day, rates: { USD: 1.1, ILS: 4 } });
    };
    const h = accountantHarness({ fxHistory: { url: 'https://rates.example/v1/latest', timeoutMs: 1000, fetch: fetch as never } });
    const run = async () => (await h.app.request('/jobs/v1/fx-rates/store', { method: 'POST', headers: JOB })).json();
    expect(await run()).toEqual({ stored: 8, missing: 2 });
    expect(await h.store.fxDaily.get('2026-11-05', 'EUR', 'ILS')).toMatchObject({ publishedOn: '2026-11-05', rate: '4.00000000' });
    expect(await h.store.fxDaily.get('2026-11-02', 'EUR', 'ILS')).toBeNull();
    asked.length = 0;
    expect(await run()).toEqual({ stored: 0, missing: 2 });
    expect(asked.sort()).toEqual(['2026-10-28', '2026-11-02']);
  });
});
