import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import { describePayrollHours } from './helpers/payroll-hours-contract.js';
import { hoursFor, hoursHarness, hoursWorld } from './helpers/payroll-hours.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('payroll hours on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const db = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await db.$disconnect();
    await store.disconnect();
  });
  describePayrollHours('Postgres', () => store);

  describe('Postgres: a crash halfway', () => {
    it('leaves neither the event nor the mark that it was told; the next check tells it once', async () => {
      const w = await hoursWorld(hoursHarness(store));
      const [a] = w.employees;
      await w.file([hoursFor(a)]);
      const slip = await w.payslip(a, null);
      await w.verdict(slip, 'CLEAN');
      const [{ id }] = await db.$queryRaw<[{ id: string }]>`SELECT "id"::text AS "id" FROM "payroll_hours_filings" WHERE "organizationId" = ${w.profileId}::uuid`;
      // The event's row is refused after the filing was marked, inside the same transaction.
      const fn = `mut2431_${w.profileId.replaceAll('-', '')}`;
      await db.$executeRawUnsafe(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'stopped here'; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER ${fn} BEFORE INSERT ON "partner_events" FOR EACH ROW WHEN (NEW."organizationId" = '${w.profileId}') EXECUTE FUNCTION ${fn}()`);
      try {
        await expect(store.payrollHours.tell({ filingId: id, scanning: true, at: w.h.now() })).rejects.toThrow('stopped here');
      } finally {
        await db.$executeRawUnsafe(`DROP TRIGGER ${fn} ON "partner_events"`);
        await db.$executeRawUnsafe(`DROP FUNCTION ${fn}()`);
      }
      const [row] = await db.payrollHoursFiling.findMany({ where: { id } });
      expect(row).toMatchObject({ stateVersion: 1, announcedState: 'hours_filed', announcedPayslipId: null });
      await Promise.all([w.job(), w.job()]);
      expect(await w.events()).toEqual(['payslip_filed@2']);
    });

    it('keeps no figure in the clear in any column of any table', async () => {
      const w = await hoursWorld(hoursHarness(store));
      const [a] = w.employees;
      await w.file([hoursFor(a, { days: 17.31, sickDays: 13.37, sickPeriods: [{ from: '2026-11-17', to: '2026-11-18', days: 13.37 }] })]);
      await w.file([hoursFor(a, { version: 2, days: 17.31, sickDays: 13.38 })]);
      const tables = await db.$queryRaw<Array<{ name: string }>>`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
      for (const { name } of tables) {
        const [{ n }] = await db.$queryRawUnsafe<[{ n: bigint }]>(`SELECT count(*) AS n FROM "${name}" t WHERE t::text LIKE '%${w.profileId}%' AND t::text ~ '17\\.31|13\\.3[78]'`);
        expect({ name, n: Number(n) }).toEqual({ name, n: 0 });
      }
    });
  });
}
