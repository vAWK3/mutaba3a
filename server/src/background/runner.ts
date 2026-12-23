import { randomUUID } from 'node:crypto';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import type { BackgroundJob, BackgroundJobKind } from './records.js';

/** One step of a kind's work. It must be safe to run twice: a run may die between the work and the save. */
export interface JobHandler {
  /** How many of this kind run at once, over every instance. */
  concurrency: number;
  step(job: BackgroundJob, at: Date): Promise<{ done: boolean; cursor: unknown; progress: unknown }>;
}
export type JobHandlers = Partial<Record<BackgroundJobKind, JobHandler>>;

/** Longer than any one step takes; a dead run's job is taken up again after it. */
export const LEASE_MS = 5 * 60_000;
/** Steps that may fail in a row before the job is given up. */
export const MAX_ATTEMPTS = 6;
export const FINISHED_TTL_MS = 30 * 86_400_000;
const backoffMs = (attempts: number) => Math.min(60_000 * 2 ** (attempts - 1), 30 * 60_000);

export interface RunCounts {
  steps: number;
  finished: number;
  retried: number;
  failed: number;
}

export interface RunnerOptions {
  store: Pick<LedgerStore, 'backgroundJobs'>;
  handlers: JobHandlers;
  now: () => Date;
  logger: Pick<Logger, 'warn' | 'error' | 'info'>;
  report?: (error: unknown) => void;
}

/** MUT-1640 (ADR-742): works the queue until nothing is due or the time is up. Several runs at once share it. */
export class JobRunner {
  constructor(private readonly options: RunnerOptions) {}

  async run({ until, id }: { until: Date; id?: string }): Promise<RunCounts> {
    const { store, handlers, now } = this.options;
    const counts: RunCounts = { steps: 0, finished: 0, retried: 0, failed: 0 };
    const limits = Object.fromEntries(Object.entries(handlers).map(([kind, handler]) => [kind, handler.concurrency]));
    while (now() < until) {
      const at = now();
      const leaseId = randomUUID();
      const job = await store.backgroundJobs.claim({ at, leaseId, leaseUntil: new Date(at.getTime() + LEASE_MS), limits, ...(id ? { id } : {}) });
      if (!job) break;
      await this.#work(job, leaseId, until, counts);
    }
    return counts;
  }

  async #work(job: BackgroundJob, leaseId: string, until: Date, counts: RunCounts): Promise<void> {
    const { store, handlers, now, logger, report } = this.options;
    const named = { jobId: job.id, kind: job.kind, organizationId: job.organizationId };
    let current = job;
    while (now() < until) {
      try {
        const { done, cursor, progress } = await handlers[job.kind]!.step(current, now());
        counts.steps += 1;
        const at = now();
        const kept = await store.backgroundJobs.save(job.id, leaseId, done ? { kind: 'done', progress, at } : { kind: 'step', cursor, progress, leaseUntil: new Date(at.getTime() + LEASE_MS) });
        if (!kept) return logger.warn(named, 'background job: another run holds it now');
        if (done) {
          counts.finished += 1;
          return logger.info(named, 'background job finished');
        }
        current = { ...current, cursor, progress, attempts: 0 };
      } catch (error) {
        const attempts = current.attempts + 1;
        // The error's name only: a message may quote a record.
        const name = error instanceof Error ? error.name : 'error';
        const at = now();
        if (attempts >= MAX_ATTEMPTS) {
          counts.failed += 1;
          await store.backgroundJobs.save(job.id, leaseId, { kind: 'failed', error: name, at });
          logger.error({ ...named, attempts }, 'background job given up');
          report?.(error);
        } else {
          counts.retried += 1;
          await store.backgroundJobs.save(job.id, leaseId, { kind: 'retry', error: name, nextRunAt: new Date(at.getTime() + backoffMs(attempts)) });
          logger.warn({ ...named, attempts, error: name }, 'background job: a step failed; it will be tried again');
        }
        return;
      }
    }
    await store.backgroundJobs.save(job.id, leaseId, { kind: 'release', at: now() });
  }
}
