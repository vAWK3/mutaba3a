import { afterAll, describe, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreIncomeInvoiceApprovalsContract } from './store-contract-income-invoice-approvals.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore income invoice approvals contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(async () => {
    await store.disconnect();
  });
  describeLedgerStoreIncomeInvoiceApprovalsContract('Prisma', async () => store);
}
