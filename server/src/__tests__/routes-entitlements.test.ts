import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { CATALOG_KEYS, visibleTo } from '../platform/entitlements/catalog.js';
import type { ProfileEntitlementRecord } from '../platform/entitlements/resolve.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';

/** MUT-1751 (ADR-519): one answer about a profile for every app and credential, its version, and who may ask. */
const TOKENS = { MTHOOL: 'mthool-service-token-with-at-least-32-chars', SONDOK: 'sondok-service-token-with-at-least-32-chars' };
const ON = { entitlementsApi: true, partnerApps: true, partnerServiceTokens: TOKENS } satisfies Partial<AppDependencies>;
/** On Starter (STARTER_PLAN), so a person with no trial is covered, as in production. */
const make = (over: Partial<AppDependencies> = {}) => accountantHarness({ store: new MemoryLedgerStore({ starterPlan: true }), ...ON, ...over });
type Answer = { profileId: string; version: number; nextChangeAt: string | null; items: Array<{ key: string; on: boolean; limits: Record<string, number | null>; sources: unknown[] }> };
const get = (h: { app: AccountantHarness['app'] }, headers: Record<string, string>) => h.app.request('/v1/entitlements', { headers });
const on = (a: Answer) => a.items.filter((i) => i.on).map((i) => i.key);
/** A stored row, as MUT-1782 will write it. */
function store(h: { store: MemoryLedgerStore; now: () => Date }, organizationId: string, over: Partial<ProfileEntitlementRecord> = {}) {
  const row: ProfileEntitlementRecord = { id: crypto.randomUUID(), organizationId, key: 'hr.work_hours', limits: { employees: 20 }, source: 'PARTNER', sourceProvider: 'MALAFAT', sourceRef: 'a-1', startsAt: h.now(), endsAt: null, revokedAt: null, grantedBy: 'test', createdAt: h.now(), ...over };
  (h.store as unknown as { entitlementRows: { rows: Map<string, ProfileEntitlementRecord> } }).entitlementRows.rows.set(row.id, row);
  return row;
}
async function owned(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  return { owner, profileId, on: owner.on(profileId) };
}
const connect = (h: AccountantHarness, organizationId: string, provider: 'MTHOOL' | 'SONDOK', tenant: string) => h.store.integrations.connect({ organizationId, provider, externalTenantId: tenant, displayName: 'x', connectedByApiKeyId: null, at: h.now() });

describe('GET /v1/entitlements', () => {
  it('answers the whole catalog for the selected profile, with a version', async () => {
    const h = make();
    const w = await owned(h);
    const res = await get(h, w.on);
    expect(res.status, await res.clone().text()).toBe(200);
    const body = (await read(res)) as Answer;
    expect(body).toMatchObject({ profileId: w.profileId, version: 1 });
    expect(body.items.map((i) => i.key)).toEqual(CATALOG_KEYS.filter((k) => visibleTo(null, k)));
    // MUT-1843: Makhzan's items are Makhzan's and the operator's to see, until MUT-1850 shows them to the owner.
    expect(CATALOG_KEYS.filter((k) => !visibleTo(null, k))).toEqual(['legal.guest_collaboration', 'legal.custom_domain', 'legal.annex_generator', 'legal.client_portal', 'legal.hr_compliance', 'legal.litigation_tracking', 'legal.custom_integration', 'docs.requests', 'docs.signatures', 'docs.requests_per_month']);
    expect(body.items.find((i) => i.key === 'hr.work_hours')).toEqual({ key: 'hr.work_hours', on: false, limits: {}, sources: [] });
    expect(res.headers.get('etag')).toBe('W/"1"');
  });

  it('is 304 while nothing changed; the version moves for a stored row, for a grant of the owner’s, and for time passing', async () => {
    const h = make();
    const w = await owned(h);
    const again = (etag: string) => get(h, { ...w.on, 'if-none-match': etag });
    expect((await get(h, w.on)).status).toBe(200);
    expect((await again('W/"1"')).status).toBe(304);
    store(h, w.profileId, { endsAt: new Date(h.now().getTime() + 3_600_000) });
    const second = await again('W/"1"');
    expect(second.status).toBe(200);
    const body = (await read(second)) as Answer;
    expect(body.version).toBe(2);
    expect(on(body)).toContain('hr.work_hours');
    expect(body.nextChangeAt).toBe(new Date(h.now().getTime() + 3_600_000).toISOString());
    await h.store.features.grant({ userId: w.owner.userId, feature: 'agent_access', grantedBy: 'test', at: h.now(), audit: [] });
    expect((await read(await get(h, w.on))).version).toBe(3);
    // Nobody writes anything: the row just runs out.
    h.setNow(new Date(h.now().getTime() + 3_600_001));
    const last = (await read(await get(h, w.on))) as Answer;
    expect(last.version).toBe(4);
    expect(on(last)).not.toContain('hr.work_hours');
    expect((await again('W/"4"')).status).toBe(304);
  });

  it('follows a Malafat connection made and ended elsewhere', async () => {
    const h = make();
    const w = await owned(h);
    const before = (await read(await get(h, w.on))) as Answer;
    const integration = await h.store.integrations.connect({ organizationId: w.profileId, provider: 'MALAFAT', externalTenantId: 'ml', displayName: 'x', connectedByApiKeyId: null, at: h.now() });
    const during = (await read(await get(h, w.on))) as Answer;
    expect(during.items.find((i) => i.key === 'mtb3a.documents_per_month')).toMatchObject({ on: true, limits: { max: null }, sources: [{ source: 'MALAFAT', until: null }] });
    await h.store.integrations.disconnect(integration.id, h.now());
    const after = (await read(await get(h, w.on))) as Answer;
    expect(after.items).toEqual(before.items);
    expect([before.version, during.version, after.version]).toEqual([1, 2, 3]);
  });

  it('is a member’s to read: an accountant and a stranger are refused', async () => {
    const h = make({ accountantAccess: true });
    const w = await owned(h);
    const accountant = await shared(h, w.owner, w.profileId);
    expect((await get(h, accountant.on(w.profileId))).status).toBe(403);
    expect((await get(h, (await person(h)).on(w.profileId))).status).toBe(404);
    expect((await get(h, {})).status).toBe(401);
  });

  it('is 404 while ENTITLEMENTS_API is off', async () => {
    const h = make({ entitlementsApi: false });
    const w = await owned(h);
    expect((await get(h, w.on)).status).toBe(404);
  });
});

describe('an API key', () => {
  async function firm(h: AccountantHarness, scopes: string[], provider = 'MTHOOL') {
    const id = (await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
    const secret = (await read(await h.app.request(`/admin/v1/organizations/${id}/api-keys`, json({ name: 'k', provider, scopes }, ADMIN)))).secret as string;
    return { id, auth: { authorization: `Bearer ${secret}` } };
  }

  it('reads its own profile with entitlements:read, once its app is connected there', async () => {
    const h = make();
    const f = await firm(h, ['integration:write', 'entitlements:read']);
    const early = await get(h, f.auth);
    expect(early.status).toBe(409);
    expect((await read(early)).error.details.reason).toBe('NOT_CONNECTED');
    await h.app.request('/v1/integration/bind', json({ provider: 'MTHOOL', externalTenantId: 't', displayName: 'Firm' }, { ...f.auth, ...idem() }));
    const body = (await read(await get(h, f.auth))) as Answer;
    expect(body.profileId).toBe(f.id);
    // Naming another profile changes nothing: a key has only its own.
    const other = await firm(h, ['integration:write']);
    expect((await read(await get(h, { ...f.auth, 'x-mutaba3a-profile': other.id }))).profileId).toBe(f.id);
  });

  it('is refused without the scope', async () => {
    const h = make();
    const f = await firm(h, ['integration:read', 'integration:write']);
    const res = await get(h, f.auth);
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('INSUFFICIENT_SCOPE');
  });
});

describe('a delegated token', () => {
  it('needs entitlements:read on its grant, and then reads what the person’s own session reads', async () => {
    const h = await delegatedHarness({ app: ON });
    const firm = await malafatFirm(h);
    const p = await lawyer(h, firm);
    const plain = await connectDelegated(h, p, firm);
    const refused = await get(h, plain.headers());
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.code).toBe('INSUFFICIENT_SCOPE');
    const scoped = await connectDelegated(h, p, firm, { scope: 'read write entitlements:read' });
    const viaMalafat = await read(await get(h, scoped.headers()));
    const own = await read(await get(h, { ...p.cookie, 'x-mutaba3a-profile': firm.organizationId }));
    expect(viaMalafat).toEqual(own);
    // Every app reads the same answer (AC 5): the firm's own key too.
    expect(await read(await get(h, { authorization: `Bearer ${firm.orgKey}` }))).toEqual(own);
  });
});

describe('GET /partner/v1/{provider}/entitlements', () => {
  const ask = (h: AccountantHarness, provider: keyof typeof TOKENS, query: string, headers: Record<string, string> = {}) => h.app.request(`/partner/v1/${provider}/entitlements?${query}`, { headers: { 'x-service-token': TOKENS[provider], ...headers } });

  it('answers the same version and items by service token, for a profile a person owns', async () => {
    const h = make();
    const w = await owned(h);
    await connect(h, w.profileId, 'MTHOOL', 'mt');
    store(h, w.profileId);
    const own = (await read(await get(h, w.on))) as Answer;
    const res = await ask(h, 'MTHOOL', `profileId=${w.profileId}`);
    const body = await read(res);
    expect(body).toMatchObject({ profileId: w.profileId, version: own.version, nextChangeAt: own.nextChangeAt, items: own.items });
    expect(body.entitlements).toContainEqual({ key: 'hr.work_hours', granted: true });
    expect(res.headers.get('etag')).toBe(`W/"${own.version}"`);
    expect((await ask(h, 'MTHOOL', `profileId=${w.profileId}`, { 'if-none-match': `W/"${own.version}"` })).status).toBe(304);
    expect((await read(await ask(h, 'MTHOOL', `profileId=${w.profileId}&key=hr.work_hours`))).entitlements).toEqual([{ key: 'hr.work_hours', granted: true }]);
    expect((await read(await ask(h, 'MTHOOL', `profileId=${w.profileId}&key=hr.made_up`))).entitlements).toEqual([{ key: 'hr.made_up', granted: false }]);
  });

  it('is 404 for an app not connected to the profile, whatever another app is', async () => {
    const h = make();
    const w = await owned(h);
    await connect(h, w.profileId, 'MTHOOL', 'mt');
    expect((await ask(h, 'SONDOK', `profileId=${w.profileId}`)).status).toBe(404);
  });

  it('keeps its answer from before while the switch is off', async () => {
    const h = make({ entitlementsApi: false });
    const w = await owned(h);
    await connect(h, w.profileId, 'MTHOOL', 'mt');
    store(h, w.profileId);
    expect(await read(await ask(h, 'MTHOOL', `profileId=${w.profileId}`))).toEqual({ profileId: w.profileId, entitlements: [{ key: 'hr.work_hours', granted: false }] });
  });
});
