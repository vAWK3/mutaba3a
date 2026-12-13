import type { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreForm101Contract } from './store-contract-form101.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore Form 101 contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeLedgerStoreForm101Contract('Prisma', async () => store);

  /** MUT-1901 AC 6: the migration's trigger refuses a change to a locked row's data even past the repository. */
  describe('the MUT-1901 lock trigger', () => {
    it('refuses a raw update of a locked version’s data, and lets the review columns move', async () => {
      const prisma = (store as unknown as { prisma: PrismaClient }).prisma;
      const row = await prisma.form101Version.findFirst({ where: { status: 'EMPLOYEE_SIGNED' } });
      if (!row) throw new Error('the contract above leaves a locked version');
      await expect(prisma.$executeRawUnsafe(`UPDATE "form101_versions" SET "data" = '{}'::jsonb WHERE "id" = $1::uuid`, row.id)).rejects.toThrow(/locked/);
      await expect(prisma.$executeRawUnsafe(`UPDATE "form101_versions" SET "status" = 'DRAFT' WHERE "id" = $1::uuid`, row.id)).rejects.toThrow(/locked/);
      expect(await prisma.$executeRawUnsafe(`UPDATE "form101_versions" SET "rejectedReason" = 'x', "status" = 'REJECTED' WHERE "id" = $1::uuid`, row.id)).toBe(1);
    });
  });
}
