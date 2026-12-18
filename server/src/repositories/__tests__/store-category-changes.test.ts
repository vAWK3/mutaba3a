import { afterAll, describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../memory.js';
import { PrismaLedgerStore } from '../prisma.js';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-2136 (ADR-647): `expenseCategories.applyChanges`, the one write behind a template offer and the categories
 * review, behaves the same in the memory store (tests, local mode) and Postgres.
 */
function describeCategoryChanges(name: string, make: () => Promise<LedgerStore>, options: { concurrent: boolean }) {
  describe(`${name}: expenseCategories.applyChanges (MUT-2136)`, () => {
    const at = new Date(Date.UTC(2026, 11, 18, 9, 0, 0));
    async function profile() {
      const store = await make();
      const unique = Math.random().toString(36).slice(2, 10);
      const { personalOrganization } = await store.users.create({ email: `cat-${unique}@studio.ps`, displayName: 'Rana', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: `personal-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
      await store.expenseCategories.seed(personalOrganization.id, [{ name: 'Office Rent', color: null }, { name: 'معاشات', color: null }], at);
      return { store, organizationId: personalOrganization.id };
    }

    it('adds what is missing, skips a twin in another language, archives without deleting, stamps the review', async () => {
      const { store, organizationId } = await profile();
      const [rent] = await store.expenseCategories.list(organizationId, { includeArchived: true });
      const result = await store.expenseCategories.applyChanges(organizationId, { add: [{ name: 'Feed', color: '#65a30d', groupKey: 'animals' }, { name: 'Salaries', color: null }], archive: [rent!.id], restore: [], reviewedAt: at }, at);
      expect(result.added.map((c) => [c.name, c.groupKey])).toEqual([['Feed', 'animals']]);
      expect(result.archived.map((c) => [c.id, c.archivedAt?.toISOString(), c.version])).toEqual([[rent!.id, at.toISOString(), 2]]);
      expect((await store.expenseCategories.list(organizationId, { includeArchived: true })).map((c) => c.name).sort()).toEqual(['Feed', 'Office Rent', 'معاشات']);
      expect((await store.organizations.getById(organizationId))!.categoriesReviewedAt).toEqual(at);
    });

    it('restores an archived match instead of adding a twin, and ignores ids of another profile', async () => {
      const { store, organizationId } = await profile();
      const other = await profile();
      const [rent] = await store.expenseCategories.list(organizationId, { includeArchived: true });
      await store.expenseCategories.applyChanges(organizationId, { add: [], archive: [rent!.id], restore: [] }, at);
      const [otherRent] = await other.store.expenseCategories.list(other.organizationId, { includeArchived: true });
      const result = await store.expenseCategories.applyChanges(organizationId, { add: [{ name: 'إيجار المكتب', color: null }], archive: [otherRent!.id], restore: [] }, at);
      expect(result).toMatchObject({ added: [], archived: [], restored: [expect.objectContaining({ id: rent!.id, archivedAt: null })] });
      expect((await other.store.expenseCategories.getById(other.organizationId, otherRent!.id))!.archivedAt).toBeNull();
      expect((await store.organizations.getById(organizationId))!.categoriesReviewedAt ?? null).toBeNull();
    });

    it.runIf(options.concurrent)('two applies at once add one row', async () => {
      const { store, organizationId } = await profile();
      const add = () => store.expenseCategories.applyChanges(organizationId, { add: [{ name: 'Fuel', color: null }], archive: [], restore: [] }, at);
      const [a, b] = await Promise.all([add(), add()]);
      expect(a.added.length + b.added.length).toBe(1);
      expect((await store.expenseCategories.list(organizationId, { includeArchived: true })).filter((c) => c.name === 'Fuel')).toHaveLength(1);
    });
  });
}

const memory = new MemoryLedgerStore();
describeCategoryChanges('Memory', async () => memory, { concurrent: false });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
if (url) {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  describeCategoryChanges('Prisma', async () => store, { concurrent: true });
}
