import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreIncomeInvoicesContract } from './store-contract-income-invoices.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore income invoices contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const raw = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await store.disconnect();
    await raw.$disconnect();
  });
  describeLedgerStoreIncomeInvoicesContract('Prisma', async () => store);

  describe('MUT-507 migration: the indexes Prisma cannot express', () => {
    const indexDef = async (name: string) => (await raw.$queryRaw<Array<{ indexdef: string }>>`SELECT indexdef FROM pg_indexes WHERE indexname = ${name}`)[0]?.indexdef ?? '';

    it('one live whole external invoice per entry: the unique index covers part = false only', async () => {
      const def = await indexDef('external_invoices_one_live_per_entry');
      expect(def).toMatch(/UNIQUE INDEX/);
      expect(def).toMatch(/"removedAt" IS NULL/);
      expect(def).toMatch(/part = false/);
    });

    it('the duplicate check and the read sweep have their partial indexes', async () => {
      expect(await indexDef('external_invoices_number_live_idx')).toMatch(/\("organizationId", number\) WHERE \("removedAt" IS NULL\)/);
      expect(await indexDef('income_invoices_read_pending_idx')).toMatch(/WHERE \(\(?"readStatus"\)?::text = 'PENDING'/);
      expect(await indexDef('income_invoices_ai_read_pending_idx')).toMatch(/\("aiReadStatus", "aiReadLeaseUntil"\) WHERE \(\(?"aiReadStatus"\)?::text = 'PENDING'/);
      expect(await indexDef('customers_organizationId_taxId_idx')).toMatch(/\("organizationId", "taxId"\)/);
    });
  });
}
