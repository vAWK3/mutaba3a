import { describe, it } from 'vitest';

/**
 * MUT-1456: the Prisma half of `store-contract-projects-v2.ts` needs projects with no customer, which Postgres refuses
 * until the projects_v2 data migration (branch feature/mut-1456-projects-full, where this runs it against Postgres).
 */
describe.skip('Prisma LedgerStore projects v2 contract (MUT-1456): needs the projects_v2 data migration (branch feature/mut-1456-projects-full)', () => {
  it('skipped', () => {});
});
