import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { newCopiesLocalPart } from '../../income-invoices/copies-address.js';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreInvoiceCopiesContract } from './store-contract-invoice-copies.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore invoice copies contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const raw = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await store.disconnect();
    await raw.$disconnect();
  });
  describeLedgerStoreInvoiceCopiesContract('Prisma', async () => store);

  describe('MUT-1297 migration: the index Prisma cannot express', () => {
    it('a second live address for a profile is refused by the partial unique index', async () => {
      const org = await store.organizations.create({ name: 'Shop', slug: `shop-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      await store.invoiceCopies.ensureAddress(org.id, (await store.users.create({ email: `u-${randomUUID()}@x.ps`, displayName: 'U', passwordHash: 'x', locale: 'ar', organizationId: org.id, personal: { name: 'P', slug: `p-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: new Date() })).user.id, newCopiesLocalPart(), new Date());
      const now = new Date();
      await expect(raw.invoiceCopyAddress.create({ data: { id: randomUUID(), organizationId: org.id, localPart: newCopiesLocalPart(), status: 'OFF', createdAt: now, updatedAt: now } })).rejects.toThrow();
      const def = (await raw.$queryRaw<Array<{ indexdef: string }>>`SELECT indexdef FROM pg_indexes WHERE indexname = 'invoice_copy_addresses_one_live'`)[0]?.indexdef ?? '';
      expect(def).toMatch(/UNIQUE INDEX/);
      expect(def).toMatch(/REPLACED/);
    });
  });
}
