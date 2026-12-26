import { describe, expect, it } from 'vitest';
import { MTHOOL_REQUIRED_SCOPES, SCOPES } from '../auth/scopes.js';
import { partnerScopeSet } from '../platform/partner-apps.js';
import { ADMIN, harness, json, operator, post, read, withSession, type Harness } from './helpers/operator-harness.js';
import { partnerPerson, partnerPersonVerifier } from './helpers/partner-person.js';

/** MUT-1881 (ADR-543, ADR-514 d1/d2): Mthool as a partner app. */

let seq = 0;
const SERVICE = { 'x-service-token': 'mthool-service-token-with-at-least-32-chars' };
const put = (h: Harness, path: string, token: string, body: unknown) => h.app.request(path, json(body, withSession(token), 'PUT'));

async function business(h: Harness, name = `Firm ${++seq}`) {
  return (await read(await h.app.request('/admin/v1/organizations', json({ name, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
}
const connectPath = (organizationId: string, provider = 'MTHOOL') => `/v1/operator/organizations/${organizationId}/integrations/${provider}`;

describe('MTHOOL scope set', () => {
  it('is its own set: the directory plus its own binding', () => {
    expect(MTHOOL_REQUIRED_SCOPES).toEqual(['integration:read', 'integration:write', 'people:read', 'people:write']);
    expect(partnerScopeSet('MTHOOL').optional).toEqual(['business:read', 'business:write']);
    expect(partnerScopeSet('MALAFAT').required).not.toContain('people:read');
    for (const scope of MTHOOL_REQUIRED_SCOPES) expect(SCOPES).toContain(scope);
  });
});

describe('a Mthool key', () => {
  async function mthoolKey(h: Harness, orgId: string) {
    const key = await read(await h.app.request(`/admin/v1/organizations/${orgId}/api-keys`, json({ name: 'Mthool', provider: 'MTHOOL', scopes: ['integration:read', 'integration:write', 'people:read'] }, ADMIN)));
    return key.secret as string;
  }

  it('binds its own tenant and reports its own scope set, separate from Malafat’s', async () => {
    const h = harness();
    const orgId = await business(h);
    const secret = await mthoolKey(h, orgId);
    const bind = await h.app.request('/v1/integration/bind', json({ provider: 'MTHOOL', externalTenantId: 'mthool-t-1', displayName: 'Firm' }, { authorization: `Bearer ${secret}`, 'idempotency-key': 'bind-mthool-0001' }));
    expect(bind.status).toBe(201);
    expect((await read(bind)).integration).toMatchObject({ provider: 'MTHOOL', externalTenantId: 'mthool-t-1' });
    const status = await read(await h.app.request('/v1/integration?provider=MTHOOL', { headers: { authorization: `Bearer ${secret}` } }));
    expect(status.requiredScopes).toEqual([...MTHOOL_REQUIRED_SCOPES]);
    expect(status.missingScopes).toEqual(['people:write']);
    expect(status.integration).toMatchObject({ provider: 'MTHOOL' });
    // MUT-1750: the key names its app, so no provider in the request is the same answer.
    const own = await read(await h.app.request('/v1/integration', { headers: { authorization: `Bearer ${secret}` } }));
    expect(own.integration).toMatchObject({ provider: 'MTHOOL' });
  });

  it('can be connected to Mthool and Malafat on one profile, each with its own tenant', async () => {
    const h = harness();
    const orgId = await business(h);
    const malafatKey = (await read(await h.app.request(`/admin/v1/organizations/${orgId}/api-keys`, json({ name: 'Malafat', scopes: ['integration:read', 'integration:write'] }, ADMIN)))).secret as string;
    for (const [provider, tenant, secret] of [['MTHOOL', 'mt-1', await mthoolKey(h, orgId)], ['MALAFAT', 'ml-1', malafatKey]] as const) {
      const res = await h.app.request('/v1/integration/bind', json({ provider, externalTenantId: tenant, displayName: 'Firm' }, { authorization: `Bearer ${secret}`, 'idempotency-key': `bind-${provider}-0001` }));
      expect(res.status).toBe(201);
    }
  });
});

describe('PUT /v1/operator/organizations/{id}/integrations/{provider}', () => {
  it('connects the profile with no key, audited as the operator, and is idempotent', async () => {
    const h = harness();
    const op = await operator(h);
    const orgId = await business(h);
    const first = await put(h, connectPath(orgId), op.token, { externalTenantId: 'sader-mthool', displayName: 'Sader' });
    expect(first.status).toBe(201);
    expect(await read(first)).toMatchObject({ created: true, integration: { provider: 'MTHOOL', externalTenantId: 'sader-mthool', status: 'CONNECTED' } });
    const again = await put(h, connectPath(orgId), op.token, { externalTenantId: 'sader-mthool', displayName: 'Sader' });
    expect(again.status).toBe(200);
    expect((await read(again)).created).toBe(false);
    const rows = (await h.store.audit.listByOrganization(orgId, 50)).filter((e) => e.action === 'organization.partner_connected');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorType: 'ADMIN', actorId: op.id, metadata: { provider: 'MTHOOL' } });
    const integration = await h.store.integrations.findByOrganizationAndProvider(orgId, 'MTHOOL');
    expect(integration?.connectedByApiKeyId).toBeNull();
  });

  it('refuses another tenant on a connected profile, and a tenant another profile holds', async () => {
    const h = harness();
    const op = await operator(h);
    const a = await business(h);
    const b = await business(h);
    await put(h, connectPath(a), op.token, { externalTenantId: 't-a', displayName: 'A' });
    const other = await put(h, connectPath(a), op.token, { externalTenantId: 't-other', displayName: 'A' });
    expect(other.status).toBe(409);
    const taken = await put(h, connectPath(b), op.token, { externalTenantId: 't-a', displayName: 'B' });
    expect(taken.status).toBe(409);
  });

  it('answers 404 for an unknown profile and 404 to a non-operator', async () => {
    const h = harness();
    const op = await operator(h);
    expect((await put(h, connectPath('00000000-0000-4000-8000-000000000001'), op.token, { externalTenantId: 't', displayName: 'X' })).status).toBe(404);
    expect((await h.app.request(connectPath(await business(h)), json({ externalTenantId: 't', displayName: 'X' }, {}, 'PUT'))).status).toBe(401);
  });
});

describe('POST /v1/operator/organizations/{id}/integrations/{provider}/delegation', () => {
  const delegation = (id: string) => `${connectPath(id)}/delegation`;

  it('turns delegated OAuth on for a connected Mthool tenant, and refuses a profile that is not connected', async () => {
    const h = harness({ malafatDelegation: true });
    const op = await operator(h);
    const orgId = await business(h);
    expect((await post(h, delegation(orgId), op.token, { enabled: true })).status).toBe(409);
    await put(h, connectPath(orgId), op.token, { externalTenantId: 'mt-d', displayName: 'Firm' });
    const on = await post(h, delegation(orgId), op.token, { enabled: true });
    expect(on.status).toBe(200);
    expect(await read(on)).toMatchObject({ tenantId: 'mt-d', delegationEnabledAt: expect.any(String) });
    expect((await h.store.audit.listByOrganization(orgId, 50)).map((e) => e.action)).toContain('organization.partner_delegation_enabled');
    expect((await h.store.integrations.findByOrganizationAndProvider(orgId, 'MALAFAT'))).toBeNull();
  });

  it('is dark (404) while MALAFAT_DELEGATION is off', async () => {
    const h = harness();
    const op = await operator(h);
    const orgId = await business(h);
    expect((await post(h, delegation(orgId), op.token, { enabled: true })).status).toBe(404);
  });
});

describe('POST /partner/v1/{provider}/profiles (provisioning)', () => {
  const path = '/partner/v1/MTHOOL/profiles';
  const call = (h: Harness, body: unknown, headers: Record<string, string> = SERVICE) => h.app.request(path, json(body, headers));
  const withToken = () => harness({ partnerServiceTokens: { MTHOOL: SERVICE['x-service-token'] }, identityVerifier: partnerPersonVerifier });

  it('creates a Business profile and its connection at first sign-up, then returns the same one', async () => {
    const h = withToken();
    const owner = await partnerPerson(h.store, h.clock.now);
    const first = await call(h, { externalTenantId: 'new-tenant', displayName: 'Cohen Accounting' }, { ...SERVICE, ...owner.headers });
    expect(first.status).toBe(201);
    const body = await read(first);
    expect(body).toMatchObject({ created: true, integration: { provider: 'MTHOOL', externalTenantId: 'new-tenant', status: 'CONNECTED' } });
    const org = await h.store.organizations.getById(body.profileId);
    expect(org?.name).toBe('Cohen Accounting');
    expect(org).toMatchObject({ personalOwnerUserId: null, ownerUserId: owner.userId });
    const again = await call(h, { externalTenantId: 'new-tenant', displayName: 'Another name' });
    expect(again.status).toBe(200);
    expect(await read(again)).toMatchObject({ created: false, profileId: body.profileId });
    expect((await h.store.audit.listByOrganization(body.profileId, 20)).map((e) => e.action)).toContain('organization.provisioned_for_partner');
  });

  it('picks the profile an operator connected, and never creates a second for that tenant', async () => {
    const h = withToken();
    const op = await operator(h);
    const orgId = await business(h, 'Sader');
    await put(h, connectPath(orgId), op.token, { externalTenantId: 'sader', displayName: 'Sader' });
    const res = await call(h, { externalTenantId: 'sader', displayName: 'Sader law' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ created: false, profileId: orgId });
  });

  it('is closed without the app’s token', async () => {
    const h = withToken();
    expect((await call(h, { externalTenantId: 't', displayName: 'X' }, {})).status).toBe(401);
    expect((await call(h, { externalTenantId: 't', displayName: 'X' }, { 'x-service-token': 'wrong-token-with-at-least-32-characters!!' })).status).toBe(401);
  });

  it('is 503 while the app has no token on this server, and 404 for an unknown app', async () => {
    const h = harness();
    expect((await call(h, { externalTenantId: 't', displayName: 'X' })).status).toBe(503);
    expect((await h.app.request('/partner/v1/NOPE/profiles', json({ externalTenantId: 't', displayName: 'X' }, SERVICE))).status).toBe(404);
  });

  it('refuses a body with no tenant', async () => {
    const h = withToken();
    expect((await call(h, { displayName: 'X' })).status).toBe(422);
  });
});
