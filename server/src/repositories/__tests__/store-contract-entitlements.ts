import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ProfileEntitlementRecord } from '../../platform/entitlements/resolve.js';
import type { AuditEventInput, LedgerStore } from '../ports.js';

/** MUT-1751, MUT-1782: the stored entitlements and each profile's version, one contract for memory and Postgres. */
export function describeEntitlementsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} entitlements`, () => {
    const at = new Date('2026-12-23T10:00:00Z');
    const plus = (ms: number) => new Date(at.getTime() + ms);
    const org = async (store: LedgerStore) => (await store.organizations.create({ name: 'Firm', slug: `ent-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
    const row = (organizationId: string, over: Partial<ProfileEntitlementRecord> = {}): ProfileEntitlementRecord => ({ id: randomUUID(), organizationId, key: 'hr.work_hours', limits: { employees: 5 }, source: 'PARTNER', sourceProvider: 'MALAFAT', sourceRef: 'a', startsAt: at, endsAt: null, revokedAt: null, grantedBy: 'test', createdAt: at, ...over });
    const event = (organizationId: string, action: string, id: string): AuditEventInput => ({ organizationId, actorType: 'SYSTEM', actorId: null, action, entityType: 'profile_entitlement', entityId: id, requestId: null });
    const grant = (store: LedgerStore, r: ProfileEntitlementRecord) => store.entitlements.grant({ row: r, audit: [event(r.organizationId, 'entitlement.granted', r.id)] });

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

    it('keeps one standing row per item, source and app; the same terms write nothing', async () => {
      const store = await makeStore();
      const a = await org(store);
      const first = row(a);
      expect(await grant(store, first)).toMatchObject({ changed: true, row: { id: first.id, limits: { employees: 5 } } });
      expect(await grant(store, row(a, { createdAt: plus(1), startsAt: plus(1) }))).toMatchObject({ changed: false, row: { id: first.id } });
      const next = row(a, { limits: { employees: 9 }, createdAt: plus(2), startsAt: plus(2) });
      expect(await grant(store, next)).toMatchObject({ changed: true });
      await grant(store, row(a, { sourceProvider: 'MTHOOL' }));
      await grant(store, row(a, { source: 'OPERATOR', sourceProvider: null, limits: null, sourceRef: null }));
      const live = await store.entitlements.liveRows(a);
      expect(live.map((r) => [r.source, r.sourceProvider, r.limits]).sort()).toEqual([['OPERATOR', null, null], ['PARTNER', 'MALAFAT', { employees: 9 }], ['PARTNER', 'MTHOOL', { employees: 5 }]]);
      expect((await store.audit.listByOrganization(a, 20)).filter((e) => e.action === 'entitlement.granted')).toHaveLength(4);
    });

    it('leaves one standing row when two grants of an item meet', async () => {
      const store = await makeStore();
      const a = await org(store);
      await Promise.all([1, 2, 3].map((employees) => grant(store, row(a, { limits: { employees } }))));
      expect(await store.entitlements.liveRows(a)).toHaveLength(1);
    });

    it('grants again after a row ran out, on the same terms', async () => {
      const store = await makeStore();
      const a = await org(store);
      await grant(store, row(a, { endsAt: plus(1000) }));
      expect((await grant(store, row(a, { endsAt: plus(5000), startsAt: plus(2000), createdAt: plus(2000) }))).changed).toBe(true);
    });

    it('ends the source’s own row on its own profile, once, audited with its id', async () => {
      const store = await makeStore();
      const [a, b] = [await org(store), await org(store)];
      const mine = row(a);
      await grant(store, mine);
      await grant(store, row(a, { sourceProvider: 'MTHOOL' }));
      const end = (organizationId: string) => store.entitlements.end({ organizationId, key: 'hr.work_hours', source: 'PARTNER', sourceProvider: 'MALAFAT', at: plus(5), audit: (id) => [event(organizationId, 'entitlement.ended', id)] });
      expect(await end(b)).toBe(false);
      expect(await end(a)).toBe(true);
      expect(await end(a)).toBe(false);
      expect((await store.entitlements.liveRows(a)).map((r) => r.sourceProvider)).toEqual(['MTHOOL']);
      expect((await store.audit.listByOrganization(a, 20)).filter((e) => e.action === 'entitlement.ended').map((e) => e.entityId)).toEqual([mine.id]);
    });
  });
}
