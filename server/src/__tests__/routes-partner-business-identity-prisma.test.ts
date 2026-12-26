import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import { ADMIN, accountantHarness, businessOf, json, person, read, type AccountantHarness } from './helpers/accountants.js';
import { partnerPerson, partnerPersonVerifier } from './helpers/partner-person.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * MUT-1970 (ADR-557) on Postgres (test:db): `business_identity_versions` and `partner_events`. Each identity writer moves
 * the version and records one event per CONNECTED app inside its own transaction; the feed's cursor stamps delivery;
 * the lag count reads undelivered events; provisioning with details writes them through Business details.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const MTHOOL = { 'x-service-token': 'mthool-service-token-with-at-least-32-chars' };

if (!url) {
  describe.skip('partner business identity on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());

  const harness = () => accountantHarness({ store, clientIdentity: { vault: VAULT }, oneBusinessIdentity: true, partnerServiceTokens: { MTHOOL: MTHOOL['x-service-token'] }, identityVerifier: partnerPersonVerifier });

  async function connected(h: AccountantHarness) {
    const owner = await person(h, { email: `partner-identity-${randomUUID()}@studio.ps`, displayName: 'Samer Haddad' });
    expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const profileId = await businessOf(h, owner, 'Haddad Studio');
    const integration = await store.integrations.connect({ organizationId: profileId, provider: 'MTHOOL', externalTenantId: `mt-${randomUUID()}`, displayName: 'Haddad', connectedByApiKeyId: null, at: h.now() });
    return { owner, profileId, integration };
  }
  const mine = async (profileId: string, after = 0) => (await store.partnerEvents.feed('MTHOOL', { afterSeq: after, limit: 500, at: new Date() })).filter((e) => e.organizationId === profileId);

  describe('partner business identity on Postgres (MUT-1970)', () => {
    it('the owner’s Business details, the address and PUT /v1/issuer each move the version and record an event in their transaction', async () => {
      const h = harness();
      const w = await connected(h);
      expect(await store.partnerEvents.businessIdentityVersion(w.profileId)).toBe(0);
      const put = await h.app.request(`/v1/profiles/${w.profileId}/tax-identity`, json({ businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', legalName: 'Samer Haddad', idNumber: '123456782' }, w.owner.auth, 'PUT'));
      expect(put.status, await put.clone().text()).toBe(200);
      const version = (await store.organizations.getById(w.profileId))!.version;
      const patched = await h.app.request(`/v1/profiles/${w.profileId}`, json({ address: { line1: 'Main St 1', city: 'Nazareth', country: 'IL' } }, { ...w.owner.auth, 'if-match': String(version) }, 'PATCH'));
      expect(patched.status, await patched.clone().text()).toBe(200);
      expect((await mine(w.profileId)).map((e) => e.version)).toEqual([1, 2]);
      const issuer = await h.app.request('/v1/issuer', json({ legalName: 'Samer H. Haddad', phone: '0501234567' }, w.owner.on(w.profileId), 'PUT'));
      expect(issuer.status, await issuer.clone().text()).toBe(200);
      const events = await mine(w.profileId);
      expect(events.length).toBeGreaterThanOrEqual(3);
      expect(events.every((e) => e.type === 'business_identity.changed' && e.integrationId === w.integration.id && e.provider === 'MTHOOL')).toBe(true);
      expect(await store.partnerEvents.businessIdentityVersion(w.profileId)).toBe(events.at(-1)!.version);

      const read1 = await h.app.request(`/partner/v1/MTHOOL/profiles/${w.profileId}/business-identity`, { headers: MTHOOL });
      expect(read1.status, await read1.clone().text()).toBe(200);
      expect(await read(read1)).toMatchObject({ legalName: 'Samer H. Haddad', number: { kind: 'idNumber', value: '123456782' }, address: { line1: 'Main St 1', city: 'Nazareth' }, version: events.at(-1)!.version });
    });

    it('the cursor stamps delivery; the lag count sees only undelivered, connected ones; a disconnected app gets nothing new', async () => {
      const h = harness();
      const w = await connected(h);
      const at = new Date();
      await store.taxIdentities.put(w.profileId, { legalName: 'A', tradeName: null, businessType: null, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, null, at);
      const [event] = await mine(w.profileId);
      expect(event).toMatchObject({ version: 1, deliveredAt: null });
      const later = new Date(at.getTime() + 25 * 3600_000);
      expect((await store.partnerEvents.laggingConnections(later)).MTHOOL).toBeGreaterThanOrEqual(1);
      await store.partnerEvents.feed('MTHOOL', { afterSeq: event!.seq, limit: 1, at });
      const all = await store.partnerEvents.feed('MTHOOL', { afterSeq: event!.seq - 1, limit: 1, at });
      expect(all[0]).toMatchObject({ seq: event!.seq, deliveredAt: expect.any(Date) });

      await store.integrations.disconnect(w.integration.id, at);
      await store.issuing.reconcileIdentity(w.profileId, { identity: null, address: { addressLine1: 'Main St 1', city: 'Nazareth', postalCode: null, addressCountry: 'IL' }, copy: {} }, at);
      expect(await store.partnerEvents.businessIdentityVersion(w.profileId)).toBe(2);
      expect(await mine(w.profileId)).toEqual([]);
    });

    it('provisioning with details writes them through Business details on the new profile', async () => {
      const h = harness();
      const tenant = `mt-new-${randomUUID()}`;
      const owner = await partnerPerson(store, h.now());
      const res = await h.app.request('/partner/v1/MTHOOL/profiles', json({ externalTenantId: tenant, displayName: 'Haddad', businessIdentity: { businessType: 'COMPANY', legalName: 'Haddad Ltd', companyNumber: '515251312', address: { line1: 'Main St 1', city: 'Nazareth', country: 'IL' } } }, { ...MTHOOL, ...owner.headers }));
      expect(res.status, await res.clone().text()).toBe(201);
      const { profileId } = await read(res);
      expect((await store.organizations.getById(profileId))?.ownerUserId).toBe(owner.userId);
      expect(await store.taxIdentities.get(profileId)).toMatchObject({ legalName: 'Haddad Ltd', businessType: 'COMPANY', companyNumber: '515251312' });
      expect(await store.organizations.getById(profileId)).toMatchObject({ addressLine1: 'Main St 1', city: 'Nazareth', addressCountry: 'IL' });
      expect((await mine(profileId)).map((e) => e.version)).toEqual([1, 2]);
    });
  });
}
