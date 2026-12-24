import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { BusinessPaperTypeRecord, LedgerStore } from '../ports.js';

const at = (ms: number) => new Date(Date.UTC(2026, 11, 24, 10, 0, 0, ms));

/** MUT-2400 (ADR-766): a profile's copies of custom document types, one contract for the memory store and Postgres. */
export function describePaperTypesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name}: custom document types (MUT-2400)`, () => {
    const profile = (store: LedgerStore) => store.organizations.create({ name: 'Types', slug: `t-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }).then((o) => o.id);
    const type = (organizationId: string, kind: string, over: Partial<BusinessPaperTypeRecord> = {}): BusinessPaperTypeRecord => ({
      id: randomUUID(), organizationId, kind, askingOrganizationId: randomUUID(), libraryTypeId: 'opaque id, not a uuid', name: 'عقد إيجار', removedAt: null, createdByUserId: null, createdAt: at(1), ...over,
    });

    it('keeps one row per profile and kind, which takes a new name and removal', async () => {
      const store = await makeStore();
      const [a, b] = [await profile(store), await profile(store)];
      const first = type(a, 'custom_000000000001');
      expect(await store.businessPapers.saveType(first, 20)).toEqual({ kind: 'saved', type: first, added: true });
      const again = await store.businessPapers.saveType(type(a, 'custom_000000000001', { name: 'Lease', removedAt: at(2) }), 20);
      expect(again).toEqual({ kind: 'saved', type: { ...first, name: 'Lease', removedAt: at(2) }, added: false });
      expect((await store.businessPapers.saveType(type(b, 'custom_000000000001'), 20)).kind).toBe('saved');
      await store.businessPapers.saveType(type(a, 'custom_000000000002', { createdAt: at(3) }), 20);
      expect((await store.businessPapers.types(a)).map((t) => [t.kind, t.name])).toEqual([['custom_000000000001', 'Lease'], ['custom_000000000002', 'عقد إيجار']]);
      expect(await store.businessPapers.types(b)).toHaveLength(1);
    });

    it('caps the types not removed, also when two are added at once; a known one still saves', async () => {
      const store = await makeStore();
      const a = await profile(store);
      await store.businessPapers.saveType(type(a, 'custom_000000000001', { removedAt: at(1) }), 1);
      const results = await Promise.all(['custom_000000000002', 'custom_000000000003'].map((kind) => store.businessPapers.saveType(type(a, kind), 1)));
      expect(results.map((r) => r.kind).sort()).toEqual(['cap', 'saved']);
      const kept = (await store.businessPapers.types(a)).find((t) => t.removedAt === null)!;
      expect((await store.businessPapers.saveType(kept, 1)).kind).toBe('saved');
    });
  });
}
