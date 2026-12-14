import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import { ADMIN, JOB, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * MUT-1962 (ADR-554) on Postgres (test:db): the issuer copy is written in the owner's transaction (`applyIssuerCopy` from
 * the tax identity's put and the profile's updateOwned), and `issuing.identityRows` reads it back.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const ID = '123456782';
const VAT_FILE = '300000007';
const ISSUER = { legalName: 'Samer Haddad', vatId: ID, dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' };

if (!url) {
  describe.skip('one business identity on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());

  async function business(h: AccountantHarness) {
    const owner = await person(h, { email: `identity-${randomUUID()}@studio.ps`, displayName: 'Samer Haddad' });
    expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const profileId = await businessOf(h, owner, 'Haddad Studio');
    return { owner, profileId, on: owner.on(profileId) };
  }

  describe('one business identity on Postgres (MUT-1962)', () => {
    it('write-through, the identity PUT and the address PATCH keep the copy; identityRows reads it', async () => {
      const h = accountantHarness({ store, clientIdentity: { vault: VAULT }, oneBusinessIdentity: true });
      const w = await business(h);
      const saved = await h.app.request('/v1/issuer', json(ISSUER, w.on, 'PUT'));
      expect(saved.status, await saved.clone().text()).toBe(200);
      expect(await store.organizations.getById(w.profileId)).toMatchObject({ addressLine1: 'Main St 1', city: 'Nazareth' });

      const identity = await read(await h.app.request(`/v1/profiles/${w.profileId}/tax-identity`, { headers: w.owner.auth }));
      expect(identity).toMatchObject({ legalName: 'Samer Haddad', businessType: 'LICENSED', idNumber: { last4: '6782' } });
      const put = await h.app.request(`/v1/profiles/${w.profileId}/tax-identity`, json({ vatFileNumber: VAT_FILE }, { ...w.owner.auth, 'if-match': String(identity.version) }, 'PUT'));
      expect(put.status, await put.clone().text()).toBe(200);
      expect((await store.issuing.getIssuer(w.profileId))!.vatId).toBe(VAT_FILE);

      const version = (await store.organizations.getById(w.profileId))!.version;
      const patched = await h.app.request(`/v1/profiles/${w.profileId}`, json({ address: { line1: 'Harbour Rd 9', city: 'Haifa', country: 'IL' } }, { ...w.owner.auth, 'if-match': String(version) }, 'PATCH'));
      expect(patched.status, await patched.clone().text()).toBe(200);
      expect(await store.issuing.getIssuer(w.profileId)).toMatchObject({ address: 'Harbour Rd 9', city: 'Haifa' });

      let after: string | null = null;
      let mine = null;
      for (;;) {
        const rows = await store.issuing.identityRows(after, 200);
        mine ??= rows.find((r) => r.organizationId === w.profileId) ?? null;
        if (rows.length < 200 || mine) break;
        after = rows[rows.length - 1]!.organizationId;
      }
      expect(mine).toMatchObject({ business: true, issuer: { vatId: VAT_FILE, city: 'Haifa' }, identity: { vatFileNumber: VAT_FILE }, address: { addressLine1: 'Harbour Rd 9', city: 'Haifa' } });
    });

    it('MUT-1963: the reconcile fills a profile set up before, in one transaction, and leaves its issued document as it was', async () => {
      const h = accountantHarness({ store, clientIdentity: { vault: VAULT } });
      const w = await business(h);
      expect((await h.app.request('/v1/issuer', json(ISSUER, w.on, 'PUT'))).status).toBe(200);
      expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, w.on, 'PUT'))).status).toBe(200);
      const customer = await read(await h.app.request('/v1/customers', json({ name: 'Dana' }, { ...w.on, ...idem() })));
      const issued = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Flutter', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] }, { ...w.on, ...idem() }));
      expect(issued.status, await issued.clone().text()).toBe(201);
      const documentId = (await read(issued)).id as string;
      const before = await (await h.app.request(`/v1/issued-documents/${documentId}`, { headers: w.on })).text();
      const run = await h.app.request('/jobs/v1/business-identity/reconcile?dryRun=false', { method: 'POST', headers: JOB });
      expect(run.status, await run.clone().text()).toBe(200);
      expect((await read(await h.app.request(`/v1/profiles/${w.profileId}/tax-identity`, { headers: w.owner.auth }))).idNumber).toEqual({ last4: '6782' });
      expect(await store.organizations.getById(w.profileId)).toMatchObject({ addressLine1: 'Main St 1', city: 'Nazareth' });
      expect(await (await h.app.request(`/v1/issued-documents/${documentId}`, { headers: w.on })).text()).toBe(before);
      const rows = await store.issuing.identityRows(null, 10_000);
      expect(rows.find((r) => r.organizationId === w.profileId)?.latest).toMatchObject({ printed: { vatId: ID } });
    });
  });
}
