import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PeriodClosed } from '../../close/period.js';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreMonthCloseContract } from './store-contract-month-close.js';
import { describeLedgerStoreBillsMonthCloseContract } from './store-contract-bills-month-close.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore month close contract (MUT-312) (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const raw = new PrismaClient({ datasourceUrl: url });
  afterAll(async () => {
    await store.disconnect();
    await raw.$disconnect();
  });
  describeLedgerStoreMonthCloseContract('Prisma', async () => store);
  describeLedgerStoreBillsMonthCloseContract('Prisma', async () => store);

  /**
   * §9.3 (O2): a close waits for an expense write already holding FOR SHARE on the firm's row, and the write after the
   * close is refused, so a racing write lands before the close or not at all, never after it.
   */
  describe('Prisma month close under a write in flight (MUT-312)', () => {
    it('waits for the write, then refuses the next one', async () => {
      const unique = Math.random().toString(36).slice(2, 10);
      const firm = await store.organizations.create({ name: 'Race', slug: `race-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const { user } = await store.users.create({ email: `r-${unique}@firm.ps`, displayName: 'R', passwordHash: 'x', locale: 'en', organizationId: firm.id, personal: { name: 'P', slug: `p-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: new Date() });
      await store.organizations.setFirm(firm.id, { enabled: true, ownerUserIds: [user.id] }, new Date(), { actorId: null, requestId: null });

      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let locked!: () => void;
      const holding = new Promise<void>((resolve) => (locked = resolve));
      const inFlight = raw.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${firm.id}::uuid FOR SHARE`;
          locked();
          await gate;
        },
        { timeout: 10_000 },
      );
      await holding;
      let settled = false;
      const closing = store.organizations.closeMonth(firm.id, '2026-09', null, new Date(), { actorId: user.id, requestId: null }).then((r) => {
        settled = true;
        return r;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(settled).toBe(false);
      release();
      await inFlight;
      expect(await closing).toMatchObject({ kind: 'closed' });
      const input = { organizationId: firm.id, occurredOn: '2026-09-15', amountMinor: 1n, currency: 'ILS', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id };
      await expect(store.expenses.create(input, new Date())).rejects.toBeInstanceOf(PeriodClosed);
    });
  });
}
