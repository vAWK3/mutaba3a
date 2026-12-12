import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { profileExportPages } from '../../records-file/export.js';
import { PrismaLedgerStore } from '../prisma.js';
import { EXPORT_SNAPSHOTS_PER_INSTANCE } from '../prisma-records-export.js';

/**
 * MUT-908: a records export reads every page from one REPEATABLE READ snapshot, so a payment recorded while the file
 * downloads never lands in it without its allocations; each export holds one pooled connection until it ends, and at
 * most EXPORT_SNAPSHOTS_PER_INSTANCE are open at once.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const AT = new Date('2026-10-01T08:00:00.000Z');

if (!url) {
  describe.skip('Prisma records-export snapshot (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());

  async function profile() {
    const tag = randomUUID().slice(0, 8);
    const { user } = await store.users.create({ email: `snap-${tag}@studio.ps`, displayName: 'Rana', passwordHash: null, locale: 'en', personal: { name: 'Personal', slug: `snap-${tag}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const membership = (await store.memberships.listByUser(user.id))[0]!;
    const organization = (await store.organizations.getById(membership.organizationId))!;
    const customer = await store.customers.create({ organizationId: organization.id, name: 'Bakery', email: null, phone: null, notes: null, vatTreatment: 'EXEMPT' }, AT);
    const owed = await store.receivables.createAdjustment({ organizationId: organization.id, customerId: customer.id, projectId: null, currency: 'ILS', netMinor: 10_000n, vatMinor: 0n, grossMinor: 10_000n, vatTreatment: 'EXEMPT', vatRateBasisPoints: 0, title: 'Menu', postingDate: '2026-10-01', dueDate: '2026-10-31', postedAt: AT, createdByUserId: user.id, requestId: null }, AT);
    return { user, membership, organization, customer, owed };
  }

  const pay = (p: Awaited<ReturnType<typeof profile>>) =>
    store.payments.create({ organizationId: p.organization.id, customerId: p.customer.id, projectId: null, currency: 'ILS', amountMinor: 4_000n, receivedOn: '2026-10-02', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: p.user.id, origin: 'CAPTURE', captureSource: null, allocations: [{ receivableId: p.owed.id, amountMinor: 4_000n }] }, AT);

  describe('Prisma records-export snapshot (MUT-908)', () => {
    it('a payment and its allocation recorded mid-export are both absent, never one without the other', async () => {
      const p = await profile();
      await pay(p);
      const pages = profileExportPages(store, { person: p.user, organization: p.organization, membership: p.membership }, 1);
      const seen = new Map<string, number>();
      let paid = false;
      for await (const page of pages) {
        // Once the first page is out, someone records another payment that settles part of the same Owed.
        if (!paid) {
          paid = true;
          await pay(p);
        }
        seen.set(page.field, (seen.get(page.field) ?? 0) + page.entries.length);
      }
      expect(seen.get('pays')).toBe(1);
      expect(seen.get('allocs')).toBe(1);
      // the next export sees both
      const after = new Map<string, number>();
      for await (const page of profileExportPages(store, { person: p.user, organization: p.organization, membership: p.membership })) after.set(page.field, (after.get(page.field) ?? 0) + page.entries.length);
      expect(after.get('pays')).toBe(2);
      expect(after.get('allocs')).toBe(2);
    });

    it('a cancelled download releases its snapshot; past the cap a new export waits for one to close', async () => {
      const p = await profile();
      const subject = { person: p.user, organization: p.organization, membership: p.membership };
      const open = await Promise.all(Array.from({ length: EXPORT_SNAPSHOTS_PER_INSTANCE }, () => store.recordsExport.snapshot()));
      let third = false;
      const waiting = store.recordsExport.snapshot().then((s) => {
        third = true;
        return s;
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(third).toBe(false);
      await open[0]!.close();
      const s3 = await waiting;
      expect(third).toBe(true);
      await Promise.all([open[1]!.close(), s3.close()]);
      // an export abandoned after its first page (return()) frees its slot: the cap's worth of exports run after it
      const abandoned = profileExportPages(store, subject);
      await abandoned.next();
      await abandoned.return(undefined);
      const again = await Promise.all(Array.from({ length: EXPORT_SNAPSHOTS_PER_INSTANCE }, () => store.recordsExport.snapshot()));
      await Promise.all(again.map((s) => s.close()));
    });

    it('measures a 1,000-row export inside one snapshot (pool: one connection per open export)', async () => {
      const p = await profile();
      for (let i = 0; i < 1_000; i += 100) {
        await Promise.all(Array.from({ length: 100 }, (_, j) => store.conversions.create({ organizationId: p.organization.id, occurredOn: '2026-10-05', amountMinor: BigInt(100 + i + j), currency: 'USD', toAmountMinor: 365n, toCurrency: 'ILS', notes: null, createdByUserId: p.user.id }, AT)));
      }
      const started = performance.now();
      let rows = 0;
      for await (const page of profileExportPages(store, { person: p.user, organization: p.organization, membership: p.membership })) rows += page.entries.length;
      const ms = performance.now() - started;
      console.info(`MUT-908: ${rows} rows exported in ${ms.toFixed(0)} ms inside one snapshot`);
      expect(rows).toBeGreaterThanOrEqual(1_000);
      expect(ms).toBeLessThan(30_000);
    });
  });
}
