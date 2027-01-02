import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { applyBrandPatch } from '../business-brand/update.js';
import { brandTiers } from '../business-brand/read.js';
import { defaultBusinessBrand, DEFAULT_PAGE_LAYOUT } from '../business-brand/defaults.js';
import { ADMIN, accountantHarness, businessOf, json, person, read, type AccountantHarness } from './helpers/accountants.js';
import { delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { FIRM_ISSUER, seedBrandPack, setUpFromMalafat } from './helpers/malafat-issuing.js';
import { PEPPER } from './helpers/payroll.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-1883 (ADR-542): the business profile as one record (GET /v1/business-brand) and its brand's own fields
 * (PUT /v1/business-brand): tiers, the next suggestion, If-Match, the owners-only rule, the pending import, the audit
 * row and the partner event.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

async function business(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  return { owner, profileId, on: owner.on(profileId) };
}

const getBrand = async (h: AccountantHarness, on: Record<string, string>) => read(await h.app.request('/v1/business-brand', { headers: on }));
const putBrand = (h: AccountantHarness, on: Record<string, string>, body: Record<string, unknown>, version: number | string) => h.app.request('/v1/business-brand', json(body, { ...on, 'if-match': String(version) }, 'PUT'));

describe('GET /v1/business-brand', () => {
  it('a new business profile reads the defaults: Arabic, Malafat’s page layout, every essential item missing, next = logo', async () => {
    const h = accountantHarness({});
    const w = await business(h);
    const brand = await getBrand(h, w.on);
    expect(brand).toMatchObject({
      profileId: w.profileId,
      version: 0,
      contacts: { phone: null, email: null, website: null },
      images: { logo: false, signature: false, stamp: false },
      letterhead: null,
      brandColor: null,
      documentLanguages: ['ar'],
      locales: [],
      socialLinks: { linkedin: null, instagram: null, facebook: null, x: null },
      replyToEmail: null,
      disclaimer: null,
      pageLayout: { pageSize: 'A4', marginTop: 2.5, marginBottom: 2.5, marginLeft: 2, marginRight: 2, bodyFont: 'Noto Sans', headingFont: 'Noto Sans', baseFontSize: 11, lineHeight: 1.6, headingScale: 'STANDARD' },
      issuerVersion: null,
      importPending: false,
      tiers: { essential: ['legalName', 'businessType', 'number', 'address', 'contact'], recommended: ['logo', 'brandColor', 'languages', 'signature', 'stamp', 'letterhead'], next: 'logo' },
    });
  });

  it('reads the issuer details’ contacts, letterhead and images, and their default language', async () => {
    const h = accountantHarness({});
    const w = await business(h);
    const saved = await h.app.request('/v1/issuer', json({ legalName: 'Samer Haddad', vatId: '123456782', dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth', email: 'samer@haddad.studio' }, w.on, 'PUT'));
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect((await h.app.request('/v1/issuer/logo', { method: 'PUT', headers: { ...w.on, 'content-type': 'image/png' }, body: PNG })).status).toBe(204);
    const brand = await getBrand(h, w.on);
    expect(brand).toMatchObject({ contacts: { email: 'samer@haddad.studio' }, images: { logo: true }, letterhead: { documentStyle: 'PROFESSIONAL', ink: 'BLACK', signLine: expect.any(Boolean) }, documentLanguages: ['he'], issuerVersion: (await read(saved)).version });
    expect(brand.identity).toMatchObject({ legalName: 'Samer Haddad', address: { line1: 'Main St 1', city: 'Nazareth' } });
    expect(brand.tiers.essential).not.toContain('contact');
    expect(brand.tiers.next).toBe('brandColor');
  });

  it('is 404 on a Personal profile', async () => {
    const h = accountantHarness({});
    const p = await person(h);
    expect((await h.app.request('/v1/business-brand', { headers: p.on(p.personalId) })).status).toBe(404);
  });
});

describe('PUT /v1/business-brand', () => {
  it('saves a partial update with If-Match, audits it and tells partner apps; the next save needs the new version', async () => {
    const h = accountantHarness({ clientIdentity: { vault: VAULT }, oneBusinessIdentity: true });
    const w = await business(h);
    const identityBefore = await h.store.partnerEvents.businessIdentityVersion(w.profileId);
    const res = await putBrand(h, w.on, { brandColor: '#1A2B3C', documentLanguages: ['he', 'ar'], locales: { he: { firmName: 'סטודיו חדאד', address: 'הרחוב הראשי 1' }, ar: { firmName: 'ستوديو حداد', tagline: 'تصميم' } }, socialLinks: { linkedin: 'https://linkedin.com/company/haddad' }, replyToEmail: 'hello@haddad.studio', disclaimer: 'Not legal advice.' }, 0);
    expect(res.status, await res.clone().text()).toBe(200);
    const saved = await read(res);
    expect(saved).toMatchObject({
      version: 1,
      brandColor: '#1a2b3c',
      documentLanguages: ['he', 'ar'],
      locales: [
        { locale: 'ar', firmName: 'ستوديو حداد', address: null, tagline: 'تصميم' },
        { locale: 'he', firmName: 'סטודיו חדאד', address: 'הרחוב הראשי 1', tagline: null },
      ],
      socialLinks: { linkedin: 'https://linkedin.com/company/haddad', instagram: null },
      replyToEmail: 'hello@haddad.studio',
      disclaimer: 'Not legal advice.',
    });
    // Arabic still lacks its address.
    expect(saved.tiers.recommended).toContain('languages');
    expect(await h.store.partnerEvents.businessIdentityVersion(w.profileId)).toBe(identityBefore + 1);
    const audit = (await h.store.audit.listByOrganization(w.profileId, 50)).filter((r) => r.action === 'business_brand.saved');
    expect(audit).toEqual([expect.objectContaining({ actorType: 'USER', actorId: w.owner.userId, metadata: { fields: ['brandColor', 'documentLanguages', 'socialLinks', 'replyToEmail', 'disclaimer', 'locales'] } })]);
    const stale = await putBrand(h, w.on, { brandColor: null }, 0);
    expect(stale.status).toBe(409);
    expect(await read(stale)).toMatchObject({ error: { details: { reason: 'VERSION_MISMATCH' } } });
    const cleared = await read(await putBrand(h, w.on, { brandColor: null, locales: { ar: { address: 'الشارع الرئيسي 1' }, he: null } }, 1));
    expect(cleared).toMatchObject({ version: 2, brandColor: null, locales: [{ locale: 'ar', firmName: 'ستوديو حداد', address: 'الشارع الرئيسي 1', tagline: 'تصميم' }], documentLanguages: ['he', 'ar'] });
  });

  it('refuses a missing If-Match, the page layout, a bad colour, a non-https link, a repeated language and an empty body (422)', async () => {
    const h = accountantHarness({});
    const w = await business(h);
    expect((await h.app.request('/v1/business-brand', json({ brandColor: '#000000' }, w.on, 'PUT'))).status).toBe(422);
    for (const body of [{ pageLayout: { pageSize: 'LETTER' } }, { brandColor: 'red' }, { socialLinks: { x: 'http://x.com/haddad' } }, { documentLanguages: ['ar', 'ar'] }, { documentLanguages: [] }, {}, { disclaimer: 'x'.repeat(5001) }]) {
      const res = await putBrand(h, w.on, body, 0);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect((await getBrand(h, w.on)).version).toBe(0);
  });

  it('a Malafat firm: a Bookkeeper reads and is 403 on a write; a Partner writes; a kept pack is 409 BRAND_IMPORT_PENDING', async () => {
    const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true } });
    const f = await malafatFirm(h);
    const partner = await lawyer(h, f, 'PARTNER');
    await setUpFromMalafat(h, f, partner, FIRM_ISSUER);
    const bookkeeper = await lawyer(h, f, 'BOOKKEEPER');
    const on = (p: { cookie: Record<string, string> }) => ({ ...p.cookie, 'x-mutaba3a-profile': f.organizationId });
    expect((await h.app.request('/v1/business-brand', { headers: on(bookkeeper) })).status).toBe(200);
    const refused = await h.app.request('/v1/business-brand', json({ brandColor: '#123456' }, { ...on(bookkeeper), 'if-match': '0' }, 'PUT'));
    expect(refused.status).toBe(403);
    expect((await h.app.request('/v1/business-brand', json({ brandColor: '#123456' }, { ...on(partner), 'if-match': '0' }, 'PUT'))).status).toBe(200);
    seedBrandPack(h, f);
    const pending = await h.app.request('/v1/business-brand', json({ brandColor: '#654321' }, { ...on(partner), 'if-match': '1' }, 'PUT'));
    expect(pending.status).toBe(409);
    expect(await read(pending)).toMatchObject({ error: { details: { reason: 'BRAND_IMPORT_PENDING' } } });
    expect(await read(await h.app.request('/v1/business-brand', { headers: on(partner) }))).toMatchObject({ importPending: true, contacts: { email: 'office@sader.law' }, letterhead: { documentStyle: 'MODERN' } });
  });
});

describe('brandTiers', () => {
  const complete = {
    identity: { legalName: 'Haddad', businessType: 'COMPANY', hasNumber: true, hasAddress: true },
    contacts: { phone: null, email: 'samer@haddad.studio', website: null },
    images: { logo: true, signature: true, stamp: true },
    signerName: 'Samer',
    letterheadChosen: true,
    brand: { brandColor: '#000000', documentLanguages: ['he' as const], locales: [{ locale: 'he' as const, firmName: 'חדאד', address: 'הרחוב', tagline: null }] },
  };

  it('is empty when everything is in; walks the recommended order for next', () => {
    expect(brandTiers(complete)).toEqual({ essential: [], recommended: [], next: null });
    expect(brandTiers({ ...complete, signerName: ' ', letterheadChosen: false })).toEqual({ essential: [], recommended: ['signature', 'letterhead'], next: 'signature' });
    expect(brandTiers({ ...complete, brand: { ...complete.brand, documentLanguages: ['he', 'ar'] } }).recommended).toEqual(['languages']);
    expect(brandTiers({ ...complete, contacts: { phone: '', email: null, website: null } }).essential).toEqual(['contact']);
    // MUT-1617's rule for every profile: a website alone is no contact.
    expect(brandTiers({ ...complete, contacts: { phone: null, email: null, website: 'https://haddad.studio' } }).essential).toEqual(['contact']);
  });
});

describe('applyBrandPatch', () => {
  it('keeps what is left out, clears null and empty, never touches the page layout, and names what changed', () => {
    const current = { ...defaultBusinessBrand('p', 'en'), disclaimer: 'Old', version: 3 };
    const { brand, changed } = applyBrandPatch(current, { disclaimer: '  ', replyToEmail: 'a@b.co' });
    expect(brand).toMatchObject({ disclaimer: null, replyToEmail: 'a@b.co', documentLanguages: ['en'], pageLayout: DEFAULT_PAGE_LAYOUT });
    expect(changed).toEqual(['replyToEmail', 'disclaimer']);
    expect(applyBrandPatch(current, { documentLanguages: ['en'] }).changed).toEqual([]);
  });
});

describe('GET /v1/business-brand/names and /logo (MUT-2891)', () => {
  async function withSubmitter() {
    const h = accountantHarness({});
    const w = await business(h);
    expect((await h.app.request('/v1/issuer/logo', { method: 'PUT', headers: { ...w.on, 'content-type': 'image/png' }, body: PNG })).status).toBe(204);
    expect((await putBrand(h, w.on, { locales: { ar: { firmName: 'ستوديو حداد' } }, replyToEmail: 'hello@haddad.studio' }, 0)).status).toBe(200);
    const member = await person(h, { displayName: 'Noor' });
    await h.store.memberships.grant(member.userId, w.profileId, h.now());
    await reroleMember(h.store, member.userId, w.profileId, 'SUBMITTER');
    return { h, w, member, on: member.on(w.profileId) };
  }

  it('a Submitter reads the names and the logo, and nothing else of the record', async () => {
    const { h, on } = await withSubmitter();
    const res = await h.app.request('/v1/business-brand/names', { headers: on });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toEqual({ name: 'Haddad Studio', names: { ar: 'ستوديو حداد', en: null, he: null }, logo: true });
    const logo = await h.app.request('/v1/business-brand/logo', { headers: on });
    expect([logo.status, logo.headers.get('content-type')]).toEqual([200, 'image/png']);
    for (const path of ['/v1/business-brand', '/v1/issuer', '/v1/issuer/logo']) {
      expect((await h.app.request(path, { headers: on })).status, path).toBeGreaterThanOrEqual(403);
    }
    expect((await putBrand(h, on, { brandColor: '#000000' }, 1)).status).toBe(403);
  });

  it('nobody outside the business reads them', async () => {
    const { h, w } = await withSubmitter();
    const stranger = await business(h);
    for (const path of ['/v1/business-brand/names', '/v1/business-brand/logo']) {
      const res = await h.app.request(path, { headers: stranger.owner.on(w.profileId) });
      expect([403, 404], path).toContain(res.status);
      expect(await res.text()).not.toContain('حداد');
      expect((await h.app.request(path)).status, path).toBe(401);
    }
    expect((await read(await h.app.request('/v1/business-brand/names', { headers: stranger.on }))).names.ar).toBeNull();
  });
});
