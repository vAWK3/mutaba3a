import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';
import { describeLedgerStoreVendorsContract } from './store-contract-vendors.js';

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
}
