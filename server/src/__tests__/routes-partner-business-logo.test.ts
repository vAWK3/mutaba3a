import { describe, expect, it } from 'vitest';
import { ISSUER_LOGO_MAX_BYTES } from '../business-brand/logo.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm, type DelegatedHarness } from './helpers/delegated.js';
import { registerStepUpKey, stepUpFor } from './helpers/malafat-issuing.js';
import { ADMIN, json, read } from './helpers/oauth-agent.js';

/**
 * MUT-2304 (ADR-704): Malafat writes the business logo through MTB3A: PUT/DELETE …/business-identity/images/logo, as the
 * owner (the delegated token), the same size cap and sniffing as PUT /v1/issuer/logo, no second step for images.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', 'session-pepper-with-at-least-32-chars!!');
const MTHOOL = { 'x-service-token': 'mthool-service-token-with-at-least-32-chars' };
const MALAFAT = { 'x-service-token': 'malafat-service-token-with-at-least-32-chars' };
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);

async function h(options: { on?: boolean } = {}) {
  return delegatedHarness({
    app: {
      clientIdentity: { vault: VAULT },
      ...(options.on === false ? {} : { oneBusinessIdentity: true }),
      malafatFirmIssuing: true,
      invoicingForAll: true,
      partnerServiceTokens: { MTHOOL: MTHOOL['x-service-token'], MALAFAT: MALAFAT['x-service-token'] },
    },
  });
}
async function firmWithPartner(t: DelegatedHarness) {
  const firm = await malafatFirm(t);
  const partner = await lawyer(t, firm);
  const conn = await connectDelegated(t, partner, firm);
  await t.store.integrations.connect({ organizationId: firm.organizationId, provider: 'MTHOOL', externalTenantId: `mt-${firm.tenant}`, displayName: 'Sader', connectedByApiKeyId: null, at: t.now() });
  return { firm, partner, conn };
}

const base = (profileId: string, provider = 'MALAFAT') => `/partner/v1/${provider}/profiles/${profileId}/business-identity`;
const logoPath = (profileId: string) => `${base(profileId)}/images/logo`;
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const put = (t: DelegatedHarness, profileId: string, headers: Record<string, string>, body: Uint8Array | string = PNG, type = 'image/png') => t.app.request(logoPath(profileId), { method: 'PUT', headers: { ...headers, 'content-type': type }, body: body });
const del = (t: DelegatedHarness, profileId: string, headers: Record<string, string>) => t.app.request(logoPath(profileId), { method: 'DELETE', headers });
const identity = async (t: DelegatedHarness, profileId: string) => read(await t.app.request(base(profileId, 'MTHOOL'), { headers: MTHOOL }));
const feed = async (t: DelegatedHarness, provider: 'MALAFAT' | 'MTHOOL') => read(await t.app.request(`/partner/v1/${provider}/events?after=0`, { headers: provider === 'MTHOOL' ? MTHOOL : MALAFAT }));
const errorOf = async (res: Response) => (await read(res)).error as { code: string; details: Record<string, unknown> };

describe('PUT …/business-identity/images/logo', () => {
  it('the owner’s delegated token saves a PNG: 200 with the logo ref as the read shows it, the image served, one event per app, audited without the bytes', async () => {
    const t = await h();
    const { firm, partner, conn } = await firmWithPartner(t);
    const before = (await identity(t, firm.organizationId)).version as number;
    const res = await put(t, firm.organizationId, bearer(conn.access_token));
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    const now = await identity(t, firm.organizationId);
    // The read here is Mthool's (links on its own provider path); Malafat's own read links to /MALAFAT/.
    expect(body.logo).toEqual({ ...now.brand.images.logo, url: now.brand.images.logo.url.replace('/MTHOOL/', '/MALAFAT/') });
    expect(body.logo).toMatchObject({ sha256: expect.stringMatching(/^[0-9a-f]{64}$/), contentType: 'image/png', url: expect.stringContaining(`/partner/v1/MALAFAT/profiles/${firm.organizationId}/business-identity/images/logo`) });
    expect(body.version).toBe(before + 1);
    expect(now.version).toBe(before + 1);
    const image = await t.app.request(logoPath(firm.organizationId), { headers: MALAFAT });
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG);
    for (const provider of ['MALAFAT', 'MTHOOL'] as const) expect((await feed(t, provider)).items.filter((e: { type: string }) => e.type === 'business_identity.changed')).toHaveLength(1);
    const audit = (await t.store.audit.listByOrganization(firm.organizationId, 50)).find((e) => e.action === 'issuer_logo.saved');
    expect(audit).toMatchObject({ actorId: partner.userId, entityType: 'issuer_details', metadata: { bytes: PNG.length, via: 'MALAFAT' } });
    expect(JSON.stringify(audit?.metadata)).not.toContain('iVBOR');
  });

  it('takes a JPEG; a second upload replaces the first', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect((await put(t, firm.organizationId, bearer(conn.access_token))).status).toBe(200);
    const res = await put(t, firm.organizationId, bearer(conn.access_token), JPEG, 'image/jpeg');
    expect(res.status).toBe(200);
    expect((await read(res)).logo.contentType).toBe('image/jpeg');
    expect((await identity(t, firm.organizationId)).brand.images.logo.contentType).toBe('image/jpeg');
  });

  it('flag off: 404 whatever the credential', async () => {
    const t = await h({ on: false });
    const { firm, conn } = await firmWithPartner(t);
    expect((await put(t, firm.organizationId, bearer(conn.access_token))).status).toBe(404);
    expect((await del(t, firm.organizationId, bearer(conn.access_token))).status).toBe(404);
  });

  describe('who may', () => {
    it('no credential: 401', async () => {
      const t = await h();
      const { firm } = await firmWithPartner(t);
      expect((await put(t, firm.organizationId, {})).status).toBe(401);
      expect((await del(t, firm.organizationId, {})).status).toBe(401);
    });

    it('the app’s service token or an org key alone: 403 OWNER_TOKEN_REQUIRED, nothing saved (a key without business:write too)', async () => {
      const t = await h();
      const { firm } = await firmWithPartner(t);
      const narrow = (await read(await t.app.request(`/admin/v1/organizations/${firm.organizationId}/api-keys`, json({ name: 'narrow', scopes: ['integration:read'] }, ADMIN)))).secret as string;
      for (const headers of [MALAFAT, bearer(firm.orgKey), bearer(narrow)]) {
        for (const res of [await put(t, firm.organizationId, headers), await del(t, firm.organizationId, headers)]) {
          expect(res.status).toBe(403);
          expect(await errorOf(res)).toMatchObject({ code: 'PRINCIPAL_NOT_ACCEPTED', details: { reason: 'OWNER_TOKEN_REQUIRED' } });
        }
      }
      expect((await identity(t, firm.organizationId)).brand.images.logo).toBeNull();
    });

    it('a token of another firm’s connection: 404', async () => {
      const t = await h();
      const { conn } = await firmWithPartner(t);
      const other = await firmWithPartner(t);
      expect((await put(t, other.firm.organizationId, bearer(conn.access_token))).status).toBe(404);
      expect((await del(t, other.firm.organizationId, bearer(conn.access_token))).status).toBe(404);
      expect((await identity(t, other.firm.organizationId)).brand.images.logo).toBeNull();
    });

    it('a profile not connected to the app: 404', async () => {
      const t = await h();
      const { firm, conn } = await firmWithPartner(t);
      expect((await t.app.request(`/partner/v1/MTHOOL/profiles/${firm.organizationId}/business-identity/images/logo`, { method: 'PUT', headers: { ...bearer(conn.access_token), 'content-type': 'image/png' }, body: PNG })).status).toBe(404);
    });

    it('a member who does not own the firm: 403 NOT_OWNER, nothing saved', async () => {
      const t = await h();
      const { firm } = await firmWithPartner(t);
      const associate = await lawyer(t, firm, 'ASSOCIATE');
      const conn = await connectDelegated(t, associate, firm);
      for (const res of [await put(t, firm.organizationId, bearer(conn.access_token)), await del(t, firm.organizationId, bearer(conn.access_token))]) {
        expect(res.status).toBe(403);
        expect((await errorOf(res)).details).toMatchObject({ reason: 'NOT_OWNER' });
      }
      expect((await identity(t, firm.organizationId)).brand.images.logo).toBeNull();
    });
  });

  describe('the file', () => {
    it('beyond the issuer logo’s cap: 413, nothing saved', async () => {
      const t = await h();
      const { firm, conn } = await firmWithPartner(t);
      const big = new Uint8Array(ISSUER_LOGO_MAX_BYTES + 1).fill(0x89);
      const res = await put(t, firm.organizationId, bearer(conn.access_token), big);
      expect(res.status).toBe(413);
      expect((await errorOf(res)).code).toBe('PAYLOAD_TOO_LARGE');
      expect((await identity(t, firm.organizationId)).brand.images.logo).toBeNull();
    });

    it('the type is read from the file, not the header: text, a truncated PNG, or a JPEG sent as a PNG-labelled body that is not an image: 422 LOGO_NOT_AN_IMAGE', async () => {
      const t = await h();
      const { firm, conn } = await firmWithPartner(t);
      for (const body of [new TextEncoder().encode('<svg onload=alert(1)>'), PNG.slice(0, 30), new Uint8Array(0)]) {
        const res = await put(t, firm.organizationId, bearer(conn.access_token), body);
        expect(res.status).toBe(422);
        expect(await errorOf(res)).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'body', reason: 'LOGO_NOT_AN_IMAGE' } });
      }
      expect((await identity(t, firm.organizationId)).brand.images.logo).toBeNull();
    });

    it('a JPEG labelled image/png is kept as what it is', async () => {
      const t = await h();
      const { firm, conn } = await firmWithPartner(t);
      const res = await put(t, firm.organizationId, bearer(conn.access_token), JPEG, 'image/png');
      expect(res.status).toBe(200);
      expect((await read(res)).logo.contentType).toBe('image/jpeg');
    });
  });

  describe('If-Match (optional): the business identity version', () => {
    it('a stale one: 409 VERSION_MISMATCH with currentVersion, nothing saved; the current one saves; a malformed one 422', async () => {
      const t = await h();
      const { firm, conn } = await firmWithPartner(t);
      const version = (await identity(t, firm.organizationId)).version as number;
      const stale = await put(t, firm.organizationId, { ...bearer(conn.access_token), 'if-match': String(version + 5) });
      expect(stale.status).toBe(409);
      expect((await errorOf(stale)).details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: version });
      expect((await identity(t, firm.organizationId)).brand.images.logo).toBeNull();
      expect((await put(t, firm.organizationId, { ...bearer(conn.access_token), 'if-match': 'abc' })).status).toBe(422);
      expect((await put(t, firm.organizationId, { ...bearer(conn.access_token), 'if-match': `"${version}"` })).status).toBe(200);
      const staleDelete = await del(t, firm.organizationId, { ...bearer(conn.access_token), 'if-match': String(version) });
      expect(staleDelete.status).toBe(409);
    });
  });

  it('no second step: a firm with invoicing set up needs no X-Malafat-Step-Up for an image (ADR-704)', async () => {
    const t = await h();
    const { firm, partner, conn } = await firmWithPartner(t);
    const key = await registerStepUpKey(t, firm);
    const identityPatch = json({ businessType: 'COMPANY', legalName: 'Sader Law Ltd', companyNumber: '515251312', address: { line1: 'Main St 1', city: 'Nazareth', country: 'IL' } }, { ...bearer(conn.access_token), 'if-match': String((await identity(t, firm.organizationId)).version) }, 'PATCH');
    expect((await t.app.request(base(firm.organizationId), identityPatch)).status).toBe(200);
    const issuer = await t.app.request('/v1/issuer', json({ legalName: 'Sader Law Ltd', vatId: '515251312', dealerType: 'COMPANY' }, { ...conn.headers(), 'x-malafat-step-up': await stepUpFor(t, firm, partner, key) }, 'PUT'));
    expect(issuer.status, await issuer.clone().text()).toBe(200);
    expect((await put(t, firm.organizationId, bearer(conn.access_token))).status).toBe(200);
  });
});

describe('DELETE …/business-identity/images/logo', () => {
  it('removes the logo: 200 with logo null, the read agrees, the image is 404, one event; documents already issued keep theirs (not touched here)', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect((await put(t, firm.organizationId, bearer(conn.access_token))).status).toBe(200);
    const events = async () => (await feed(t, 'MALAFAT')).items.filter((e: { type: string }) => e.type === 'business_identity.changed').length;
    const seen = await events();
    const res = await del(t, firm.organizationId, bearer(conn.access_token));
    expect(res.status).toBe(200);
    expect((await read(res)).logo).toBeNull();
    expect((await identity(t, firm.organizationId)).brand.images.logo).toBeNull();
    expect((await t.app.request(logoPath(firm.organizationId), { headers: MALAFAT })).status).toBe(404);
    expect(await events()).toBe(seen + 1);
    const audit = (await t.store.audit.listByOrganization(firm.organizationId, 50)).find((e) => e.action === 'issuer_logo.removed');
    expect(audit).toMatchObject({ metadata: { via: 'MALAFAT' } });
  });

  it('is idempotent: deleting when there is no logo is 200 with logo null and records no event', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    const events = async () => (await feed(t, 'MALAFAT')).items.length;
    const seen = await events();
    const res = await del(t, firm.organizationId, bearer(conn.access_token));
    expect(res.status).toBe(200);
    expect((await read(res)).logo).toBeNull();
    expect(await events()).toBe(seen);
    expect((await del(t, firm.organizationId, bearer(conn.access_token))).status).toBe(200);
  });
});
