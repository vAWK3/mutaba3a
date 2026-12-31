import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { PrismaLedgerStore } from '../prisma.js';
import { ForeignKeyViolation } from '../memory.js';

/**
 * MUT-2824: an invoice took an entry after the route read it. In Postgres, as in memory, neither a correction nor
 * joining two entries for one payment takes the payment off it, and nothing is written.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma: an invoiced entry keeps its payment (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const db = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await Promise.all([store.disconnect(), db.$disconnect()]);
  });
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 5, 10, 0, 0, ms));

  async function seed() {
    const o = await store.organizations.create({ name: 'Firm', slug: `firm-${crypto.randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const c = await store.customers.create({ organizationId: o.id, name: 'Acme', email: null, phone: null, notes: null, vatTreatment: 'EXEMPT' }, at(0));
    const p = await store.projects.create({ organizationId: o.id, customerId: c.id, name: 'Case', currency: 'ILS' }, at(1));
    const fee = { position: 1, label: 'Fee', amountMinor: 10_000n, netMinor: 10_000n, vatMinor: 0n, grossMinor: 10_000n, vatTreatment: 'EXEMPT' as const, rateBasisPoints: 0, triggerType: 'IMMEDIATE' as const, triggerDate: null, paymentTerms: null, dueDateOverride: null };
    const { installments } = await store.agreements.create({ organizationId: o.id, projectId: p.id, customerId: c.id, type: 'FIXED', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', vatRateBasisPoints: 0, amountMinor: 20_000n, netMinor: 20_000n, vatMinor: 0n, grossMinor: 20_000n, agreementDate: '2026-12-01', description: null, paymentTerms: 'EOM', startMonth: null, billingDay: null, endMonth: null, installments: [fee, { ...fee, position: 2 }] }, at(2));
    const ids: string[] = [];
    for (const i of installments) ids.push((await store.agreements.postInstallment(o.id, i.id, { postingDate: '2026-12-01', dueDate: '2026-12-10', at: at(3) }))!.receivable.id);
    const details = { organizationId: o.id, customerId: c.id, projectId: null, currency: 'ILS', amountMinor: 10_000n, receivedOn: '2026-12-05', method: 'BANK' as const, reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION' as const, captureSource: null };
    const pay = async (receivableId: string) => (await store.payments.create({ ...details, allocations: [{ receivableId, amountMinor: 10_000n }] }, at(4))).payment;
    const invoiced = (id: string) => db.receivable.update({ where: { id }, data: { origin: 'ISSUED_DOCUMENT' } });
    return { o, fees: ids as [string, string], details, pay, invoiced };
  }

  const refused = async (write: Promise<unknown>) => expect(await write.then(() => null, (e: unknown) => e)).toBeInstanceOf(ForeignKeyViolation);

  describe('Prisma: an invoiced entry keeps its payment', () => {
    it('a correction that leaves it out writes nothing', async () => {
      const w = await seed();
      const paid = await w.pay(w.fees[0]);
      await w.invoiced(w.fees[0]);
      await refused(store.payments.correct(w.o.id, paid.id, { expectedVersion: paid.version, reason: 'x', reasonCode: 'ENTERED_BY_MISTAKE', replacement: { ...w.details, allocations: [] } }, at(10)));
      expect(await store.payments.getById(w.o.id, paid.id)).toMatchObject({ status: 'POSTED', version: paid.version, allocatedMinor: 10_000n });
    });

    it('joining it into a payment with nothing left to give writes nothing', async () => {
      const w = await seed();
      const keep = await w.pay(w.fees[0]);
      const drop = await w.pay(w.fees[1]);
      await w.invoiced(w.fees[1]);
      await refused(store.payments.joinSame(w.o.id, { keepId: keep.id, keepVersion: keep.version, dropId: drop.id, dropVersion: drop.version }, at(10)));
      expect(await store.payments.getById(w.o.id, drop.id)).toMatchObject({ status: 'POSTED', version: drop.version, allocatedMinor: 10_000n });
    });
  });
}
