import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/** MUT-1751: the stored entitlements and each profile's version, one contract for memory and Postgres. */
export function describeEntitlementsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} entitlements`, () => {
    const at = new Date('2026-12-23T10:00:00Z');
    const org = async (store: LedgerStore) => (await store.organizations.create({ name: 'Firm', slug: `ent-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;

    it('moves the version once per change of the answer, two readers at once included', async () => {
      const store = await makeStore();
      const [a, b] = [await org(store), await org(store)];
      const observe = (organizationId: string, digest: string) => store.entitlements.observe({ organizationId, digest: digest.repeat(64), at });
      expect((await observe(a, 'a')).version).toBe(1);
      expect(await observe(a, 'a')).toEqual({ version: 1, changed: false });
      const two = await Promise.all([observe(a, 'b'), observe(a, 'b')]);
      expect(two.map((r) => r.version)).toEqual([2, 2]);
      expect(two.filter((r) => r.changed)).toHaveLength(1);
      expect((await observe(a, 'a')).version).toBe(3);
      expect((await observe(b, 'z')).version).toBe(1);
    });
  });
}
