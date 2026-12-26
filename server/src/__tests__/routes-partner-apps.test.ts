import { describe, expect, it } from 'vitest';
import { MALAFAT_OPTIONAL_SCOPES, MALAFAT_REQUIRED_SCOPES } from '../auth/scopes.js';
import { profileWriterOf } from '../auth/writability.js';
import { EVENT_PROVIDERS, INTEGRATION_PROVIDERS, PARTNER_APPS, hasCapability, partnerAppOpen } from '../platform/partner-apps.js';
import type { IntegrationProvider } from '../repositories/ports.js';
import { ADMIN, harness, json, operator, read, withSession, type Harness } from './helpers/operator-harness.js';
import { partnerPerson, partnerPersonVerifier } from './helpers/partner-person.js';

/** MUT-1750 (ADR-518): the partner registry, a key's own app, and what each app's key may do. */

let seq = 0;
async function business(h: Harness) {
  return (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
}
async function keyOf(h: Harness, orgId: string, provider?: IntegrationProvider) {
  const res = await h.app.request(`/admin/v1/organizations/${orgId}/api-keys`, json({ name: 'key', ...(provider ? { provider } : {}), scopes: ['integration:read', 'integration:write'] }, ADMIN));
  expect(res.status).toBe(201);
  return (await read(res)) as { secret: string; apiKey: { id: string; provider: string } };
}
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const bind = (h: Harness, secret: string, provider: IntegrationProvider, tenant: string) =>
  h.app.request('/v1/integration/bind', json({ provider, externalTenantId: tenant, displayName: 'Firm' }, { ...bearer(secret), 'idempotency-key': `bind-${tenant}-${++seq}-key` }));

describe('the partner registry', () => {
  it('has one full entry per provider', () => {
    expect(Object.keys(PARTNER_APPS).sort()).toEqual([...INTEGRATION_PROVIDERS].sort());
    for (const p of INTEGRATION_PROVIDERS) expect(PARTNER_APPS[p].label).not.toBe('');
    expect(new Set(INTEGRATION_PROVIDERS.map((p) => PARTNER_APPS[p].catalogNamespace)).size).toBe(INTEGRATION_PROVIDERS.length);
  });

  it('gives Malafat its integration routes and nobody else', () => {
    for (const cap of ['member_sync', 'step_up', 'brand_pack'] as const) expect(INTEGRATION_PROVIDERS.filter((p) => hasCapability(p, cap))).toEqual(['MALAFAT']);
    expect(PARTNER_APPS.MALAFAT.scopes).toEqual({ required: MALAFAT_REQUIRED_SCOPES, optional: MALAFAT_OPTIONAL_SCOPES });
  });

  it('holds only Sondok and Makhzan behind PARTNER_APPS', () => {
    expect(INTEGRATION_PROVIDERS.filter((p) => !partnerAppOpen(p, false))).toEqual(['SONDOK', 'DOCS']);
    expect(INTEGRATION_PROVIDERS.every((p) => partnerAppOpen(p, true))).toBe(true);
  });
});

describe('a key names its app', () => {
  it('is Malafat’s when the operator names none, and the operator sees whose each key is', async () => {
    const h = harness({ partnerApps: true });
    const org = await business(h);
    expect((await keyOf(h, org)).apiKey.provider).toBe('MALAFAT');
    await keyOf(h, org, 'SONDOK');
    const detail = await read(await h.app.request(`/admin/v1/organizations/${org}`, { headers: ADMIN }));
    expect(detail.apiKeys.map((k: { provider: string }) => k.provider).sort()).toEqual(['MALAFAT', 'SONDOK']);
  });

  it('answers a Malafat key exactly as before: the same fields, and no provider on its key', async () => {
    const h = harness();
    const org = await business(h);
    const { secret } = await keyOf(h, org);
    await bind(h, secret, 'MALAFAT', 'ml-golden');
    const body = await read(await h.app.request('/v1/integration', { headers: bearer(secret) }));
    expect(Object.keys(body)).toEqual(['organization', 'apiKey', 'requiredScopes', 'missingScopes', 'optionalScopes', 'missingOptionalScopes', 'integration', 'moneyInMtb3a', 'server']);
    expect(Object.keys(body.apiKey)).toEqual(['id', 'name', 'environment', 'masked', 'scopes', 'createdAt', 'lastUsedAt', 'expiresAt', 'revokedAt']);
    expect(body.requiredScopes).toEqual([...MALAFAT_REQUIRED_SCOPES]);
    expect(body.optionalScopes).toEqual([...MALAFAT_OPTIONAL_SCOPES]);
    expect(body.integration).toMatchObject({ provider: 'MALAFAT', externalTenantId: 'ml-golden', status: 'CONNECTED' });
    expect(body.moneyInMtb3a).toBe(false);
  });

  it('refuses a key that names another app, on read, bind and disconnect, and changes nothing', async () => {
    const h = harness({ partnerApps: true });
    const org = await business(h);
    const malafat = await keyOf(h, org);
    const sondok = await keyOf(h, org, 'SONDOK');
    expect((await bind(h, malafat.secret, 'MALAFAT', 'ml-1')).status).toBe(201);
    for (const res of [
      await h.app.request('/v1/integration?provider=MALAFAT', { headers: bearer(sondok.secret) }),
      await bind(h, sondok.secret, 'MALAFAT', 'ml-1'),
      await h.app.request('/v1/integration/disconnect?provider=MALAFAT', { method: 'POST', headers: bearer(sondok.secret) }),
    ]) {
      expect(res.status).toBe(403);
      expect((await read(res)).error).toMatchObject({ code: 'PRINCIPAL_NOT_ACCEPTED', details: { reason: 'KEY_OF_ANOTHER_APP' } });
    }
    expect((await h.store.integrations.findByOrganizationAndProvider(org, 'MALAFAT'))?.status).toBe('CONNECTED');
    expect((await h.store.apiKeys.getById(sondok.apiKey.id))?.revokedAt).toBeNull();
  });
});

describe('several apps on one profile', () => {
  it('binds, lists and disconnects each on its own', async () => {
    const h = harness({ partnerApps: true });
    const org = await business(h);
    const keys = { MALAFAT: await keyOf(h, org), MTHOOL: await keyOf(h, org, 'MTHOOL'), SONDOK: await keyOf(h, org, 'SONDOK') };
    // MUT-1843: Makhzan holds no key, so it binds nothing (routes-partner-docs.test.ts).
    const binding = ['MALAFAT', 'MTHOOL', 'SONDOK'] as const;
    expect([...EVENT_PROVIDERS]).toEqual([...binding]);
    for (const p of binding) expect((await bind(h, keys[p].secret, p, `tenant-${p}`)).status).toBe(201);
    for (const p of binding) {
      const status = await read(await h.app.request('/v1/integration', { headers: bearer(keys[p].secret) }));
      expect(status.integration).toMatchObject({ provider: p, externalTenantId: `tenant-${p}` });
      expect(status.requiredScopes).toEqual([...PARTNER_APPS[p].scopes.required]);
    }
    expect((await h.app.request('/v1/integration/disconnect', { method: 'POST', headers: bearer(keys.SONDOK.secret) })).status).toBe(200);
    const detail = await read(await h.app.request(`/admin/v1/organizations/${org}`, { headers: ADMIN }));
    expect(Object.fromEntries(detail.integrations.map((i: { provider: string; status: string }) => [i.provider, i.status]))).toEqual({ MALAFAT: 'CONNECTED', MTHOOL: 'CONNECTED', SONDOK: 'DISCONNECTED' });
  });

  it('never makes another app’s firm Malafat’s: no writer of record, no member sync', async () => {
    const h = harness({ partnerApps: true });
    for (const p of ['MTHOOL', 'SONDOK'] as const) {
      const org = await business(h);
      const { secret } = await keyOf(h, org, p);
      expect((await bind(h, secret, p, `only-${p}`)).status).toBe(201);
      const calls = [
        h.app.request('/v1/integration/members', json({ members: [] }, { ...bearer(secret), 'idempotency-key': `members-${p}-0001` }, 'PUT')),
        h.app.request('/v1/integration/step-up-key', json({ jwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y', kid: 'k' } }, bearer(secret), 'PUT')),
        h.app.request('/v1/integration/brand-pack', json({}, bearer(secret), 'PUT')),
      ];
      for (const res of await Promise.all(calls)) {
        expect(res.status).toBe(403);
        expect((await read(res)).error.code).toBe('CAPABILITY_NOT_ALLOWED');
      }
      expect(await profileWriterOf(h.store, org)).toBeNull();
      expect((await h.store.organizations.getById(org))?.memberSyncAt ?? null).toBeNull();
    }
  });
});

describe('PARTNER_APPS off', () => {
  it('answers 404 for Sondok at every door, and leaves Malafat and Mthool alone', async () => {
    const h = harness({ partnerServiceTokens: { SONDOK: 'sondok-service-token-with-at-least-32-chars', MTHOOL: 'mthool-service-token-with-at-least-32-chars' }, identityVerifier: partnerPersonVerifier });
    const owner = await partnerPerson(h.store, h.clock.now);
    const org = await business(h);
    const op = await operator(h);
    expect((await bind(h, (await keyOf(h, org, 'SONDOK')).secret, 'SONDOK', 's-1')).status).toBe(404);
    expect((await h.app.request(`/v1/operator/organizations/${org}/integrations/SONDOK`, json({ externalTenantId: 's-1', displayName: 'S' }, withSession(op.token), 'PUT'))).status).toBe(404);
    const provision = (provider: string, token: string) => h.app.request(`/partner/v1/${provider}/profiles`, json({ externalTenantId: 's-2', displayName: 'S' }, { 'x-service-token': token, ...owner.headers }));
    expect((await provision('SONDOK', 'sondok-service-token-with-at-least-32-chars')).status).toBe(404);
    expect((await h.app.request(`/partner/v1/SONDOK/profiles/${org}/business-identity`, { headers: { 'x-service-token': 'sondok-service-token-with-at-least-32-chars' } })).status).toBe(404);
    expect((await provision('MTHOOL', 'mthool-service-token-with-at-least-32-chars')).status).toBe(201);
    expect((await bind(h, (await keyOf(h, org)).secret, 'MALAFAT', 'm-1')).status).toBe(201);
    expect(await h.store.integrations.findByOrganizationAndProvider(org, 'SONDOK')).toBeNull();
  });
});
