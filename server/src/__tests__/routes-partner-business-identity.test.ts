import { describe, expect, it } from 'vitest';
import { MALAFAT_OPTIONAL_SCOPES, SCOPES } from '../auth/scopes.js';
import { partnerMayHold, partnerScopeSet } from '../platform/partner-apps.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { connectDelegated, delegatedHarness, lawyer, MALAFAT_CB, malafatFirm, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { partnerPerson, partnerPersonVerifier } from './helpers/partner-person.js';
import { registerStepUpKey, stepUpFor, type StepUpKey } from './helpers/malafat-issuing.js';
import { accountantHarness, businessOf, person, shared } from './helpers/accountants.js';
import { ADMIN, json, read, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-1970 (ADR-557): one business identity across the suite. A partner app reads a connected profile's Business
 * details (`business:read`, any of its credentials) and writes them only through MTB3A, as the owner (`business:write`,
 * the delegated token, If-Match, the second step for printed fields). Every change is recorded for each connected app.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', 'session-pepper-with-at-least-32-chars!!');
const MTHOOL = { 'x-service-token': 'mthool-service-token-with-at-least-32-chars' };
const MALAFAT = { 'x-service-token': 'malafat-service-token-with-at-least-32-chars' };
const COMPANY_NO = '515251312';

async function h(options: { on?: boolean; core?: boolean } = {}) {
  return delegatedHarness({
    app: {
      clientIdentity: { vault: VAULT },
      ...(options.on === false ? {} : { oneBusinessIdentity: true }),
      malafatFirmIssuing: true,
      invoicingForAll: true,
      ...(options.core ? { invoicingJurisdictions: ['IL', 'CORE'] } : {}),
      identityVerifier: partnerPersonVerifier,
      partnerServiceTokens: { MTHOOL: MTHOOL['x-service-token'], MALAFAT: MALAFAT['x-service-token'] },
    },
  });
}

/** A Malafat firm, its Partner (an owner) connected through Malafat, and the firm also connected to Mthool. */
async function firmWithPartner(t: DelegatedHarness) {
  const firm = await malafatFirm(t);
  const partner = await lawyer(t, firm);
  const conn = await connectDelegated(t, partner, firm);
  await t.store.integrations.connect({ organizationId: firm.organizationId, provider: 'MTHOOL', externalTenantId: `mt-${firm.tenant}`, displayName: 'Sader', connectedByApiKeyId: null, at: t.now() });
  return { firm, partner, conn };
}

const path = (profileId: string, provider = 'MALAFAT') => `/partner/v1/${provider}/profiles/${profileId}/business-identity`;
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
async function readIdentity(t: DelegatedHarness, profileId: string, headers: Record<string, string> = MTHOOL, provider = 'MTHOOL') {
  return t.app.request(path(profileId, provider), { headers });
}
async function patch(t: DelegatedHarness, firm: MalafatFirm, headers: Record<string, string>, body: Record<string, unknown>, version?: number) {
  const current = version ?? (await read(await readIdentity(t, firm.organizationId))).version;
  return t.app.request(path(firm.organizationId), json(body, { ...headers, 'if-match': String(current) }, 'PATCH'));
}
const feed = async (t: DelegatedHarness, provider: 'MALAFAT' | 'MTHOOL', after = 0) => read(await t.app.request(`/partner/v1/${provider}/events?after=${after}`, { headers: provider === 'MTHOOL' ? MTHOOL : MALAFAT }));
const errorOf = async (res: Response) => (await read(res)).error as { code: string; details: Record<string, unknown> };

describe('scopes', () => {
  it('business:read and business:write are in the vocabulary and in both partner sets (optional, so old keys stay complete)', () => {
    expect(SCOPES).toContain('business:read');
    expect(SCOPES).toContain('business:write');
    expect(MALAFAT_OPTIONAL_SCOPES).toEqual(expect.arrayContaining(['business:read', 'business:write']));
    for (const provider of ['MALAFAT', 'MTHOOL'] as const) {
      expect(partnerScopeSet(provider).required).not.toContain('business:write');
      for (const kind of ['service', 'delegated', 'apiKey'] as const) for (const scope of ['business:read', 'business:write'] as const) expect(partnerMayHold(provider, kind, scope)).toBe(true);
    }
    expect(partnerMayHold('MTHOOL', 'service', 'payments:write')).toBe(false);
  });
});

describe('ONE_BUSINESS_IDENTITY off', () => {
  it('every partner business identity route is 404, whatever the credential', async () => {
    const t = await h({ on: false });
    const { firm, conn } = await firmWithPartner(t);
    expect((await readIdentity(t, firm.organizationId)).status).toBe(404);
    expect((await t.app.request(path(firm.organizationId), json({ legalName: 'X' }, { ...bearer(conn.access_token), 'if-match': '0' }, 'PATCH'))).status).toBe(404);
    expect((await t.app.request('/partner/v1/MTHOOL/events', { headers: MTHOOL })).status).toBe(404);
  });
});

describe('GET …/business-identity (business:read)', () => {
  it('the app’s service token reads the identity, its version and the full address', async () => {
    const t = await h();
    const { firm, partner, conn } = await firmWithPartner(t);
    expect((await patch(t, firm, bearer(conn.access_token), { businessType: 'COMPANY', legalName: 'Sader Law Ltd', companyNumber: COMPANY_NO, withholdingFileNumber: '912345678', address: { line1: 'Main St 1', city: 'Nazareth', postalCode: '16000', country: 'IL' } })).status).toBe(200);
    const res = await readIdentity(t, firm.organizationId);
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({
      profileId: firm.organizationId,
      legalName: 'Sader Law Ltd',
      businessType: 'COMPANY',
      number: { kind: 'companyNumber', value: COMPANY_NO, last4: '1312' },
      address: { line1: 'Main St 1', city: 'Nazareth', postalCode: '16000', country: 'IL' },
      withholdingFileNumber: '912345678',
      gaps: [],
      complete: true,
    });
    expect(body.version).toBeGreaterThan(0);
    void partner;
  });

  it('a dealer’s printed ID is given whole (documents print it); the setup read still shows only its last 4', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect((await patch(t, firm, bearer(conn.access_token), { businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', legalName: 'Rana Saleh', idNumber: '123456782' })).status).toBe(200);
    expect((await read(await readIdentity(t, firm.organizationId))).number).toEqual({ kind: 'idNumber', value: '123456782', last4: '6782' });
  });

  it('works with the org API key that holds the scope, and with the person’s delegated token', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect((await readIdentity(t, firm.organizationId, bearer(firm.orgKey), 'MALAFAT')).status).toBe(200);
    expect((await readIdentity(t, firm.organizationId, bearer(conn.access_token), 'MALAFAT')).status).toBe(200);
    const narrow = (await read(await t.app.request(`/admin/v1/organizations/${firm.organizationId}/api-keys`, json({ name: 'narrow', scopes: ['integration:read'] }, ADMIN)))).secret as string;
    const refused = await readIdentity(t, firm.organizationId, bearer(narrow), 'MALAFAT');
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).code).toBe('INSUFFICIENT_SCOPE');
  });

  it('only a profile connected to this app: another profile, another app’s connection or a bad token are refused', async () => {
    const t = await h();
    const { firm } = await firmWithPartner(t);
    const other = await malafatFirm(t);
    expect((await readIdentity(t, other.organizationId)).status).toBe(404);
    expect((await readIdentity(t, firm.organizationId, bearer(other.orgKey), 'MALAFAT')).status).toBe(404);
    // MUT-1750: a key opens its own app's door only, though the profile is connected to both apps.
    expect((await readIdentity(t, firm.organizationId, bearer(firm.orgKey), 'MALAFAT')).status).toBe(200);
    expect((await readIdentity(t, firm.organizationId, bearer(firm.orgKey), 'MTHOOL')).status).toBe(404);
    expect((await readIdentity(t, firm.organizationId, { 'x-service-token': 'wrong-token-with-at-least-32-characters!!' })).status).toBe(401);
    expect((await readIdentity(t, firm.organizationId, {})).status).toBe(401);
  });
});

describe('PATCH …/business-identity (business:write, the owner’s delegated token)', () => {
  it('writes through Business details’ own path: the identity, the marks, the audit with `via`, the version', async () => {
    const t = await h();
    const { firm, partner, conn } = await firmWithPartner(t);
    const before = (await read(await readIdentity(t, firm.organizationId))).version as number;
    const res = await patch(t, firm, bearer(conn.access_token), { businessType: 'COMPANY', legalName: 'Sader Law Ltd', companyNumber: COMPANY_NO });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ legalName: 'Sader Law Ltd', number: { kind: 'companyNumber', value: COMPANY_NO }, warnings: [] });
    expect(body.version).toBe(before + 1);
    const record = await t.store.taxIdentities.get(firm.organizationId);
    expect(record?.fieldChanges.legalName).toMatchObject({ by: 'OWNER' });
    const audit = (await t.store.audit.listByOrganization(firm.organizationId, 50)).find((e) => e.action === 'tax_identity.updated');
    expect(audit).toMatchObject({ actorType: 'USER', actorId: partner.userId, metadata: { as: 'owner', via: 'MALAFAT' } });
  });

  it('the app’s service token or an org key alone cannot write (OWNER_TOKEN_REQUIRED)', async () => {
    const t = await h();
    const { firm } = await firmWithPartner(t);
    for (const headers of [MALAFAT, bearer(firm.orgKey)]) {
      const res = await patch(t, firm, headers, { legalName: 'Nope' });
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toMatchObject({ code: 'PRINCIPAL_NOT_ACCEPTED', details: { reason: 'OWNER_TOKEN_REQUIRED' } });
    }
    expect(await t.store.taxIdentities.get(firm.organizationId)).toBeNull();
  });

  it('a member who does not own the firm is refused NOT_OWNER', async () => {
    const t = await h();
    const { firm } = await firmWithPartner(t);
    const associate = await lawyer(t, firm, 'ASSOCIATE');
    const conn = await connectDelegated(t, associate, firm);
    const res = await patch(t, firm, bearer(conn.access_token), { legalName: 'Nope' });
    expect(res.status).toBe(403);
    expect((await errorOf(res)).details).toMatchObject({ reason: 'NOT_OWNER' });
  });

  /** MUT-2857, MUT-2913: every owner changes the registered details, and an owner in Mthool is one. */
  async function mthoolToken(t: DelegatedHarness, p: Person, firm: MalafatFirm) {
    const res = await t.app.request('/admin/v1/oauth/confidential-clients', json({ name: 'Mthool', provider: 'MTHOOL', redirectUris: [MALAFAT_CB], jwksUri: 'https://mthool.example/jwks.json' }, ADMIN));
    const clientId = (await read(res)).clientId as string;
    const connection = await t.store.integrations.findByProviderAndTenant('MTHOOL', `mt-${firm.tenant}`);
    await t.store.integrations.setDelegation({ id: connection!.id, enabled: true, by: null, at: t.now(), audit: [] });
    return connectDelegated({ ...t, clientId }, p, { ...firm, tenant: `mt-${firm.tenant}` }, { scope: 'read business:read business:write' });
  }
  const viaMthool = (t: DelegatedHarness, firm: MalafatFirm, token: string, version: number, body: Record<string, unknown>) =>
    t.app.request(path(firm.organizationId, 'MTHOOL'), json(body, { ...bearer(token), 'if-match': String(version) }, 'PATCH'));

  it('a co-owner’s call from Mthool changes the registered details', async () => {
    const t = await h();
    const { firm } = await firmWithPartner(t);
    const coOwner = await lawyer(t, firm);
    const conn = await mthoolToken(t, coOwner, firm);
    const version = (await read(await readIdentity(t, firm.organizationId))).version as number;
    const res = await viaMthool(t, firm, conn.access_token, version, { businessType: 'COMPANY', legalName: 'Sader Law Ltd', companyNumber: COMPANY_NO });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await t.store.taxIdentities.get(firm.organizationId)).toMatchObject({ legalName: 'Sader Law Ltd', companyNumber: COMPANY_NO });
  });

  it('a Mthool call by somebody below owner is refused NOT_OWNER', async () => {
    const t = await h();
    const { firm } = await firmWithPartner(t);
    const associate = await lawyer(t, firm, 'ASSOCIATE');
    const conn = await mthoolToken(t, associate, firm);
    const res = await viaMthool(t, firm, conn.access_token, 0, { legalName: 'Nope' });
    expect(res.status).toBe(403);
    expect((await errorOf(res)).details).toMatchObject({ reason: 'NOT_OWNER' });
    expect(await t.store.taxIdentities.get(firm.organizationId)).toBeNull();
  });

  it('a stale version is 409 before anything is written; a missing If-Match is 422', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect((await patch(t, firm, bearer(conn.access_token), { legalName: 'First' })).status).toBe(200);
    const stale = await patch(t, firm, bearer(conn.access_token), { legalName: 'Second' }, 0);
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: 1 });
    expect((await t.store.taxIdentities.get(firm.organizationId))?.legalName).toBe('First');
    expect((await t.app.request(path(firm.organizationId), json({ legalName: 'X' }, bearer(conn.access_token), 'PATCH'))).status).toBe(422);
  });

  it('Business details’ refusals are the same (a bad company number is 422, nothing written)', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    const res = await patch(t, firm, bearer(conn.access_token), { businessType: 'COMPANY', companyNumber: '515251313' });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).details).toMatchObject({ field: 'companyNumber' });
    expect(await t.store.taxIdentities.get(firm.organizationId)).toBeNull();
  });

  describe('once invoicing is set up, a change to what documents print needs the owner’s second step', () => {
    async function invoicingSetUp(t: DelegatedHarness) {
      const setup = await firmWithPartner(t);
      const key = await registerStepUpKey(t, setup.firm);
      expect((await patch(t, setup.firm, bearer(setup.conn.access_token), { businessType: 'COMPANY', legalName: 'Sader Law Ltd', companyNumber: COMPANY_NO, address: { line1: 'Main St 1', city: 'Nazareth', country: 'IL' } })).status).toBe(200);
      const issuer = await t.app.request('/v1/issuer', json({ legalName: 'Sader Law Ltd', vatId: COMPANY_NO, dealerType: 'COMPANY' }, { ...setup.conn.headers(), 'x-malafat-step-up': await stepUpFor(t, setup.firm, setup.partner, key) }, 'PUT'));
      expect(issuer.status, await issuer.clone().text()).toBe(200);
      return { ...setup, key };
    }
    const withStep = async (t: DelegatedHarness, s: { firm: MalafatFirm; partner: Person; key: StepUpKey; conn: { access_token: string } }) => ({ ...bearer(s.conn.access_token), 'x-malafat-step-up': await stepUpFor(t, s.firm, s.partner, s.key) });

    it('without the signed step: 403 TWO_STEP_REQUIRED and nothing written (name, address)', async () => {
      const t = await h();
      const s = await invoicingSetUp(t);
      for (const body of [{ legalName: 'Renamed Ltd' }, { address: { line1: 'Harbour Rd 9', city: 'Haifa', country: 'IL' } }]) {
        const res = await patch(t, s.firm, bearer(s.conn.access_token), body);
        expect(res.status).toBe(403);
        expect((await errorOf(res)).details).toMatchObject({ reason: 'TWO_STEP_REQUIRED' });
      }
      expect(await t.store.issuing.getIssuer(s.firm.organizationId)).toMatchObject({ legalName: 'Sader Law Ltd', address: 'Main St 1' });
    });

    it('with it: the details printed on documents take the copy in the same write', async () => {
      const t = await h();
      const s = await invoicingSetUp(t);
      const res = await patch(t, s.firm, await withStep(t, s), { legalName: 'Renamed Ltd', address: { line1: 'Harbour Rd 9', city: 'Haifa', country: 'IL' } });
      expect(res.status, await res.clone().text()).toBe(200);
      expect(await t.store.issuing.getIssuer(s.firm.organizationId)).toMatchObject({ legalName: 'Renamed Ltd', address: 'Harbour Rd 9', city: 'Haifa', vatId: COMPANY_NO });
      expect(await t.store.organizations.getById(s.firm.organizationId)).toMatchObject({ addressLine1: 'Harbour Rd 9', city: 'Haifa' });
    });

    it('a field that does not print needs no step', async () => {
      const t = await h();
      const s = await invoicingSetUp(t);
      expect((await patch(t, s.firm, bearer(s.conn.access_token), { withholdingFileNumber: '912345678' })).status).toBe(200);
    });
  });
});

describe('the business’s country (MUT-2438)', () => {
  const ADDRESS = { line1: 'Main St 1', city: 'Nazareth', country: 'IL' };
  const countryOf = async (t: DelegatedHarness, firm: MalafatFirm) => {
    const { country, countryConfirmed, address } = await read(await readIdentity(t, firm.organizationId));
    return { country, countryConfirmed, address: address?.country ?? null };
  };

  it('is null while nobody said, and confirmed once the owner sets it, and each app is told', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect(await countryOf(t, firm)).toEqual({ country: null, countryConfirmed: false, address: null });
    const refused = await patch(t, firm, bearer(conn.access_token), { country: 'IL' });
    expect([refused.status, (await errorOf(refused)).details.reason]).toEqual([422, 'ADDRESS_REQUIRED']);
    const seen = (await feed(t, 'MTHOOL')).items.length;
    const res = await patch(t, firm, bearer(conn.access_token), { country: 'IL', address: ADDRESS });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await countryOf(t, firm)).toEqual({ country: 'IL', countryConfirmed: true, address: 'IL' });
    expect((await feed(t, 'MTHOOL')).items.length).toBeGreaterThan(seen);
    const rows = await t.store.audit.list(firm.organizationId, { entityType: 'billing_details', entityId: firm.organizationId, action: 'billing_details.confirmed' }, { limit: 5, cursor: null });
    expect(rows.items).toHaveLength(1);
    // The same again changes nothing.
    const before = (await read(await readIdentity(t, firm.organizationId))).version;
    expect((await patch(t, firm, bearer(conn.access_token), { country: 'IL' })).status).toBe(200);
    expect((await read(await readIdentity(t, firm.organizationId))).version).toBe(before);
  });

  it('an address alone never says the country', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect((await patch(t, firm, bearer(conn.access_token), { address: ADDRESS })).status).toBe(200);
    expect(await countryOf(t, firm)).toEqual({ country: null, countryConfirmed: false, address: 'IL' });
    // The country by itself, now there is an address: one event for each app.
    const seen = (await feed(t, 'MTHOOL')).items.length;
    expect((await patch(t, firm, bearer(conn.access_token), { country: 'IL' })).status).toBe(200);
    expect((await feed(t, 'MTHOOL')).items.length).toBe(seen + 1);
  });

  it('refuses a country with other fields, or one that isn’t a country, and writes nothing', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    const alone = await patch(t, firm, bearer(conn.access_token), { country: 'IL', address: ADDRESS, legalName: 'Sader Law Ltd' });
    expect([alone.status, (await errorOf(alone)).details.reason]).toEqual([422, 'COUNTRY_ALONE']);
    const unknown = await patch(t, firm, bearer(conn.access_token), { country: 'XX', address: ADDRESS });
    expect([unknown.status, (await errorOf(unknown)).details.reason]).toEqual([422, 'COUNTRY_INVALID']);
    expect(await t.store.billingDetails.get(firm.organizationId)).toBeNull();
    expect(await t.store.taxIdentities.get(firm.organizationId)).toBeNull();
  });

  it('is locked after the first document, before the address is touched', async () => {
    const t = await h({ core: true });
    const { firm, conn } = await firmWithPartner(t);
    expect((await patch(t, firm, bearer(conn.access_token), { country: 'IL', address: ADDRESS })).status).toBe(200);
    t.store.billingDetails.save = async () => ({ kind: 'country_locked' }) as never;
    const res = await patch(t, firm, bearer(conn.access_token), { country: 'GB', address: { line1: '1 High St', city: 'Leeds', country: 'GB' } });
    expect([res.status, (await errorOf(res)).details.reason]).toEqual([409, 'COUNTRY_LOCKED']);
    expect(await countryOf(t, firm)).toEqual({ country: 'IL', countryConfirmed: true, address: 'IL' });
  });
});

describe('business_identity.changed: every change, from every door, reaches each connected app', () => {
  it('the partner’s own write records one per connected app; the cursor acknowledges what was read', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect((await patch(t, firm, bearer(conn.access_token), { legalName: 'Sader Law Ltd' })).status).toBe(200);
    const first = await feed(t, 'MTHOOL');
    expect(first.items).toEqual([expect.objectContaining({ type: 'business_identity.changed', profileId: firm.organizationId, version: 1 })]);
    expect(Object.keys(first.items[0])).toEqual(['seq', 'type', 'profileId', 'entityId', 'version', 'occurredAt']);
    expect((await feed(t, 'MALAFAT')).items).toHaveLength(1);
    // Read again from the start: still there (at least once) until a later cursor is passed.
    expect((await feed(t, 'MTHOOL')).items).toHaveLength(1);
    expect((await feed(t, 'MTHOOL', first.next)).items).toEqual([]);
  });

  it('MTB3A’s own doors: the owner’s Business details, the address, PUT /v1/issuer and the accountant each record one', async () => {
    const a = accountantHarness({ clientIdentity: { vault: VAULT }, oneBusinessIdentity: true });
    const owner = await person(a, { displayName: 'Samer Haddad' });
    expect((await a.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const profileId = await businessOf(a, owner);
    await a.store.integrations.connect({ organizationId: profileId, provider: 'MTHOOL', externalTenantId: 'mt-owned-1', displayName: 'Haddad', connectedByApiKeyId: null, at: a.now() });
    const versions = async () => (await a.store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 50, at: a.now() })).map((e) => e.version);

    expect((await a.app.request(`/v1/profiles/${profileId}/tax-identity`, json({ businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', legalName: 'Samer Haddad', idNumber: '123456782' }, owner.auth, 'PUT'))).status).toBe(200);
    expect(await versions()).toEqual([1]);
    const orgVersion = (await a.store.organizations.getById(profileId))!.version;
    expect((await a.app.request(`/v1/profiles/${profileId}`, json({ address: { line1: 'Main St 1', city: 'Nazareth', country: 'IL' } }, { ...owner.auth, 'if-match': String(orgVersion) }, 'PATCH'))).status).toBe(200);
    expect(await versions()).toEqual([1, 2]);
    const issuer = await a.app.request('/v1/issuer', json({ legalName: 'Samer H. Haddad', phone: '0501234567' }, owner.on(profileId), 'PUT'));
    expect(issuer.status, await issuer.clone().text()).toBe(200);
    expect((await versions()).length).toBeGreaterThanOrEqual(3);
    const before = (await versions()).length;
    const accountant = await person(a, { displayName: 'Hadi Khatib' });
    await shared(a, owner, profileId, accountant);
    const record = await a.store.taxIdentities.get(profileId);
    const byAccountant = await a.app.request(`/v1/clients/${profileId}/tax-identity`, json({ withholdingFileNumber: '912345678' }, { ...accountant.auth, 'if-match': String(record!.version) }, 'PUT'));
    expect(byAccountant.status, await byAccountant.clone().text()).toBe(200);
    expect((await versions()).length).toBe(before + 1);
  });

  it('the store records it for every writer (owner, accountant, setup sync, reconcile, address): one per CONNECTED app, none for a disconnected one', async () => {
    const t = await h();
    const { firm } = await firmWithPartner(t);
    const at = t.now();
    await t.store.taxIdentities.put(firm.organizationId, { legalName: 'A', tradeName: null, businessType: null, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, null, at);
    await t.store.issuing.reconcileIdentity(firm.organizationId, { identity: null, address: { addressLine1: 'Main St 1', city: 'Nazareth', postalCode: null, addressCountry: 'IL' }, copy: {} }, at);
    expect(await t.store.partnerEvents.businessIdentityVersion(firm.organizationId)).toBe(2);
    const mthool = await t.store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 10, at });
    expect(mthool.map((e) => e.version)).toEqual([1, 2]);
    const integration = await t.store.integrations.findByOrganizationAndProvider(firm.organizationId, 'MTHOOL');
    await t.store.integrations.disconnect(integration!.id, at);
    await t.store.taxIdentities.put(firm.organizationId, { legalName: 'B', tradeName: null, businessType: null, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, 1, at);
    expect(await t.store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 10, at })).toEqual([]);
    expect((await t.store.partnerEvents.feed('MALAFAT', { afterSeq: 0, limit: 10, at })).map((e) => e.version)).toEqual([1, 2, 3]);
  });

  it('the drift job counts connections a day behind on an unread event', async () => {
    const t = await h();
    const { firm, conn } = await firmWithPartner(t);
    expect((await patch(t, firm, bearer(conn.access_token), { legalName: 'Sader Law Ltd' })).status).toBe(200);
    t.setNow(new Date(t.now().getTime() + 25 * 3600_000));
    expect((await feed(t, 'MALAFAT', 0)).items).toHaveLength(1);
    const lastSeq = (await feed(t, 'MALAFAT', 0)).next as number;
    await feed(t, 'MALAFAT', lastSeq);
    const res = await t.app.request('/jobs/v1/business-identity/drift', { method: 'POST', headers: { 'x-job-token': 'test-job-token-with-at-least-32-characters!!' } });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).partnersLagging).toEqual({ MALAFAT: 0, MTHOOL: 1, SONDOK: 0 });
  });
});

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

/** MUT-1883 (ADR-542): the read's `brand` block, its image routes, and brand changes on the change feed. */
describe('the business identity’s brand block (MUT-1883)', () => {
  const deps = { clientIdentity: { vault: VAULT }, oneBusinessIdentity: true, partnerServiceTokens: { MTHOOL: MTHOOL['x-service-token'] } };

  async function ownedBusiness() {
    const a = accountantHarness(deps);
    const owner = await person(a, { displayName: 'Samer Haddad' });
    expect((await a.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const profileId = await businessOf(a, owner);
    await a.store.integrations.connect({ organizationId: profileId, provider: 'MTHOOL', externalTenantId: `mt-brand-${profileId}`, displayName: 'Haddad', connectedByApiKeyId: null, at: a.now() });
    return { a, owner, profileId, on: owner.on(profileId) };
  }

  it('reads the defaults before anything is set: Malafat’s page layout, no images', async () => {
    const { a, profileId } = await ownedBusiness();
    const body = await read(await a.app.request(path(profileId, 'MTHOOL'), { headers: MTHOOL }));
    expect(body.brand).toEqual({
      contacts: { phone: null, email: null, website: null },
      letterhead: null,
      brandColor: null,
      documentLanguages: ['ar'],
      locales: [],
      socialLinks: { linkedin: null, instagram: null, facebook: null, x: null },
      replyToEmail: null,
      disclaimer: null,
      pageLayout: { pageSize: 'A4', marginTop: 2.5, marginBottom: 2.5, marginLeft: 2, marginRight: 2, bodyFont: 'Noto Sans', headingFont: 'Noto Sans', baseFontSize: 11, lineHeight: 1.6, headingScale: 'STANDARD' },
      pageLayoutCustomised: false,
      images: { logo: null, signature: null, stamp: null },
    });
  });

  // Behind the front door the request arrives as http on the upstream's host; Malafat fetches only from the public one.
  it.each([
    ['the configured public address, whatever the request says', 'https://app.example.test', 'https://app.example.test'],
    ['https on the request’s host where none is configured (never deployed)', undefined, 'https://upstream.a.run.app'],
  ])('names each image on %s (MUT-2737)', async (_what, portalOrigin, expected) => {
    const sessions = { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: false, trustedProxyHops: 1, deviceIdleDays: 400, deviceAbsoluteDays: 400, ...(portalOrigin ? { portalOrigin } : {}) };
    const { a, profileId, on } = await ownedBusiness();
    const issuer = await a.app.request('/v1/issuer', json({ legalName: 'Samer Haddad', vatId: '123456782', dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth' }, on, 'PUT'));
    expect(issuer.status, await issuer.clone().text()).toBe(200);
    expect((await a.app.request('/v1/issuer/logo', { method: 'PUT', headers: { ...on, 'content-type': 'image/png' }, body: PNG })).status).toBe(204);

    const spoofed = { 'x-forwarded-proto': 'http', 'x-forwarded-host': 'attacker.example' };
    // The same data behind a server with that address (signing in above needs the harness's own).
    const served = accountantHarness({ ...deps, store: a.store, sessions });
    const body = await read(await served.app.request(`http://upstream.a.run.app${path(profileId, 'MTHOOL')}`, { headers: { ...MTHOOL, ...spoofed } }));
    expect(body.brand.images.logo.url).toBe(`${expected}${path(profileId, 'MTHOOL')}/images/logo`);
  });

  it('carries the contacts, letterhead, brand and each image as sha256, type and a route that serves it; every brand change is on the feed', async () => {
    const { a, profileId, on } = await ownedBusiness();
    const versions = async () => (await a.store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 50, at: a.now() })).length;
    const issuer = await a.app.request('/v1/issuer', json({ legalName: 'Samer Haddad', vatId: '123456782', dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'));
    expect(issuer.status, await issuer.clone().text()).toBe(200);
    let seen = await versions();
    expect((await a.app.request('/v1/issuer/logo', { method: 'PUT', headers: { ...on, 'content-type': 'image/png' }, body: PNG })).status).toBe(204);
    expect(await versions()).toBe(seen + 1);
    seen = await versions();
    const saved = await a.app.request('/v1/business-brand', json({ brandColor: '#123456', replyToEmail: 'hello@haddad.studio', locales: { he: { firmName: 'חדאד', address: 'הרחוב הראשי 1', tagline: 'עיצוב' } } }, { ...on, 'if-match': '0' }, 'PUT'));
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect(await versions()).toBe(seen + 1);
    seen = await versions();
    const details = await read(await a.app.request('/v1/issuer', { headers: on }));
    expect((await a.app.request('/v1/issuer/defaults', json({ documentStyle: 'MODERN', ink: 'BLUE', defaultLanguage: 'he', pricesIncludeVat: false, footerNote: 'Thanks' }, { ...on, 'if-match': String(details.version) }, 'PUT'))).status).toBe(200);
    expect(await versions()).toBe(seen + 1);

    const body = await read(await a.app.request(path(profileId, 'MTHOOL'), { headers: MTHOOL }));
    expect(body.brand).toMatchObject({
      contacts: { phone: '0501234567', email: null, website: null },
      letterhead: { documentStyle: 'MODERN', ink: 'BLUE', footerNote: 'Thanks' },
      brandColor: '#123456',
      replyToEmail: 'hello@haddad.studio',
      locales: [{ locale: 'he', firmName: 'חדאד', address: 'הרחוב הראשי 1', tagline: 'עיצוב' }],
      images: { logo: { sha256: expect.stringMatching(/^[0-9a-f]{64}$/), contentType: 'image/png', url: expect.stringContaining(`/partner/v1/MTHOOL/profiles/${profileId}/business-identity/images/logo`) }, signature: null, stamp: null },
    });
    expect(body.version).toBeGreaterThanOrEqual(4);
    const image = await a.app.request(new URL(body.brand.images.logo.url).pathname, { headers: MTHOOL });
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG);
    expect((await a.app.request(`/partner/v1/MTHOOL/profiles/${profileId}/business-identity/images/stamp`, { headers: MTHOOL })).status).toBe(404);
    expect((await a.app.request(`/partner/v1/MTHOOL/profiles/${profileId}/business-identity/images/logo`)).status).toBe(401);
  });
});

describe('POST /partner/v1/{provider}/profiles with business details', () => {
  const provision = async (t: DelegatedHarness, body: Record<string, unknown>) => t.app.request('/partner/v1/MTHOOL/profiles', json(body, { ...MTHOOL, ...(await partnerPerson(t.store, t.now())).headers }));
  const DETAILS = { businessType: 'COMPANY', legalName: 'Haddad Ltd', companyNumber: COMPANY_NO, withholdingFileNumber: '912345678', address: { line1: 'Main St 1', city: 'Nazareth', country: 'IL' } };

  it('a new profile starts with them, through Business details’ rules; the owner is never asked again', async () => {
    const t = await h();
    const res = await provision(t, { externalTenantId: 'mt-new-1', displayName: 'Haddad', businessIdentity: DETAILS });
    expect(res.status, await res.clone().text()).toBe(201);
    const body = await read(res);
    expect(body).toMatchObject({ created: true, businessIdentityApplied: true });
    expect(await read(await readIdentity(t, body.profileId))).toMatchObject({ legalName: 'Haddad Ltd', businessType: 'COMPANY', number: { value: COMPANY_NO }, address: { line1: 'Main St 1', city: 'Nazareth' }, complete: true });
    expect((await t.store.taxIdentities.get(body.profileId))?.fieldChanges.legalName).toMatchObject({ by: 'OWNER' });
    expect((await feed(t, 'MTHOOL')).items.length).toBeGreaterThan(0);
  });

  it('a country sent with them starts confirmed, and is in every answer (MUT-2438)', async () => {
    const t = await h();
    const body = { externalTenantId: 'mt-country-1', displayName: 'Haddad', businessIdentity: { ...DETAILS, country: 'IL' } };
    const res = await provision(t, body);
    expect(res.status, await res.clone().text()).toBe(201);
    const made = await read(res);
    expect(made).toMatchObject({ country: 'IL', countryConfirmed: true });
    expect(await read(await provision(t, body))).toMatchObject({ created: false, country: 'IL', countryConfirmed: true });
    expect(await read(await readIdentity(t, made.profileId))).toMatchObject({ country: 'IL', countryConfirmed: true });
    expect(await read(await provision(t, { externalTenantId: 'mt-country-2', displayName: 'Khoury' }))).toMatchObject({ country: null, countryConfirmed: false });
  });

  it('a refused body creates nothing', async () => {
    const t = await h();
    const res = await provision(t, { externalTenantId: 'mt-bad-1', displayName: 'Bad', businessIdentity: { businessType: 'COMPANY', companyNumber: '515251313' } });
    expect(res.status).toBe(422);
    expect(await t.store.integrations.findByProviderAndTenant('MTHOOL', 'mt-bad-1')).toBeNull();
  });

  it('a tenant that already has a profile keeps its details (applied false)', async () => {
    const t = await h();
    const created = await read(await provision(t, { externalTenantId: 'mt-keep-1', displayName: 'Haddad', businessIdentity: DETAILS }));
    const again = await provision(t, { externalTenantId: 'mt-keep-1', displayName: 'Haddad', businessIdentity: { ...DETAILS, legalName: 'Other Ltd' } });
    expect(again.status).toBe(200);
    expect(await read(again)).toMatchObject({ created: false, businessIdentityApplied: false, profileId: created.profileId });
    expect((await t.store.taxIdentities.get(created.profileId))?.legalName).toBe('Haddad Ltd');
  });

  it('off: details are refused 422 FEATURE_OFF; without them provisioning is unchanged', async () => {
    const t = await h({ on: false });
    const res = await provision(t, { externalTenantId: 'mt-off-1', displayName: 'Haddad', businessIdentity: DETAILS });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).details).toMatchObject({ reason: 'FEATURE_OFF', field: 'businessIdentity' });
    const plain = await provision(t, { externalTenantId: 'mt-off-1', displayName: 'Haddad' });
    expect(plain.status).toBe(201);
    expect((await read(plain)).businessIdentityApplied).toBeUndefined();
  });
});
