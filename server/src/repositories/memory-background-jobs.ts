import type { BackgroundJob, BackgroundJobRepository, JobSave } from '../background/records.js';

/** MUT-1640: the queue in memory, one definition with Postgres' (the contract tests). */
export class MemoryBackgroundJobs implements BackgroundJobRepository {
  readonly #jobs = new Map<string, BackgroundJob>();

  #oldest(): BackgroundJob[] {
    return [...this.#jobs.values()].sort((a, b) => a.nextRunAt.getTime() - b.nextRunAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  }

  enqueue: BackgroundJobRepository['enqueue'] = async ({ at, ...asked }) => {
    const live = [...this.#jobs.values()].find((j) => j.kind === asked.kind && j.organizationId === asked.organizationId && j.key === asked.key && (j.status === 'QUEUED' || j.status === 'RUNNING'));
    if (live) return { job: structuredClone(live), created: false };
    const job: BackgroundJob = { ...structuredClone(asked), status: 'QUEUED', cursor: null, progress: null, attempts: 0, nextRunAt: at, leaseId: null, leaseUntil: null, lastError: null, createdAt: at, startedAt: null, finishedAt: null };
    this.#jobs.set(job.id, job);
    return { job: structuredClone(job), created: true };
  };

  latest: BackgroundJobRepository['latest'] = async (organizationId, kind) => {
    const [last] = [...this.#jobs.values()].filter((j) => j.organizationId === organizationId && j.kind === kind).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    return last ? structuredClone(last) : null;
  };

  find: BackgroundJobRepository['find'] = async (organizationId, kind, key) => {
    const [last] = [...this.#jobs.values()].filter((j) => j.organizationId === organizationId && j.kind === kind && j.key === key).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    return last ? structuredClone(last) : null;
  };

  claim: BackgroundJobRepository['claim'] = async ({ at, leaseId, leaseUntil, limits, id }) => {
    const running = (kind: string) => [...this.#jobs.values()].filter((j) => j.kind === kind && j.status === 'RUNNING' && j.leaseUntil! > at).length;
    const due = this.#oldest().find((j) => (!id || j.id === id) && ((j.status === 'QUEUED' && j.nextRunAt <= at) || (j.status === 'RUNNING' && j.leaseUntil! <= at)) && running(j.kind) < (limits[j.kind] ?? 0));
    if (!due) return null;
    Object.assign(due, { status: 'RUNNING', leaseId, leaseUntil, startedAt: due.startedAt ?? at });
    return structuredClone(due);
  };

  save: BackgroundJobRepository['save'] = async (id, leaseId, change) => {
    const job = this.#jobs.get(id);
    if (!job || job.leaseId !== leaseId || job.status !== 'RUNNING') return false;
    Object.assign(job, structuredClone(changed(job, change)));
    return true;
  };

  prune: BackgroundJobRepository['prune'] = async (before) => {
    const old = [...this.#jobs.values()].filter((j) => j.finishedAt && j.finishedAt < before);
    for (const job of old) this.#jobs.delete(job.id);
    return old.length;
  };

  dropProfiles(organizationIds: Iterable<string>): void {
    const gone = new Set(organizationIds);
    for (const job of [...this.#jobs.values()]) if (gone.has(job.organizationId)) this.#jobs.delete(job.id);
  }
}

function changed(job: BackgroundJob, change: JobSave): Partial<BackgroundJob> {
  const idle = { leaseId: null, leaseUntil: null };
  switch (change.kind) {
    case 'step':
      return { cursor: change.cursor, progress: change.progress, leaseUntil: change.leaseUntil, attempts: 0, lastError: null };
    case 'release':
      return { status: 'QUEUED', nextRunAt: change.at, ...idle };
    case 'retry':
      return { status: 'QUEUED', nextRunAt: change.nextRunAt, lastError: change.error, attempts: job.attempts + 1, ...idle };
    case 'done':
      return { status: 'DONE', progress: change.progress, finishedAt: change.at, lastError: null, ...idle };
    case 'failed':
      return { status: 'FAILED', finishedAt: change.at, lastError: change.error, attempts: job.attempts + 1, ...idle };
  }
}
