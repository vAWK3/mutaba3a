import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_LAYOUT } from '../business-brand/defaults.js';
import { nativePageLayout } from '../doc-layout/native.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { ADMIN, accountantHarness, businessOf, json, person, read, type AccountantHarness } from './helpers/accountants.js';
import { delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { FIRM_ISSUER, setUpFromMalafat } from './helpers/malafat-issuing.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * MUT-2298 (epic MUT-2105, ADR-700 d1, d4, d7): the business profile's page layout through PUT /v1/business-brand:
 * save (customised), reset (Malafat's defaults, not customised), bounds, owners only, If-Match, the PAGE_LAYOUT flag,
 * the audit row, the partner event and the partner read.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const MTHOOL = { 'x-service-token': 'mthool-service-token-with-at-least-32-chars' };
const ON = { pageLayout: true, documentLookV2: true };

const LAYOUT = { pageSize: 'LETTER', marginTop: 4, marginBottom: 2, marginLeft: 1.5, marginRight: 1.5, bodyFont: 'Serif', headingFont: 'Plex', baseFontSize: 10.5, lineHeight: 1.4, headingScale: 'FORMAL' };

async function business(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  return { owner, profileId, on: owner.on(profileId) };
}

const getBrand = async (h: AccountantHarness, on: Record<string, string>) => read(await h.app.request('/v1/business-brand', { headers: on }));
const putBrand = (h: AccountantHarness, on: Record<string, string>, body: Record<string, unknown>, version: number) => h.app.request('/v1/business-brand', json(body, { ...on, 'if-match': String(version) }, 'PUT'));
const features = async (h: AccountantHarness, on: Record<string, string>) => (await read(await h.app.request('/v1/me', { headers: on }))).user.features as string[];

describe('PUT /v1/business-brand pageLayout (MUT-2298)', () => {
  it('GET reads pageLayoutBounds with a minimum per side (MUT-2107), and the PUT refuses below it', async () => {
    const h = accountantHarness(ON);
    const w = await business(h);
    expect(await getBrand(h, w.on)).toMatchObject({
      pageLayoutBounds: {
        marginTop: { min: 0.9, max: 5, step: 0.1 },
        marginBottom: { min: 1.8, max: 5, step: 0.1 },
        marginLeft: { min: 0.5, max: 5, step: 0.1 },
        marginRight: { min: 0.5, max: 5, step: 0.1 },
        baseFontSize: { min: 8, max: 16, step: 0.5 },
        lineHeight: { min: 1, max: 2, step: 0.1 },
      },
    });
    expect((await putBrand(h, w.on, { pageLayout: { ...LAYOUT, marginTop: 0.8 } }, 0)).status).toBe(422);
    expect((await putBrand(h, w.on, { pageLayout: { ...LAYOUT, marginBottom: 1.7 } }, 0)).status).toBe(422);
    expect((await putBrand(h, w.on, { pageLayout: { ...LAYOUT, marginTop: 0.9, marginBottom: 1.8, marginLeft: 0.5, marginRight: 0.5 } }, 0)).status).toBe(200);
  });

  it('a new profile reads the defaults, not customised; effectivePageLayout is the style’s own (Professional before any issuer details)', async () => {
    const h = accountantHarness(ON);
    const w = await business(h);
    expect(await getBrand(h, w.on)).toMatchObject({ version: 0, pageLayout: DEFAULT_PAGE_LAYOUT, pageLayoutCustomised: false, effectivePageLayout: nativePageLayout('PROFESSIONAL') });
  });

  it('effectivePageLayout follows the saved style until the layout is customised, then is the saved layout; reset brings the style’s back', async () => {
    const h = accountantHarness(ON);
    const w = await business(h);
    const issuer = await read(await h.app.request('/v1/issuer', json({ legalName: 'Samer Haddad', vatId: '123456782', dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth', email: 'samer@haddad.studio' }, w.on, 'PUT')));
    const defaults = await h.app.request('/v1/issuer/defaults', json({ documentStyle: 'MINIMAL', ink: 'BLACK', defaultLanguage: 'he', pricesIncludeVat: false }, { ...w.on, 'if-match': String(issuer.version) }, 'PUT'));
    expect(defaults.status, await defaults.clone().text()).toBe(200);
    expect(await getBrand(h, w.on)).toMatchObject({ pageLayoutCustomised: false, effectivePageLayout: { ...nativePageLayout('MINIMAL'), marginLeft: 2, bodyFont: 'Sans' } });
    expect((await putBrand(h, w.on, { pageLayout: LAYOUT }, 0)).status).toBe(200);
    expect(await getBrand(h, w.on)).toMatchObject({ effectivePageLayout: LAYOUT });
    expect(await read(await putBrand(h, w.on, { pageLayout: null }, 1))).toMatchObject({ pageLayout: DEFAULT_PAGE_LAYOUT, effectivePageLayout: nativePageLayout('MINIMAL') });
  });

  it('the owner saves a layout (rounded to its steps): customised, audited with pageLayout, partner apps told', async () => {
    const h = accountantHarness({ ...ON, clientIdentity: { vault: VAULT }, oneBusinessIdentity: true });
    const w = await business(h);
    const identityBefore = await h.store.partnerEvents.businessIdentityVersion(w.profileId);
    const res = await putBrand(h, w.on, { pageLayout: { ...LAYOUT, marginTop: 4.04, lineHeight: 1.36 } }, 0);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject({ version: 1, pageLayout: LAYOUT, pageLayoutCustomised: true });
    expect(await h.store.partnerEvents.businessIdentityVersion(w.profileId)).toBe(identityBefore + 1);
    const audit = (await h.store.audit.listByOrganization(w.profileId, 50)).filter((r) => r.action === 'business_brand.saved');
    expect(audit).toEqual([expect.objectContaining({ actorId: w.owner.userId, metadata: { fields: ['pageLayout'] } })]);
  });

  it('null resets to Malafat’s defaults and clears customised; resetting a never-customised layout changes no field', async () => {
    const h = accountantHarness(ON);
    const w = await business(h);
    expect((await putBrand(h, w.on, { pageLayout: LAYOUT }, 0)).status).toBe(200);
    const reset = await putBrand(h, w.on, { pageLayout: null }, 1);
    expect(reset.status, await reset.clone().text()).toBe(200);
    expect(await read(reset)).toMatchObject({ version: 2, pageLayout: DEFAULT_PAGE_LAYOUT, pageLayoutCustomised: false });
    expect((await putBrand(h, w.on, { pageLayout: null }, 2)).status).toBe(200);
    const audit = (await h.store.audit.listByOrganization(w.profileId, 50)).filter((r) => r.action === 'business_brand.saved').map((r) => r.metadata);
    expect(audit).toEqual(expect.arrayContaining([{ fields: ['pageLayout'] }, { fields: ['pageLayout'] }, { fields: [] }]));
  });

  it('saving the defaults themselves still marks the layout customised', async () => {
    const h = accountantHarness(ON);
    const w = await business(h);
    const defaults = { ...DEFAULT_PAGE_LAYOUT, bodyFont: 'Sans', headingFont: 'Sans' };
    expect(await read(await putBrand(h, w.on, { pageLayout: defaults }, 0))).toMatchObject({ pageLayout: defaults, pageLayoutCustomised: true });
  });

  it('refuses a value out of bounds, a Malafat font name and a partial layout (422 naming the field); nothing is written', async () => {
    const h = accountantHarness(ON);
    const w = await business(h);
    for (const [field, value] of [['marginTop', 5.5], ['marginRight', 0.2], ['baseFontSize', 17], ['lineHeight', 2.5], ['bodyFont', 'Noto Sans']] as const) {
      const res = await putBrand(h, w.on, { pageLayout: { ...LAYOUT, [field]: value } }, 0);
      expect(res.status, field).toBe(422);
      expect(JSON.stringify(await read(res)), field).toContain(field);
    }
    expect((await putBrand(h, w.on, { pageLayout: { pageSize: 'A4' } }, 0)).status).toBe(422);
    expect((await getBrand(h, w.on)).version).toBe(0);
  });

  it('a stale If-Match is 409 VERSION_MISMATCH', async () => {
    const h = accountantHarness(ON);
    const w = await business(h);
    expect((await putBrand(h, w.on, { brandColor: '#123456' }, 0)).status).toBe(200);
    const stale = await putBrand(h, w.on, { pageLayout: LAYOUT }, 0);
    expect(stale.status).toBe(409);
    expect(await read(stale)).toMatchObject({ error: { details: { reason: 'VERSION_MISMATCH', currentVersion: 1 } } });
  });

  it('a Malafat firm: the Bookkeeper reads the layout and is 403 on a write; a Partner saves it', async () => {
    const h = await delegatedHarness({ app: { ...ON, malafatFirmIssuing: true, invoicingForAll: true } });
    const f = await malafatFirm(h);
    const partner = await lawyer(h, f, 'PARTNER');
    await setUpFromMalafat(h, f, partner, FIRM_ISSUER);
    const bookkeeper = await lawyer(h, f, 'BOOKKEEPER');
    const on = (p: { cookie: Record<string, string> }) => ({ ...p.cookie, 'x-mutaba3a-profile': f.organizationId });
    expect(await read(await h.app.request('/v1/business-brand', { headers: on(bookkeeper) }))).toMatchObject({ pageLayoutCustomised: false });
    expect((await h.app.request('/v1/business-brand', json({ pageLayout: LAYOUT }, { ...on(bookkeeper), 'if-match': '0' }, 'PUT'))).status).toBe(403);
    expect((await h.app.request('/v1/business-brand', json({ pageLayout: LAYOUT }, { ...on(partner), 'if-match': '0' }, 'PUT'))).status).toBe(200);
  });

  it('the partner read’s brand block carries pageLayoutCustomised', async () => {
    const h = accountantHarness({ ...ON, clientIdentity: { vault: VAULT }, oneBusinessIdentity: true, partnerServiceTokens: { MTHOOL: MTHOOL['x-service-token'] } });
    const w = await business(h);
    await h.store.integrations.connect({ organizationId: w.profileId, provider: 'MTHOOL', externalTenantId: `mt-layout-${w.profileId}`, displayName: 'Haddad', connectedByApiKeyId: null, at: h.now() });
    const partnerRead = async () => (await read(await h.app.request(`/partner/v1/MTHOOL/profiles/${w.profileId}/business-identity`, { headers: MTHOOL }))).brand;
    expect(await partnerRead()).toMatchObject({ pageLayout: DEFAULT_PAGE_LAYOUT, pageLayoutCustomised: false });
    expect((await putBrand(h, w.on, { pageLayout: LAYOUT }, 0)).status).toBe(200);
    expect(await partnerRead()).toMatchObject({ pageLayout: LAYOUT, pageLayoutCustomised: true });
  });
});

describe('the PAGE_LAYOUT flag (MUT-2298)', () => {
  it('off: a body with pageLayout is 422 PAGE_LAYOUT_OFF, other fields still save, GET reads the record, /v1/me has no page_layout', async () => {
    const h = accountantHarness({ documentLookV2: true });
    const w = await business(h);
    const off = await putBrand(h, w.on, { pageLayout: LAYOUT }, 0);
    expect(off.status).toBe(422);
    expect(await read(off)).toMatchObject({ error: { details: { reason: 'PAGE_LAYOUT_OFF', field: 'pageLayout' } } });
    expect((await putBrand(h, w.on, { pageLayout: null }, 0)).status).toBe(422);
    expect((await putBrand(h, w.on, { brandColor: '#123456' }, 0)).status).toBe(200);
    expect(await getBrand(h, w.on)).toMatchObject({ version: 1, pageLayout: DEFAULT_PAGE_LAYOUT, pageLayoutCustomised: false });
    expect(await features(h, w.on)).not.toContain('page_layout');
  });

  it('needs DOCUMENT_LOOK_V2: on without it stays off', async () => {
    const h = accountantHarness({ pageLayout: true });
    const w = await business(h);
    expect((await putBrand(h, w.on, { pageLayout: LAYOUT }, 0)).status).toBe(422);
    expect(await features(h, w.on)).not.toContain('page_layout');
  });

  it('on: /v1/me names page_layout', async () => {
    const h = accountantHarness(ON);
    const w = await business(h);
    expect(await features(h, w.on)).toContain('page_layout');
  });
});
