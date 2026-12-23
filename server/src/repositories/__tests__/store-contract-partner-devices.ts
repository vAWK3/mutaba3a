import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CreatePartnerDeviceInput } from '../../platform/devices/records.js';
import type { LedgerStore } from '../ports.js';

/** MUT-1176: partner devices, one contract for memory and Postgres. */
export function describePartnerDevicesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} partner devices`, () => {
    const at = new Date('2026-12-23T10:00:00Z');
    const plus = (ms: number) => new Date(at.getTime() + ms);
    const hex = () => (randomUUID() + randomUUID()).replace(/-/g, '');
    const org = async (store: LedgerStore) => (await store.organizations.create({ name: 'Shop', slug: `shop-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
    const input = (organizationId: string, over: Partial<CreatePartnerDeviceInput> = {}): CreatePartnerDeviceInput => {
      const id = randomUUID();
      return { id, organizationId, app: 'SONDOK', name: 'Counter', scopes: ['issuing:device'], environment: 'test', codeDigest: hex(), codeExpiresAt: plus(600_000), pairedByUserId: randomUUID(), at, max: 50, audit: [{ organizationId, actorType: 'DEVICE', actorId: id, action: 'partner_device.pairing_started', entityType: 'partner_device', entityId: id, requestId: null }], ...over };
    };
    const token = () => ({ prefix: hex().slice(0, 8), tokenHash: hex(), platform: 'web', appVersion: null, expiresAt: plus(86_400_000) });

    it('numbers per profile, never twice, two pairings at once included, and stops at the cap', async () => {
      const store = await makeStore();
      const [a, b] = [await org(store), await org(store)];
      const made = await Promise.all([store.partnerDevices.create(input(a)), store.partnerDevices.create(input(a)), store.partnerDevices.create(input(b))]);
      expect([made[0]!.number, made[1]!.number].sort()).toEqual([1, 2]);
      expect(made[2]!.number).toBe(1);
      await store.partnerDevices.revoke({ organizationId: a, id: made[0]!.id, reason: 'REVOKED_BY_OWNER', byUserId: null, at, audit: [] });
      expect((await store.partnerDevices.create(input(a)))!.number).toBe(3);
      expect(await store.partnerDevices.create(input(a, { max: 2 }))).toBeNull();
      // Codes that ran out leave room.
      expect((await store.partnerDevices.create(input(a, { max: 2, at: plus(700_000), codeExpiresAt: plus(1_300_000) })))!.number).toBe(4);
      expect((await store.partnerDevices.list(a)).map((d) => d.number)).toEqual([4, 3, 2, 1]);
    });

    it('uses a code once, only while it stands, and audits with it', async () => {
      const store = await makeStore();
      const a = await org(store);
      const pending = input(a);
      await store.partnerDevices.create(pending);
      const use = (when: Date) => store.partnerDevices.activate({ id: pending.id, codeDigest: pending.codeDigest, ...token(), at: when, audit: [{ organizationId: a, actorType: 'DEVICE', actorId: pending.id, action: 'partner_device.paired', entityType: 'partner_device', entityId: pending.id, requestId: null }] });
      expect(await use(plus(600_000))).toBeNull();
      const used = await Promise.all([use(plus(1000)), use(plus(1000))]);
      expect(used.filter(Boolean)).toHaveLength(1);
      const active = used.find(Boolean)!;
      expect(active).toMatchObject({ status: 'ACTIVE', codeDigest: null, platform: 'web' });
      expect(await store.partnerDevices.findByCodeDigest(pending.codeDigest)).toBeNull();
      expect((await store.partnerDevices.findByPrefix(active.prefix!))?.id).toBe(pending.id);
      expect((await store.audit.listByOrganization(a, 10)).map((e) => [e.action, e.actorType]).sort()).toEqual([['partner_device.paired', 'DEVICE'], ['partner_device.pairing_started', 'DEVICE']]);
    });

    it('ends a device or an open code of its own profile, once', async () => {
      const store = await makeStore();
      const [a, b] = [await org(store), await org(store)];
      const pending = input(a);
      await store.partnerDevices.create(pending);
      const end = (organizationId: string) => store.partnerDevices.revoke({ organizationId, id: pending.id, reason: 'REVOKED_BY_OWNER', byUserId: pending.pairedByUserId, at: plus(5), audit: [] });
      expect(await end(b)).toBeNull();
      expect(await store.partnerDevices.getById(b, pending.id)).toBeNull();
      expect(await end(a)).toMatchObject({ changed: true, device: { status: 'REVOKED', codeDigest: null, revokedByUserId: pending.pairedByUserId } });
      expect(await end(a)).toMatchObject({ changed: false });
      expect(await store.partnerDevices.activate({ id: pending.id, codeDigest: pending.codeDigest, ...token(), at: plus(6), audit: [] })).toBeNull();
    });
  });
}
