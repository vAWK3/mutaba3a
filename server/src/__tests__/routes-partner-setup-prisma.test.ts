import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import type { IdentityClaims } from '../identity/token.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import { accountantHarness, businessOf, person, read } from './helpers/accountants.js';

/**
 * MUT-2505 and MUT-2506 (ADR-806) on Postgres (test:db): the migration's tables, two writers of one group at once, the
 * printed bank account changed and changed back, an app's HR managers and `money_setup.changed`.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const PAGE = 'setup-page-service-token-with-32-characters';
const MTHOOL = 'mthool-service-token-with-at-least-32-chars';

if (!url) {
  describe.skip('business setup on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());

  /** The signed-in moment is the app's own clock. */
  let clock = () => new Date();
  const verifier = { verify: async (uid: string): Promise<IdentityClaims> => ({ uid, email: null, emailVerified: false, authTime: clock(), authMethod: 'passkey' }) };
  const team = { check: async () => ({ verdict: 'UNKNOWN' as const, stale: false, source: null, role: null }) };

  async function owned() {
    const h = accountantHarness({ store, businessDetails: true, businessSetup: { pageToken: PAGE, verifier, team }, partnerServiceTokens: { MTHOOL } });
    clock = () => h.now();
    const owner = await person(h, { email: `setup-${randomUUID()}@studio.ps`, displayName: 'Samer' });
    const id = await businessOf(h, owner, 'Haddad Studio');
    const uid = `uid-${randomUUID()}`;
    await store.barmajiyatIdentities.link({ uid, userId: owner.userId, proof: 'PASSWORD', at: h.now(), audit: [] });
    const call = (path: string, verb = 'GET', body?: unknown, version?: string) =>
      h.app.request(`/partner/v1/SETUP/profiles/${id}/setup${path}`, {
        method: verb,
        headers: { 'x-service-token': PAGE, authorization: `Bearer ${uid}`, 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...(version ? { 'if-match': version } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    return { h, id, uid, call };
  }

  describe('business setup on Postgres (MUT-2505, MUT-2506)', () => {
    it('reaches the database through /ready with the setup on', async () => {
      const { h } = await owned();
      expect((await h.app.request('/ready')).status).toBe(200);
    });

    it('lets one of two writers on the same version win', async () => {
      const { call } = await owned();
      const { versions } = await read(await call('/business'));
      const [a, b] = await Promise.all([call('/business/name', 'PATCH', { name: 'First' }, versions.name), call('/business/name', 'PATCH', { name: 'Second' }, versions.name)]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(['First', 'Second']).toContain((await read(await call('/business'))).name);
    });

    it('changes the printed bank account and back, telling a connected app', async () => {
      const { h, id, call } = await owned();
      await store.integrations.connect({ organizationId: id, provider: 'MTHOOL', externalTenantId: `mt-${randomUUID()}`, displayName: 'Haddad', connectedByApiKeyId: null, at: h.now() });
      const put = async (accountNumber: string) => {
        const { versions } = await read(await call('/money'));
        const res = await call('/money/bank-account', 'PUT', { bankCode: '12', branch: '600', accountNumber, holder: 'Samer' }, versions.bank);
        expect(res.status, await res.clone().text()).toBe(200);
      };
      await put('123456789');
      await put('987654321');
      await put('123456789');
      const money = await read(await call('/money'));
      expect([money.bankAccount.accountLast4, money.otherBankAccounts.length]).toEqual(['6789', 1]);
      const feed = (await store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 500, at: new Date() })).filter((e) => e.organizationId === id);
      expect(feed.map((e) => e.type)).toContain('money_setup.changed');
    });

    it('keeps an app’s HR managers, once each', async () => {
      const { h, id } = await owned();
      await store.integrations.connect({ organizationId: id, provider: 'MTHOOL', externalTenantId: `mt-${randomUUID()}`, displayName: 'Haddad', connectedByApiKeyId: null, at: h.now() });
      const app = (verb: string, path: string) => h.app.request(`/partner/v1/MTHOOL/profiles/${id}/setup/people-editors${path}`, { method: verb, headers: { 'x-service-token': MTHOOL } });
      expect((await app('PUT', '/hr-1')).status).toBe(204);
      expect((await app('PUT', '/hr-1')).status).toBe(204);
      expect((await read(await app('GET', ''))).uids).toEqual(['hr-1']);
      expect((await app('DELETE', '/hr-1')).status).toBe(204);
      expect((await read(await app('GET', ''))).uids).toEqual([]);
    });
  });
}
