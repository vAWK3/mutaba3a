import { afterAll, describe, it } from 'vitest';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import { describeOfficePayroll } from './helpers/office-payroll-contract.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('office payroll on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeOfficePayroll('Postgres', () => store);
}
