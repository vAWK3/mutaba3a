import { PrismaClient } from '@prisma/client';

/**
 * MUT-372. A few DB tests run a sweep over every row of a table (the personal
 * categories backfill walks every personal profile) while others read back
 * everything one profile holds (the records-export parity test). vitest runs
 * test files in parallel on the one shared database, so a sweep can touch the
 * other file's profile between its write and its read.
 *
 * Files in either group call `lockDbSweep(url)` in `beforeAll` and the returned
 * release in `afterAll`: a Postgres session advisory lock, so they run one at a
 * time while every other DB file stays parallel. The lock lives on one dedicated
 * connection (`connection_limit=1`), so a crashed run releases it with the session.
 */
const SWEEP_LOCK_KEY = 372_001;

export async function lockDbSweep(url: string): Promise<() => Promise<void>> {
  const sep = url.includes('?') ? '&' : '?';
  const db = new PrismaClient({ datasources: { db: { url: `${url}${sep}connection_limit=1&pool_timeout=120` } } });
  // pg_advisory_lock returns void, which Prisma cannot read back: select a plain value from it.
  await db.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_lock(${SWEEP_LOCK_KEY})) AS l`;
  return async () => {
    await db.$queryRaw`SELECT pg_advisory_unlock(${SWEEP_LOCK_KEY})`;
    await db.$disconnect();
  };
}
