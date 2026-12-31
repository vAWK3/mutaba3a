import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { IdentityClaims } from '../identity/token.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { ADMIN, accountantHarness, businessOf, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';
import { delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { seedBrandPack } from './helpers/malafat-issuing.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * MUT-2791: phone, email and website save before the business has its legal name, type and number
 * (PUT /v1/business-brand/contacts and the setup page's contact change), and the invoicing details take them when first
 * saved. Once those exist they alone hold the contacts.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const PAGE = 'setup-page-service-token-with-32-characters';
const ID = '123456782';
const HELD = { phone: '0501234567', email: 'office@haddad.studio', website: 'https://haddad.studio' };
const ISSUER = { legalName: 'Samer Haddad', vatId: ID, dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth' };

function harness(app: Record<string, unknown> = {}) {
  const uids = new Map<string, string>();
  const verifier = {
    verify: async (uid: string): Promise<IdentityClaims | null> => (uids.has(uid) ? { uid, email: null, emailVerified: false, authTime: h.now(), authMethod: 'passkey' as const } : null),
  };
  const team = { check: async () => ({ verdict: 'UNKNOWN' as const, stale: false, source: null, role: null }) };
  const h: AccountantHarness = accountantHarness({ clientIdentity: { vault: VAULT }, oneBusinessIdentity: true, businessSetup: { pageToken: PAGE, verifier, team }, ...app });
  return { h, uids };
}

async function business(options: Record<string, unknown> = {}) {
  const { h, uids } = harness(options);
  const owner = await person(h, { displayName: 'Samer Haddad' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  const uid = `uid-${randomUUID()}`;
  uids.set(uid, owner.userId);
  await h.store.barmajiyatIdentities.link({ uid, userId: owner.userId, proof: 'PASSWORD', at: h.now(), audit: [] });
  const on = owner.on(profileId);
  const setupCall = (path: string, init: { verb?: string; body?: unknown; version?: string } = {}) =>
    h.app.request(`/partner/v1/SETUP/profiles/${profileId}/setup/business${path}`, {
      method: init.verb ?? 'GET',
      headers: { 'x-service-token': PAGE, authorization: `Bearer ${uid}`, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.version ? { 'idempotency-key': randomUUID(), 'if-match': init.version } : {}) },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    });
  const page = async () => read(await setupCall(''));
  const patchContact = (body: unknown, version: string) => setupCall('/contact', { verb: 'PATCH', body, version });
  const brand = async () => read(await h.app.request('/v1/business-brand', { headers: on }));
  const hold = (body: unknown, headers: Record<string, string> = on) => h.app.request('/v1/business-brand/contacts', json(body, headers, 'PUT'));
  const putIssuer = (body: unknown, version?: number) => h.app.request('/v1/issuer', json(body, { ...on, ...(version ? { 'if-match': String(version) } : {}) }, 'PUT'));
  return { h, owner, profileId, on, brand, hold, page, patchContact, putIssuer };
}

async function putIdentity(h: AccountantHarness, owner: Person, profileId: string, body: Record<string, unknown>) {
  const res = await h.app.request(`/v1/profiles/${profileId}/tax-identity`, json(body, owner.auth, 'PUT'));
  expect(res.status, await res.clone().text()).toBe(200);
}

const reason = async (res: Response) => [res.status, (await read(res)).error.details?.reason ?? null];

describe('PUT /v1/business-brand/contacts before the business has a number', () => {
  it('saves them, shows them in the brand and on the setup page, audits and tells partner apps', async () => {
    const w = await business();
    const before = await w.h.store.partnerEvents.businessIdentityVersion(w.profileId);
    const res = await w.hold(HELD);
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).contacts).toEqual(HELD);
    const brand = await w.brand();
    expect(brand.contacts).toEqual(HELD);
    expect(brand.tiers.essential).not.toContain('contact');
    expect(brand.tiers.essential).toEqual(expect.arrayContaining(['legalName', 'number']));
    expect(await w.page()).toMatchObject(HELD);
    expect(await w.h.store.partnerEvents.businessIdentityVersion(w.profileId)).toBe(before + 1);
    const audit = (await w.h.store.audit.listByOrganization(w.profileId, 50)).filter((r) => r.action === 'business_brand.saved');
    expect(audit).toEqual([expect.objectContaining({ actorId: w.owner.userId, metadata: { fields: ['email', 'phone', 'website'] } })]);
    expect(await w.h.store.issuing.getIssuer(w.profileId)).toBeNull();
  });

  it('keeps a field left out, clears null and blank, and counts nothing when nothing changes', async () => {
    const w = await business();
    await w.hold(HELD);
    const version = await w.h.store.partnerEvents.businessIdentityVersion(w.profileId);
    expect((await read(await w.hold({ phone: HELD.phone }))).contacts).toEqual(HELD);
    expect(await w.h.store.partnerEvents.businessIdentityVersion(w.profileId)).toBe(version);
    expect((await read(await w.hold({ email: null, website: '  ' }))).contacts).toEqual({ phone: HELD.phone, email: null, website: null });
  });

  it('refuses a bad email and an empty body (422), and saves nothing', async () => {
    const w = await business();
    for (const body of [{ email: 'not-an-email' }, {}, { phone: 'x'.repeat(41) }, { fax: '1' }]) expect((await w.hold(body)).status, JSON.stringify(body)).toBe(422);
    expect((await w.brand()).contacts).toEqual({ phone: null, email: null, website: null });
  });

  it('is 409 VERSION_MISMATCH once the invoicing details exist, which stay as they are', async () => {
    const w = await business();
    expect((await w.putIssuer({ ...ISSUER, phone: '04-1111111' })).status).toBe(200);
    expect(await reason(await w.hold({ phone: '04-2222222' }))).toEqual([409, 'VERSION_MISMATCH']);
    expect((await w.brand()).contacts.phone).toBe('04-1111111');
    expect((await w.h.store.issuing.getIssuer(w.profileId))!.phone).toBe('04-1111111');
  });

  it('is not for someone else, a Personal profile or a signed-out caller', async () => {
    const w = await business();
    const stranger = await person(w.h);
    expect((await w.hold(HELD, stranger.on(w.profileId))).status).toBeGreaterThanOrEqual(403);
    expect((await w.hold(HELD, stranger.on(stranger.personalId))).status).toBe(404);
    expect((await w.hold(HELD, {})).status).toBe(401);
    expect((await w.brand()).contacts.phone).toBeNull();
  });

  it('a Malafat firm: a Bookkeeper is 403, a Partner saves, a kept brand pack is 409', async () => {
    const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true } });
    const f = await malafatFirm(h);
    const partner = await lawyer(h, f, 'PARTNER');
    const bookkeeper = await lawyer(h, f, 'BOOKKEEPER');
    const as = (p: { cookie: Record<string, string> }) => ({ ...p.cookie, 'x-mutaba3a-profile': f.organizationId });
    const hold = (who: typeof partner, phone: string) => h.app.request('/v1/business-brand/contacts', json({ phone }, as(who), 'PUT'));
    expect((await hold(bookkeeper, '1')).status).toBe(403);
    expect((await hold(partner, '2')).status).toBe(200);
    seedBrandPack(h, f);
    expect(await reason(await hold(partner, '3'))).toEqual([409, 'BRAND_IMPORT_PENDING']);
  });
});

describe('the setup page’s contact change before the business has a number', () => {
  it('saves them once per version, and MTB3A shows them', async () => {
    const w = await business();
    const before = await w.page();
    const res = await w.patchContact(HELD, before.versions.contact);
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).changed).toEqual(['email', 'phone', 'website']);
    expect(await w.page()).toMatchObject(HELD);
    expect((await w.brand()).contacts).toEqual(HELD);
    expect(await reason(await w.patchContact({ phone: '04-9999999' }, before.versions.contact))).toEqual([409, 'VERSION_MISMATCH']);
    expect((await w.brand()).contacts.phone).toBe(HELD.phone);
  });

  it('refuses what is not an email', async () => {
    const w = await business();
    expect(await reason(await w.patchContact({ email: 'nope' }, (await w.page()).versions.contact))).toEqual([422, 'CONTACT_INVALID']);
  });
});

describe('the first save of the invoicing details', () => {
  it('takes the held contacts where the body sends none or a blank, and they are no longer held', async () => {
    const w = await business();
    await w.hold(HELD);
    const res = await w.putIssuer({ ...ISSUER, phone: null, email: null });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject(HELD);
    expect(await w.h.store.issuing.getIssuer(w.profileId)).toMatchObject(HELD);
    expect(await w.h.store.issuing.getHeldContacts(w.profileId)).toEqual({ phone: null, email: null, website: null });
    expect((await w.brand()).contacts).toEqual(HELD);
  });

  it('the body’s own contacts win over the held ones', async () => {
    const w = await business();
    await w.hold(HELD);
    expect((await w.putIssuer({ ...ISSUER, phone: '04-7777777', email: 'new@haddad.studio' })).status).toBe(200);
    expect(await w.h.store.issuing.getIssuer(w.profileId)).toMatchObject({ phone: '04-7777777', email: 'new@haddad.studio', website: HELD.website });
  });

  it('also when Business details were completed later and the body carries no identity', async () => {
    const w = await business();
    await w.hold(HELD);
    expect(await reason(await w.putIssuer({ phone: HELD.phone }))).toEqual([409, 'ISSUING_SETUP_INCOMPLETE']);
    await putIdentity(w.h, w.owner, w.profileId, { legalName: 'Samer Haddad', businessType: 'LICENSED', idNumber: ID });
    expect((await w.putIssuer({})).status).toBe(200);
    expect(await w.h.store.issuing.getIssuer(w.profileId)).toMatchObject({ vatId: ID, ...HELD });
  });

  it('with the details in place a cleared contact stays cleared', async () => {
    const w = await business();
    await w.hold(HELD);
    const saved = await read(await w.putIssuer(ISSUER));
    expect((await w.putIssuer({ ...ISSUER, phone: HELD.phone, email: HELD.email, website: null }, saved.version)).status).toBe(200);
    expect((await w.brand()).contacts).toEqual({ phone: HELD.phone, email: HELD.email, website: null });
  });

  it('the setup read no longer asks for a phone or email that is held', async () => {
    const w = await business();
    const setup = async () => read(await w.h.app.request('/v1/issuing/setup', { headers: w.on }));
    expect((await setup()).fields).toEqual(['address', 'city', 'phone|email']);
    await w.hold({ email: HELD.email });
    expect((await setup()).fields).toEqual(['address', 'city']);
    expect((await setup()).missing).toContain('DETAILS');
  });
});
