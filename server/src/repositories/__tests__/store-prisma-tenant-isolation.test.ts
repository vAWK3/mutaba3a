import { afterAll, describe, it } from 'vitest';
import { prismaPosting } from '../prisma-gl-posting.js';
import { PrismaLedgerStore } from '../prisma.js';
import { describeTenantIsolationContract } from './store-contract-tenant-isolation.js';
import { prismaRows } from './tenant-isolation-rows.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma tenant isolation (MUT-2161) (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url, { posting: prismaPosting });
  const readRows = prismaRows(store);
  afterAll(() => store.disconnect());
  describeTenantIsolationContract('Prisma', async () => ({ store, readRows }));
}
