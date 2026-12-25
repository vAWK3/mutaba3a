import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { AppDependencies } from '../app.js';
import { delegatedHarness, lawyer, malafatFirm, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { json, read } from './helpers/oauth-agent.js';

/**
 * MUT-2612 (ADR-792): Malafat's matters are kept apart from the person's projects. A project is never Malafat's matter,
 * and a matter is never a project.
 */

const idem = () => ({ 'idempotency-key': `key-${Math.random().toString(36).slice(2, 12)}-${Date.now()}` });
const ref = () => ({ provider: 'MALAFAT', externalId: `m-${Math.random().toString(36).slice(2)}` });
const keyOf = (firm: MalafatFirm) => ({ authorization: `Bearer ${firm.orgKey}` });

async function setup({ switched = true, projectsV2 = true }: { switched?: boolean; projectsV2?: boolean } = {}) {
  const app: Partial<AppDependencies> = { attachments: new MemoryAttachmentStorage(), attachmentUrlTtlSeconds: 600, attachmentScan: true, projectsV2 };
  const h = await delegatedHarness({ app });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  if (switched) await h.store.organizations.setMoneyOwnerMtb3a({ id: firm.organizationId, enabled: true, at: h.now(), audit: [] });
  const as = { ...partner.cookie, 'x-mutaba3a-profile': firm.organizationId };
  const post = (path: string, body: unknown, headers: Record<string, string> = as) => h.app.request(path, json(body, { ...headers, ...idem() }));
  const get = async (path: string, headers: Record<string, string> = as) => {
    const res = await h.app.request(path, { headers });
    expect(res.status, await res.clone().text()).toBe(200);
    return read(res);
  };
  const made = async (path: string, body: unknown, headers: Record<string, string> = as) => {
    const res = await post(path, body, headers);
    expect(res.status, await res.clone().text()).toBe(201);
    return read(res);
  };
  return { h, firm, as, post, get, made };
}

const announced = async (h: DelegatedHarness) => (await h.store.partnerEvents.feed('MALAFAT', { afterSeq: 0, limit: 500, at: h.now() })).filter((e) => e.type === 'matter.created').map((e) => e.entityId);
const ids = (body: { items: Array<{ id: string }> }) => body.items.map((i) => i.id).sort();

async function disconnect(h: DelegatedHarness, firm: MalafatFirm) {
  const res = await h.app.request('/v1/integration/disconnect', json({}, { ...keyOf(firm), ...idem() }));
  expect(res.status, await res.clone().text()).toBe(200);
}

describe('the project and matter boundary', () => {
  it('a project with a customer is never announced to Malafat, never listed to its key, never a matter', async () => {
    const { h, firm, made, get } = await setup();
    const client = await made('/v1/customers', { name: 'Haddad' });
    const project = await made('/v1/projects', { name: 'Office move', customerId: client.id, currency: 'ILS' });
    expect(project.isMatter).toBe(false);
    expect(await announced(h)).toEqual([]);
    expect(ids(await get('/v1/projects?kind=all', keyOf(firm)))).toEqual([]);
    expect(ids(await get('/v1/matters'))).toEqual([]);
    expect(ids(await get('/v1/projects?kind=projects'))).toEqual([project.id]);
  });

  it('a matter made here is announced, listed under Matters only, and waits for Malafat', async () => {
    const { h, firm, made, get } = await setup();
    const client = await made('/v1/customers', { name: 'Haddad' });
    const matter = await made('/v1/projects', { name: 'Second branch lease', customerId: client.id, isMatter: true });
    expect(matter).toMatchObject({ isMatter: true, currency: 'ILS', externalReference: null });
    expect(await announced(h)).toEqual([matter.id]);
    expect(ids(await get('/v1/projects?kind=projects'))).toEqual([]);
    expect(ids(await get('/v1/projects?kind=all', keyOf(firm)))).toEqual([matter.id]);
    const list = await get('/v1/matters');
    expect(list).toMatchObject({ state: 'CONNECTED', disconnectedOn: null });
    expect(list.items).toMatchObject([{ id: matter.id, customerName: 'Haddad', inMalafat: false, url: null, byCurrency: [] }]);
  });

  it('a matter Malafat sends is never a project', async () => {
    const { h, firm, made, get } = await setup();
    const client = await made('/v1/customers', { name: 'Haddad', externalReference: ref() }, keyOf(firm));
    const matter = await made('/v1/projects', { name: 'M-1', customerId: client.id, currency: 'ILS', externalReference: ref() }, keyOf(firm));
    expect(matter.isMatter).toBe(true);
    expect(await announced(h)).toEqual([]);
    expect(ids(await get('/v1/projects?kind=projects'))).toEqual([]);
    expect(ids(await get('/v1/matters'))).toEqual([matter.id]);
  });

  it('Malafat cannot adopt a project as its matter', async () => {
    const { firm, made, post, get } = await setup();
    const client = await made('/v1/customers', { name: 'Haddad' });
    const project = await made('/v1/projects', { name: 'Office move', customerId: client.id, currency: 'ILS' });
    const res = await post('/v1/projects', { name: 'M-2', customerId: client.id, currency: 'ILS', externalReference: ref(), linkTo: project.id }, keyOf(firm));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'LINK_NOT_ALLOWED' });
    expect(ids(await get('/v1/projects?kind=projects'))).toEqual([project.id]);
  });

  it('with projects off, what a person adds where Malafat takes it is a matter', async () => {
    const { h, made } = await setup({ projectsV2: false });
    const client = await made('/v1/customers', { name: 'Haddad' });
    const matter = await made('/v1/projects', { name: 'Retainer', customerId: client.id, currency: 'ILS' });
    expect(matter.isMatter).toBe(true);
    expect(await announced(h)).toEqual([matter.id]);
  });
});

describe('where matters exist', () => {
  it('a business never connected has no matters and cannot make one', async () => {
    const h = await delegatedHarness({ app: { projectsV2: true } });
    const firm = await malafatFirm(h);
    const partner = await lawyer(h, firm, 'PARTNER');
    // The same person's own profile, which Malafat never touched.
    const me = await read(await h.app.request('/v1/me', { headers: partner.cookie }));
    const own = (me.profiles as Array<{ id: string; matters: unknown }>).find((p) => p.id !== firm.organizationId);
    expect(own).toBeDefined();
    expect(own!.matters).toBeNull();
    const headers = { ...partner.cookie, 'x-mutaba3a-profile': own!.id };
    const list = await read(await h.app.request('/v1/matters', { headers }));
    expect(list).toMatchObject({ state: null, items: [] });
    const client = await read(await h.app.request('/v1/customers', json({ name: 'Cohen' }, { ...headers, ...idem() })));
    const res = await h.app.request('/v1/projects', json({ name: 'X', customerId: client.id, isMatter: true }, { ...headers, ...idem() }));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'MATTERS_UNAVAILABLE' });
  });

  it('/v1/me says where matters are', async () => {
    const { firm, get } = await setup();
    const me = await get('/v1/me');
    const profile = (me.profiles as Array<{ id: string; matters: unknown }>).find((p) => p.id === firm.organizationId);
    expect(profile?.matters).toEqual({ state: 'CONNECTED', disconnectedOn: null, canCreate: true });
  });

  it('after a disconnect the matters stay readable with their money, and no new one is made', async () => {
    const { h, firm, made, get, post } = await setup();
    const client = await made('/v1/customers', { name: 'Haddad' });
    const matter = await made('/v1/projects', { name: 'Lease', customerId: client.id, isMatter: true });
    await made('/v1/expenses', { occurredOn: '2026-12-05', amount: '420.00', currency: 'ILS', projectId: matter.id });
    const before = (await get('/v1/matters')).items[0].byCurrency;
    await disconnect(h, firm);
    const list = await get('/v1/matters');
    expect(list.state).toBe('DISCONNECTED');
    expect(list.disconnectedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(list.items[0].byCurrency).toEqual(before);
    expect(list.items[0].url).toBeNull();
    const res = await post('/v1/projects', { name: 'New', customerId: client.id, isMatter: true });
    expect(res.status).toBe(422);
  });
});

describe('a matter’s figures and link', () => {
  it('shows the fixed fee, what came in, what is left and the expenses, a dash where there is no fee', async () => {
    const { h, firm, made, get } = await setup();
    const client = await made('/v1/customers', { name: 'Haddad', externalReference: ref() }, keyOf(firm));
    const matter = await made('/v1/projects', { name: 'Lease', customerId: client.id, isMatter: true });
    // The fee is Malafat's to set.
    const fee = { projectId: matter.id, amount: '1000.00', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: '2026-12-01', paymentTerms: 'EOM', installments: [{ label: 'Fee', amount: '1000.00', trigger: { type: 'IMMEDIATE' }, dueDate: '2026-12-31' }] };
    const preview = await read(await h.app.request('/v1/agreements/preview', json(fee, keyOf(firm))));
    await made('/v1/agreements', { ...fee, previewToken: preview.previewToken }, keyOf(firm));
    await made('/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', customerId: client.id, projectId: matter.id, occurredOn: h.now().toISOString().slice(0, 10), method: 'CASH' });
    await made('/v1/expenses', { occurredOn: '2026-12-05', amount: '40.00', currency: 'ILS', projectId: matter.id });
    const bare = await made('/v1/projects', { name: 'Advice', customerId: client.id, isMatter: true });
    await made('/v1/expenses', { occurredOn: '2026-12-05', amount: '5.00', currency: 'ILS', projectId: bare.id });
    const items = (await get('/v1/matters')).items as Array<{ id: string; byCurrency: unknown[] }>;
    expect(items.find((i) => i.id === matter.id)!.byCurrency).toEqual([{ currency: 'ILS', fee: { amount: '1000.00', monthly: false }, collected: '300.00', toCollect: '700.00', expenses: '40.00' }]);
    expect(items.find((i) => i.id === bare.id)!.byCurrency).toEqual([{ currency: 'ILS', fee: null, collected: '0.00', toCollect: null, expenses: '5.00' }]);
  });

  it('links to Malafat once Malafat sends its address, only for a matter it has, and Malafat names it', async () => {
    const { h, firm, as, made, get } = await setup();
    const client = await made('/v1/customers', { name: 'Haddad', externalReference: ref() }, keyOf(firm));
    const reference = ref();
    const linked = await made('/v1/projects', { name: 'M-1', customerId: client.id, currency: 'ILS', externalReference: reference }, keyOf(firm));
    const waiting = await made('/v1/projects', { name: 'Lease', customerId: client.id, isMatter: true });
    const put = (template: unknown, headers: Record<string, string>) => h.app.request('/v1/integration/matter-link', json({ template }, headers, 'PUT'));
    expect((await put('https://office.malafat.app/matters/{id}', as)).status).toBeGreaterThanOrEqual(401);
    expect((await put('http://office.malafat.app/matters/{id}', keyOf(firm))).status).toBe(422);
    expect((await put('https://office.malafat.app/matters/{id}', keyOf(firm))).status).toBe(200);
    const items = (await get('/v1/matters')).items as Array<{ id: string; url: string | null }>;
    expect(items.find((i) => i.id === linked.id)!.url).toBe(`https://office.malafat.app/matters/${reference.externalId}`);
    expect(items.find((i) => i.id === waiting.id)!.url).toBeNull();
    const rename = await h.app.request(`/v1/projects/${linked.id}`, json({ name: 'Other' }, { ...as, 'if-match': String(linked.version) }, 'PATCH'));
    expect(rename.status).toBe(409);
    expect((await read(rename)).error.details).toMatchObject({ reason: 'MATTER_IN_MALAFAT' });
    const own = await h.app.request(`/v1/projects/${waiting.id}`, json({ name: 'Lease 2' }, { ...as, 'if-match': String(waiting.version) }, 'PATCH'));
    expect(own.status, await own.clone().text()).toBe(200);
  });

  it('search groups matters apart from projects', async () => {
    const { made, post } = await setup();
    const client = await made('/v1/customers', { name: 'Haddad' });
    const matter = await made('/v1/projects', { name: 'Zeta lease', customerId: client.id, isMatter: true });
    const project = await made('/v1/projects', { name: 'Zeta move' });
    const found = await post('/v1/search', { q: 'Zeta' });
    expect(found.status, await found.clone().text()).toBe(200);
    const body = await read(found);
    const group = (kind: string) => JSON.stringify((body.groups as Array<{ kind: string }>).find((g) => g.kind === kind));
    expect(group('matters')).toContain(matter.id);
    expect(group('matters')).not.toContain(project.id);
    expect(group('projects')).toContain(project.id);
    expect(group('projects')).not.toContain(matter.id);
  });
});
