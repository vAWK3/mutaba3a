import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreVendorsContract } from './store-contract-vendors.js';
import { suggestVendors } from '../../vendors/suggest.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma LedgerStore vendors contract (MUT-254) (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeLedgerStoreVendorsContract('Prisma', async () => store);

  // MUT-869 AC5: a typed search over 3,000 vendors stays fast; measured and logged, asserted only at 2x the 100 ms target.
  describe('Prisma vendors search timing (MUT-869)', () => {
    it('3,000 vendors: typed search p95 under 200 ms', async () => {
      const slug = `timing-${Math.random().toString(36).slice(2, 10)}`;
      const org = await store.organizations.create({ name: 'Timing', slug, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const base = Date.UTC(2026, 9, 24, 10, 0, 0);
      for (let i = 0; i < 3000; i += 1) await store.vendors.resolve({ organizationId: org.id, name: `Vendor ${i} Trading` }, new Date(base + i * 1000));
      const samples: number[] = [];
      for (let i = 0; i < 20; i += 1) {
        const started = performance.now();
        await store.vendors.search(org.id, `vendr ${i * 97}`, 10);
        samples.push(performance.now() - started);
      }
      samples.sort((a, b) => a - b);
      const p95 = samples[Math.ceil(samples.length * 0.95) - 1]!;
      console.log(`MUT-869 vendors.search p95 ${p95.toFixed(1)} ms over 3,000 vendors`);
      expect(p95).toBeLessThan(200);
    }, 120_000);
  });

  // MUT-1029 AC8: the ranked empty-vendor list over 5,000 expenses; target 150 ms, asserted at 2x, the measure logged.
  describe('Prisma vendor ranking timing (MUT-1029)', () => {
    it('5,000 expenses over 120 vendors: ranked list p95 under 300 ms', async () => {
      const slug = `ranking-${Math.random().toString(36).slice(2, 10)}`;
      const org = await store.organizations.create({ name: 'Ranking', slug, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const { user } = await store.users.create({ email: `${slug}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: org.id, personal: { name: 'Personal', slug: `p-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: new Date() });
      const base = Date.UTC(2026, 0, 1, 6, 0, 0);
      const vendors: string[] = [];
      for (let i = 0; i < 120; i += 1) vendors.push((await store.vendors.resolve({ organizationId: org.id, name: `Vendor ${i} Trading` }, new Date(base + i * 1000)))!.id);
      for (let i = 0; i < 5000; i += 1) {
        const day = new Date(base + Math.floor(i / 15) * 86_400_000).toISOString().slice(0, 10);
        await store.expenses.create(
          { organizationId: org.id, occurredOn: day, occurredTime: `${String(7 + (i % 12)).padStart(2, '0')}:00`, amountMinor: BigInt(1_000 + (i % 37) * 100), currency: 'ILS', title: null, vendor: 'V', vendorId: vendors[(i * 7) % 120]!, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id },
          new Date(base + i * 60_000),
        );
      }
      const now = new Date('2026-12-14T06:00:00Z');
      const samples: number[] = [];
      for (let i = 0; i < 20; i += 1) {
        const started = performance.now();
        const result = await suggestVendors(store, org.id, { q: '', limit: 10, context: { on: '2026-12-14', amountMinor: BigInt(1_000 + i * 100), currency: 'ILS' }, timezone: 'Asia/Jerusalem', now });
        samples.push(performance.now() - started);
        expect(result.ranking).toBe('context');
      }
      samples.sort((a, b) => a - b);
      const p95 = samples[Math.ceil(samples.length * 0.95) - 1]!;
      console.log(`MUT-1029 ranked vendors p95 ${p95.toFixed(1)} ms over 5,000 expenses, 120 vendors`);
      expect(p95).toBeLessThan(300);
    }, 600_000);
  });
}
