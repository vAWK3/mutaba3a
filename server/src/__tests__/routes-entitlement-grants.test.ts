import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { runEntitlementsCli } from '../scripts/entitlements.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/** MUT-1782 (ADR-519 d6): who may switch what on, that each seller touches only its own, and that a retry writes once. */
const TOKENS = { MALAFAT: 'malafat-service-token-with-at-least-32-chars', MTHOOL: 'mthool-service-token-with-at-least-32-chars', SONDOK: 'sondok-service-token-with-at-least-32-chars' };
type App = keyof typeof TOKENS;
const make = (over: Partial<AppDependencies> = {}) => accountantHarness({ entitlementsApi: true, partnerApps: true, partnerServiceTokens: TOKENS, ...over });
let n = 0;

async function firm(h: AccountantHarness, provider: App = 'MALAFAT', scopes = ['integration:write', 'entitlements:read', 'entitlements:grant']) {
  const id = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++n}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
  const key = await read(await h.app.request(`/admin/v1/organizations/${id}/api-keys`, json({ name: 'k', provider, scopes }, ADMIN)));
  const auth = { authorization: `Bearer ${key.secret}` };
  expect((await h.app.request('/v1/integration/bind', json({ provider, externalTenantId: `t-${id}`, displayName: 'Firm' }, { ...auth, ...idem() }))).status).toBe(201);
  return { id, auth, keyId: key.apiKey.id as string };
}
const put = (h: AccountantHarness, auth: Record<string, string>, key: string, body: object = { sourceRef: 'addon-1' }, idempotency = idem()) => h.app.request(`/v1/entitlements/${key}`, json(body, { ...auth, ...idempotency }, 'PUT'));
const del = (h: AccountantHarness, auth: Record<string, string>, key: string) => h.app.request(`/v1/entitlements/${key}`, { method: 'DELETE', headers: auth });
const service = (h: AccountantHarness, app: App, profileId: string, key: string, method: 'PUT' | 'DELETE' = 'PUT', body: object = { sourceRef: 'sub-1' }) =>
  h.app.request(`/partner/v1/${app}/profiles/${profileId}/entitlements/${key}`, method === 'PUT' ? json(body, { 'x-service-token': TOKENS[app] }, 'PUT') : { method, headers: { 'x-service-token': TOKENS[app] } });
const item = (body: { items: Array<{ key: string }> }, key = 'hr.work_hours') => body.items.find((i) => i.key === key) as unknown as { on: boolean; limits: object; sources: object[] };
const audited = async (h: AccountantHarness, id: string) => (await h.store.audit.listByOrganization(id, 50)).filter((e) => e.action.startsWith('entitlement.'));
const code = async (res: Response) => ({ status: res.status, code: (await read(res)).error.code as string });

describe('PUT and DELETE /v1/entitlements/{key}', () => {
  it('Malafat switches Mthool’s work hours on for its firm: one row with its source, seen by every reader; then ends it', async () => {
    const h = make();
    const f = await firm(h);
    const before = (await read(await h.app.request('/v1/entitlements', { headers: f.auth }))).version as number;
    const res = await put(h, f.auth, 'hr.work_hours', { sourceRef: 'addon-7', limits: { employees: 25 }, endsAt: '2027-06-30T00:00:00.000Z' });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(item(body)).toEqual({ key: 'hr.work_hours', on: true, limits: { employees: 25 }, sources: [{ source: 'PARTNER', provider: 'MALAFAT', until: '2027-06-30T00:00:00.000Z' }] });
    expect(body.version).toBe(before + 1);
    expect(await read(await h.app.request('/v1/entitlements', { headers: f.auth }))).toEqual(body);
    expect(await h.store.entitlements.liveRows(f.id)).toEqual([expect.objectContaining({ source: 'PARTNER', sourceProvider: 'MALAFAT', sourceRef: 'addon-7', grantedBy: `key:${f.keyId}` })]);

    const off = await read(await del(h, f.auth, 'hr.work_hours'));
    expect(item(off)).toMatchObject({ on: false });
    expect(off.version).toBe(before + 2);
    expect((await del(h, f.auth, 'hr.work_hours')).status).toBe(200);
    expect((await audited(h, f.id)).map((e) => [e.action, e.actorType, e.actorId]).sort()).toEqual([['entitlement.ended', 'API_KEY', f.keyId], ['entitlement.granted', 'API_KEY', f.keyId]]);
  });

  it('refuses what the app does not sell, what nobody sells, and what does not exist; and writes nothing', async () => {
    const h = make();
    const malafat = await firm(h);
    const mthool = await firm(h, 'MTHOOL');
    expect(await code(await put(h, malafat.auth, 'pos.issuing'))).toEqual({ status: 403, code: 'NOT_A_SELLER' });
    expect(await code(await put(h, mthool.auth, 'legal.case_management'))).toEqual({ status: 403, code: 'NOT_A_SELLER' });
    expect(await code(await put(h, malafat.auth, 'mtb3a.tax_authority'))).toEqual({ status: 403, code: 'NOT_A_SELLER' });
    expect(await code(await put(h, malafat.auth, 'hr.everything'))).toEqual({ status: 404, code: 'UNKNOWN_CATALOG_ITEM' });
    expect(await code(await put(h, malafat.auth, 'constructor'))).toEqual({ status: 404, code: 'UNKNOWN_CATALOG_ITEM' });
    expect(await code(await del(h, malafat.auth, 'pos.issuing'))).toEqual({ status: 403, code: 'NOT_A_SELLER' });
    for (const body of [{ sourceRef: 'a', limits: { seats: 3 } }, { sourceRef: 'a', limits: { employees: -1 } }, { sourceRef: 'a', endsAt: '2020-01-01T00:00:00Z' }, {}, { sourceRef: 'a', source: 'OPERATOR' }]) expect((await put(h, malafat.auth, 'hr.work_hours', body)).status, JSON.stringify(body)).toBe(422);
    for (const f of [malafat, mthool]) {
      expect(await h.store.entitlements.liveRows(f.id)).toEqual([]);
      expect(await audited(h, f.id)).toEqual([]);
    }
  });

  it('needs entitlements:grant, a key, and its app connected', async () => {
    const h = make();
    const reader = await firm(h, 'MALAFAT', ['integration:write', 'entitlements:read']);
    expect(await code(await put(h, reader.auth, 'hr.work_hours'))).toEqual({ status: 403, code: 'INSUFFICIENT_SCOPE' });
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    expect(await code(await put(h, owner.on(profileId), 'hr.work_hours'))).toEqual({ status: 403, code: 'PRINCIPAL_NOT_ACCEPTED' });
    const f = await firm(h);
    const integration = (await h.store.integrations.findByOrganizationAndProvider(f.id, 'MALAFAT'))!;
    await h.store.integrations.disconnect(integration.id, h.now());
    expect((await put(h, f.auth, 'hr.work_hours')).status).toBe(409);
    expect(await h.store.entitlements.liveRows(f.id)).toEqual([]);
  });

  it('writes once for a replay, refuses the key with another body, and replaces its own row for new terms', async () => {
    const h = make();
    const f = await firm(h);
    const key = idem();
    const first = await read(await put(h, f.auth, 'hr.work_hours', { sourceRef: 'a' }, key));
    const again = await put(h, f.auth, 'hr.work_hours', { sourceRef: 'a' }, key);
    expect(again.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await read(again)).toEqual(first);
    expect(await code(await put(h, f.auth, 'hr.work_hours', { sourceRef: 'b' }, key))).toEqual({ status: 422, code: 'IDEMPOTENCY_KEY_REUSED' });
    expect((await h.app.request('/v1/entitlements/hr.work_hours', json({ sourceRef: 'a' }, f.auth, 'PUT'))).status).toBe(422);
    // The same terms under a new key: nothing to write either.
    expect((await read(await put(h, f.auth, 'hr.work_hours', { sourceRef: 'a' }))).version).toBe(first.version);
    expect(await audited(h, f.id)).toHaveLength(1);
    expect(item(await read(await put(h, f.auth, 'hr.work_hours', { sourceRef: 'a', limits: { employees: 9 } }))).limits).toEqual({ employees: 9 });
    expect(await h.store.entitlements.liveRows(f.id)).toHaveLength(1);
  });
});

describe('the service token, for a profile a person owns', () => {
  async function owned(h: AccountantHarness, ...apps: App[]) {
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    for (const app of apps) await h.store.integrations.connect({ organizationId: profileId, provider: app, externalTenantId: `${app}-${profileId}`, displayName: 'x', connectedByApiKeyId: null, at: h.now() });
    return profileId;
  }

  it('grants and ends its own row; two sellers of one item stand side by side', async () => {
    const h = make();
    const profileId = await owned(h, 'MALAFAT', 'MTHOOL');
    expect((await service(h, 'MALAFAT', profileId, 'hr.work_hours', 'PUT', { sourceRef: 'm', limits: { employees: 5 } })).status).toBe(200);
    const both = await read(await service(h, 'MTHOOL', profileId, 'hr.work_hours', 'PUT', { sourceRef: 't', limits: { employees: 12 } }));
    expect(item(both)).toMatchObject({ on: true, limits: { employees: 12 } });
    expect(item(both).sources).toHaveLength(2);
    const left = await read(await service(h, 'MTHOOL', profileId, 'hr.work_hours', 'DELETE'));
    expect(item(left)).toMatchObject({ on: true, limits: { employees: 5 }, sources: [{ provider: 'MALAFAT' }] });
  });

  it('is 404 for a profile the app is not connected to, and 401 with another app’s token', async () => {
    const h = make();
    const profileId = await owned(h, 'MALAFAT');
    expect((await service(h, 'MTHOOL', profileId, 'hr.work_hours')).status).toBe(404);
    const wrong = await h.app.request(`/partner/v1/MALAFAT/profiles/${profileId}/entitlements/hr.work_hours`, json({ sourceRef: 'x' }, { 'x-service-token': TOKENS.MTHOOL }, 'PUT'));
    expect(wrong.status).toBe(401);
    expect(await h.store.entitlements.liveRows(profileId)).toEqual([]);
  });
});

describe('the operator', () => {
  const cli = (h: AccountantHarness, argv: string[]) => {
    const out: string[] = [];
    const run = runEntitlementsCli(argv, { fetch: ((url: string, init: RequestInit) => h.app.request(url.replace('http://x', ''), init)) as never, url: 'http://x', token: ADMIN['x-admin-token'], out: (l) => out.push(l), err: (l) => out.push(`! ${l}`) });
    return run.then((exit) => ({ exit, text: out.join('\n') }));
  };

  it('grants any sold item, lists, and ends only its own row (CLI over the admin routes)', async () => {
    const h = make();
    const f = await firm(h);
    await put(h, f.auth, 'hr.work_hours', { sourceRef: 'a' });
    expect(await cli(h, ['grant', '--profile', f.id, '--key', 'pos.issuing', '--limit', 'devices=2', '--until', '2027-01-31'])).toMatchObject({ exit: 0, text: expect.stringContaining('pos.issuing  devices=2  OPERATOR until 2027-01-31') });
    expect((await cli(h, ['grant', '--profile', f.id, '--key', 'hr.work_hours'])).exit).toBe(0);
    expect((await cli(h, ['list', '--profile', f.id])).text).toMatch(/hr\.work_hours {2}employees=no limit {2}MALAFAT, OPERATOR/);
    expect((await cli(h, ['end', '--profile', f.id, '--key', 'hr.work_hours'])).text).toContain('MALAFAT');
    expect((await cli(h, ['end', '--profile', f.id, '--key', 'pos.issuing'])).text).toContain('pos.issuing is off');
    expect((await cli(h, ['grant', '--profile', f.id, '--key', 'mtb3a.payroll'])).exit).toBe(1);
    expect((await cli(h, ['grant', '--profile', f.id, '--key', 'hr.work_hours', '--limit', 'employees=lots'])).exit).toBe(2);
    expect((await cli(h, ['list', '--profile', '00000000-0000-4000-8000-000000000001'])).exit).toBe(1);
  });

  it('is behind the admin token', async () => {
    const h = make();
    const f = await firm(h);
    expect((await h.app.request(`/admin/v1/organizations/${f.id}/entitlements/hr.work_hours`, json({}, f.auth))).status).toBe(401);
  });
});

it('is 404 at every door while ENTITLEMENTS_API is off', async () => {
  const h = make({ entitlementsApi: false });
  const f = await firm(h);
  expect((await put(h, f.auth, 'hr.work_hours')).status).toBe(404);
  expect((await service(h, 'MALAFAT', f.id, 'hr.work_hours')).status).toBe(404);
  expect((await h.app.request(`/admin/v1/organizations/${f.id}/entitlements/hr.work_hours`, json({}, ADMIN))).status).toBe(404);
  expect(await h.store.entitlements.liveRows(f.id)).toEqual([]);
});
