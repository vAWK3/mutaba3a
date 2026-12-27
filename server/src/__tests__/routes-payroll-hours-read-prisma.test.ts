import { afterAll, describe, it } from 'vitest';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import { describePayrollHoursRead } from './helpers/payroll-hours-read-contract.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('reading payroll hours on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describePayrollHoursRead('Postgres', () => store);
}
