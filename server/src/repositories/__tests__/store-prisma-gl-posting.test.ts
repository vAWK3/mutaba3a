import { afterAll, describe, it } from 'vitest';
import { prismaPosting } from '../prisma-gl-posting.js';
import { PrismaLedgerStore } from '../prisma.js';
import { describePostingStoreContract } from './store-contract-gl-posting.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma posting store contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url, { posting: prismaPosting, postWrites: { now: () => new Date('2026-12-22T12:00:00Z') } });
  afterAll(() => store.disconnect());
  describePostingStoreContract('Prisma', async () => store);
}
