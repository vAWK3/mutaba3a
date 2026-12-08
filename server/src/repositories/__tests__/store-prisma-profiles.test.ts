import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreProfilesContract } from './store-contract-profiles.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore profiles contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  // Only Postgres can race two transactions; the memory store is single-threaded.
  describeLedgerStoreProfilesContract('Prisma', async () => store, { concurrent: true });

  describe('Prisma: MUT-1296 CHECK (T10)', () => {
    it('refuses issuesInvoicesElsewhere on a PERSONAL profile at the database', async () => {
      const unique = Math.random().toString(36).slice(2, 10);
      const at = new Date(Date.UTC(2026, 11, 6, 9, 0, 0));
      const { personalOrganization } = await store.users.create({ email: `t10-${unique}@studio.ps`, displayName: 'Rana', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: `personal-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
      const prisma = (store as unknown as { prisma: { $executeRawUnsafe(sql: string, ...args: unknown[]): Promise<number> } }).prisma;
      await expect(prisma.$executeRawUnsafe('UPDATE organizations SET "issuesInvoicesElsewhere" = true WHERE id = $1::uuid', personalOrganization.id)).rejects.toThrow(/organizations_issues_elsewhere_business_check/);
    });
  });
}
