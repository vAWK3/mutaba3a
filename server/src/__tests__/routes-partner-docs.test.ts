import { describe, expect, it } from 'vitest';
import { runEntitlementsCli } from '../scripts/entitlements.js';
import { ADMIN, harness, json, operator, read, withSession, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-1843 (ADR-755): Makhzan (DOCS). The operator connects a business and switches a feature on; Makhzan's server asks
 * for it by its service token. That is its one door: everything else under its path refuses it, and it grants nothing.
 */
const TOKEN = 'docs-service-token-with-at-least-32-characters';
const SERVICE = { 'x-service-token': TOKEN };
const make = (over: Options = {}) => harness({ partnerApps: true, entitlementsApi: true, partnerServiceTokens: { DOCS: TOKEN, MALAFAT: 'malafat-service-token-with-at-least-32-chars' }, ...over });
type Options = NonNullable<Parameters<typeof harness>[0]>;
let seq = 0;
const business = async (h: Harness) => (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
/** Exactly Makhzan's request (its server/src/mtb3a.ts). */
const ask = (h: Harness, profileId: string, key: string, headers: Record<string, string> = SERVICE) => h.app.request(`/partner/v1/DOCS/entitlements?${new URLSearchParams({ profileId, key })}`, { headers });

async function setup(over: Options = {}) {
  const h = make(over);
  const op = await operator(h);
  const id = await business(h);
  const path = `/v1/operator/organizations/${id}/integrations/DOCS`;
  const connect = (externalTenantId = id) => h.app.request(path, json({ externalTenantId, displayName: 'Makhzan' }, withSession(op.token), 'PUT'));
  const disconnect = (to = path) => h.app.request(to, { method: 'DELETE', headers: withSession(op.token) });
  const cli = (command: 'grant' | 'end', key = 'docs.requests') => runEntitlementsCli([command, '--profile', id, '--key', key], { fetch: ((url: string, init: RequestInit) => h.app.request(url, init)) as typeof fetch, url: 'http://localhost', token: ADMIN['x-admin-token'], out: () => undefined, err: () => undefined });
  const audits = async (prefix: string) => (await h.store.audit.listByOrganization(id, 50)).filter((e) => e.action.startsWith(prefix));
  return { h, op, id, path, connect, disconnect, cli, audits };
}

describe('GET /partner/v1/DOCS/entitlements', () => {
  it('answers Makhzan’s two questions in the shape it reads: true only for a connected business with that feature', async () => {
    const { h, id, connect, cli } = await setup();
    expect((await ask(h, id, 'docs.requests')).status).toBe(404);
    expect((await connect()).status).toBe(201);
    const asked = async (key: string) => {
      const res = await ask(h, id, key);
      expect(res.status).toBe(200);
      return (await read(res)).entitlements;
    };
    expect(await asked('docs.requests')).toEqual([{ key: 'docs.requests', granted: false }]);
    expect(await cli('grant')).toBe(0);
    expect(await asked('docs.requests')).toEqual([{ key: 'docs.requests', granted: true }]);
    expect(await asked('docs.signatures')).toEqual([{ key: 'docs.signatures', granted: false }]);
    expect(await cli('end')).toBe(0);
    expect(await asked('docs.requests')).toEqual([{ key: 'docs.requests', granted: false }]);
  });

  it('is on for the one business it was switched on for', async () => {
    const { h, id, op, connect, cli } = await setup();
    await connect();
    await cli('grant');
    const other = await business(h);
    await h.app.request(`/v1/operator/organizations/${other}/integrations/DOCS`, json({ externalTenantId: other, displayName: 'Makhzan' }, withSession(op.token), 'PUT'));
    expect((await read(await ask(h, other, 'docs.requests'))).entitlements).toEqual([{ key: 'docs.requests', granted: false }]);
    expect((await read(await ask(h, id, 'docs.requests'))).entitlements).toEqual([{ key: 'docs.requests', granted: true }]);
  });

  it('401 on a wrong token, 503 with none set, 404 for an unknown profile and while PARTNER_APPS is off', async () => {
    const { h, id, connect } = await setup();
    await connect();
    expect((await ask(h, id, 'docs.requests', { 'x-service-token': 'malafat-service-token-with-at-least-32-chars' })).status).toBe(401);
    expect((await ask(h, id, 'docs.requests', {})).status).toBe(401);
    expect((await ask(h, '00000000-0000-4000-8000-000000000001', 'docs.requests')).status).toBe(404);
    expect((await ask(make({ partnerServiceTokens: {} }), id, 'docs.requests')).status).toBe(503);
    expect((await ask(make({ partnerApps: false }), id, 'docs.requests')).status).toBe(404);
  });

  it('with ENTITLEMENTS_API off it answers, but nothing is ever granted: the switch is needed', async () => {
    const { h, id, connect, cli } = await setup({ entitlementsApi: false });
    expect((await connect()).status).toBe(201);
    expect(await cli('grant')).toBe(1);
    expect((await read(await ask(h, id, 'docs.requests'))).entitlements).toEqual([{ key: 'docs.requests', granted: false }]);
  });
});

describe('connecting and disconnecting (the operator)', () => {
  it('takes the profile id as the tenant id, refuses any other and a Personal profile, and says who did it', async () => {
    const { h, op, id, connect, audits } = await setup();
    const wrong = await connect('someone-else');
    expect(wrong.status).toBe(422);
    expect((await read(wrong)).error.details.reason).toBe('TENANT_NOT_PROFILE');
    expect((await connect()).status).toBe(201);
    expect((await connect()).status).toBe(200);
    expect(await audits('organization.partner_connected')).toMatchObject([{ actorType: 'ADMIN', actorId: op.id, metadata: { provider: 'DOCS' } }]);
    const personal = (await h.store.memberships.listByUser(op.id))[0]!.organizationId;
    const refused = await h.app.request(`/v1/operator/organizations/${personal}/integrations/DOCS`, json({ externalTenantId: personal, displayName: 'Makhzan' }, withSession(op.token), 'PUT'));
    expect(refused.status).toBe(409);
    expect(id).not.toBe(personal);
  });

  it('disconnect ends the answer at once, is idempotent and audited once; connecting again brings the feature back', async () => {
    const { h, id, connect, disconnect, cli, audits } = await setup();
    const never = await disconnect();
    expect({ status: never.status, body: await never.clone().text() }).toMatchObject({ status: 404 });
    await connect();
    await cli('grant');
    const ended = await disconnect();
    expect(ended.status).toBe(200);
    expect(await read(ended)).toMatchObject({ changed: true, integration: { provider: 'DOCS', status: 'DISCONNECTED' } });
    expect((await ask(h, id, 'docs.requests')).status).toBe(404);
    expect((await read(await disconnect())).changed).toBe(false);
    expect(await audits('organization.partner_disconnected')).toHaveLength(1);
    expect((await connect()).status).toBeLessThan(300);
    expect((await read(await ask(h, id, 'docs.requests'))).entitlements).toEqual([{ key: 'docs.requests', granted: true }]);
  });

  it('never disconnects another app, and never touches its people’s access', async () => {
    const { h, op, id, disconnect, path } = await setup();
    await h.app.request(path.replace('DOCS', 'MALAFAT'), json({ externalTenantId: 'ml-1', displayName: 'M' }, withSession(op.token), 'PUT'));
    const res = await disconnect(path.replace('DOCS', 'MALAFAT'));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('DISCONNECTED_BY_APP');
    expect((await h.store.integrations.findByOrganizationAndProvider(id, 'MALAFAT'))?.status).toBe('CONNECTED');
  });
});

describe('least access', () => {
  it('is refused on every other partner route, and cannot switch anything on', async () => {
    const { h, id, connect } = await setup();
    await connect();
    const published = await read(await h.app.request('/openapi.json'));
    const routes = Object.entries(published.paths as Record<string, Record<string, unknown>>)
      .filter(([path]) => path.startsWith('/partner/v1/{provider}/'))
      .flatMap(([path, methods]) => Object.keys(methods).filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m)).map((m) => [m.toUpperCase(), path] as const));
    expect(routes.length).toBeGreaterThan(5);
    for (const [method, path] of routes) {
      if (method === 'GET' && path === '/partner/v1/{provider}/entitlements') continue;
      const url = path.replace('{provider}', 'DOCS').replace('{profileId}', id).replace('{key}', 'docs.requests').replace(/\{[^}]*\}/g, id);
      const res = await h.app.request(url, method === 'GET' ? { headers: SERVICE } : json({ sourceRef: 'x' }, SERVICE, method));
      expect({ route: `${method} ${path}`, status: res.status }).toEqual({ route: `${method} ${path}`, status: 403 });
    }
    expect(await h.store.entitlements.liveRows(id)).toEqual([]);
  });

  it('gets no key scope, no person’s token, no delegation', async () => {
    const { h, op, id, path, connect } = await setup();
    await connect();
    const key = await h.app.request(`/admin/v1/organizations/${id}/api-keys`, json({ name: 'k', provider: 'DOCS', scopes: ['entitlements:read'] }, ADMIN));
    expect(key.status).toBe(400);
    expect((await read(key)).error.code).toBe('SCOPE_NOT_ALLOWED_FOR_APP');
    const delegation = await h.app.request(`${path}/delegation`, json({ enabled: true }, withSession(op.token)));
    expect(delegation.status).toBe(409);
  });

  it('keeps no events for it: they would only pile up', async () => {
    const { h, op, id, path, connect, cli } = await setup();
    await h.app.request(path.replace('DOCS', 'MALAFAT'), json({ externalTenantId: 'ml-2', displayName: 'M' }, withSession(op.token), 'PUT'));
    await connect();
    await cli('grant');
    const feed = (app: 'MALAFAT' | 'DOCS') => h.store.partnerEvents.feed(app, { afterSeq: 0, limit: 50, at: new Date() });
    expect((await feed('MALAFAT')).length).toBeGreaterThan(0);
    expect(await feed('DOCS')).toEqual([]);
  });
});
