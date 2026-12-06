import { afterAll, describe, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreIncomeInvoicesAiContract } from './store-contract-income-invoices-ai.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore income invoices AI read contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(async () => {
    await store.disconnect();
  });
  describeLedgerStoreIncomeInvoicesAiContract('Prisma', async () => store);
}
