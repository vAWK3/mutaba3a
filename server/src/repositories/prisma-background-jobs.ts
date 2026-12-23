import { Prisma, type PrismaClient } from '@prisma/client';
import type { BackgroundJob, BackgroundJobRepository, JobSave } from '../background/records.js';

const toJob = (row: Prisma.BackgroundJobGetPayload<object>): BackgroundJob => row as BackgroundJob;
const json = (value: unknown) => (value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue));
const LIVE = { in: ['QUEUED', 'RUNNING'] } satisfies Prisma.EnumBackgroundJobStatusFilter;

const IDLE = { leaseId: null, leaseUntil: null } as const;
function dataOf(change: JobSave): Prisma.BackgroundJobUpdateManyMutationInput {
  switch (change.kind) {
    case 'step':
      return { cursor: json(change.cursor), progress: json(change.progress), leaseUntil: change.leaseUntil, attempts: 0, lastError: null };
    case 'release':
      return { status: 'QUEUED', nextRunAt: change.at, ...IDLE };
    case 'retry':
      return { status: 'QUEUED', nextRunAt: change.nextRunAt, lastError: change.error, attempts: { increment: 1 }, ...IDLE };
    case 'done':
      return { status: 'DONE', progress: json(change.progress), finishedAt: change.at, lastError: null, ...IDLE };
    case 'failed':
      return { status: 'FAILED', finishedAt: change.at, lastError: change.error, attempts: { increment: 1 }, ...IDLE };
  }
}

/** MUT-1640: the queue on Postgres. */
export function prismaBackgroundJobs(client: () => PrismaClient): BackgroundJobRepository {
  return {
    async enqueue({ at, input, ...asked }) {
      const { kind, organizationId, key } = asked;
      // The partial unique index decides between two askers at once; the one that lost reads the winner's.
      for (;;) {
        const live = await client().backgroundJob.findFirst({ where: { kind, organizationId, key, status: LIVE } });
        if (live) return { job: toJob(live), created: false };
        try {
          return { job: toJob(await client().backgroundJob.create({ data: { ...asked, input: input as Prisma.InputJsonValue, status: 'QUEUED', nextRunAt: at, createdAt: at } })), created: true };
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
        }
      }
    },
    async latest(organizationId, kind) {
      const row = await client().backgroundJob.findFirst({ where: { organizationId, kind }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      return row ? toJob(row) : null;
    },
    async find(organizationId, kind, key) {
      const row = await client().backgroundJob.findFirst({ where: { organizationId, kind, key }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      return row ? toJob(row) : null;
    },
    async claim({ at, leaseId, leaseUntil, limits, id }) {
      return client().$transaction(async (tx) => {
        // One claim at a time, so the count of running ones is true when the next is taken.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('background_jobs.claim'))`;
        const running = await tx.backgroundJob.groupBy({ by: ['kind'], where: { status: 'RUNNING', leaseUntil: { gt: at } }, _count: { _all: true } });
        const busy = new Map(running.map((r) => [r.kind, r._count._all]));
        const kinds = Object.entries(limits).filter(([kind, limit]) => (busy.get(kind) ?? 0) < limit).map(([kind]) => kind);
        const due = await tx.backgroundJob.findFirst({
          where: { kind: { in: kinds }, ...(id ? { id } : {}), OR: [{ status: 'QUEUED', nextRunAt: { lte: at } }, { status: 'RUNNING', leaseUntil: { lte: at } }] },
          orderBy: [{ nextRunAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        });
        if (!due) return null;
        return toJob(await tx.backgroundJob.update({ where: { id: due.id }, data: { status: 'RUNNING', leaseId, leaseUntil, startedAt: due.startedAt ?? at } }));
      });
    },
    save: async (id, leaseId, change) => (await client().backgroundJob.updateMany({ where: { id, leaseId, status: 'RUNNING' }, data: dataOf(change) })).count === 1,
    prune: async (before) => (await client().backgroundJob.deleteMany({ where: { finishedAt: { lt: before } } })).count,
  };
}
