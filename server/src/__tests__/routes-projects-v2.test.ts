import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SCOPES } from '../auth/scopes.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/** MUT-1456 (ADR-475): projects with no customer, figures per currency, entries in bulk, groups → projects. One test per acceptance criterion. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `p-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

async function setup(opts: { projectsV2?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const clock = { now: new Date('2026-12-08T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
    ...(opts.projectsV2 === false ? {} : { projectsV2: true }),
  });
  const org = await read(await app.request('/admin/v1/organizations', json({ name: `Studio ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
  const key = await read(await app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, admin)));
  const keyAuth = { authorization: `Bearer ${key.secret}` };
  const email = `proj${++seq}@studio.ps`;
  const created = await provisionUser(app, { email, displayName: 'Nour Haddad', organizationId: org.id });
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = (extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': org.id as string, ...SAME_ORIGIN, ...extra });

  const post = (path: string, body: unknown) => app.request(path, json(body, as(idem())));
  const customer = async (name = 'Orbit Labs') => read(await post('/v1/customers', { name }));
  const project = (body: Record<string, unknown>) => post('/v1/projects', { name: 'Jordan trip', ...body });
  const newProject = async (body: Record<string, unknown> = {}) => {
    const r = await project(body);
    expect(r.status).toBe(201);
    return read(r);
  };
  const expense = async (body: Record<string, unknown> = {}) => read(await post('/v1/expenses', { occurredOn: '2026-12-05', amount: '10.000', currency: 'JOD', ...body }));
  const income = (body: Record<string, unknown>) => post('/v1/income', { amount: '250.00', currency: 'ILS', occurredOn: '2026-12-05', ...body });
  const entries = (projectId: string, body: unknown, method = 'POST') => app.request(`/v1/projects/${projectId}/entries`, json(body, as(), method));
  return { app, store, org, keyAuth, as, post, customer, project, newProject, expense, income, entries, userId: created.user.id as string };
}

describe('AC1: POST /v1/projects without a customer', () => {
  it('creates a project with no customer and no currency, with dates and notes', async () => {
    const t = await setup();
    const p = await t.newProject({ startOn: '2026-12-01', endOn: '2026-12-10', notes: 'Amman' });
    expect(p).toMatchObject({ customerId: null, currency: null, name: 'Jordan trip', startOn: '2026-12-01', endOn: '2026-12-10', notes: 'Amman', status: 'ACTIVE', version: 1 });
  });

  it('still needs a customer and a currency from the API key (Malafat)', async () => {
    const t = await setup();
    const noCustomer = await t.app.request('/v1/projects', json({ name: 'Matter', currency: 'ILS' }, { ...t.keyAuth, ...idem() }));
    expect(noCustomer.status).toBe(422);
    expect((await read(noCustomer)).error.details).toMatchObject({ reason: 'CUSTOMER_REQUIRED' });
    const c = await t.customer();
    const noCurrency = await t.app.request('/v1/projects', json({ name: 'Matter', customerId: c.id }, { ...t.keyAuth, ...idem() }));
    expect((await read(noCurrency)).error.details).toMatchObject({ reason: 'CURRENCY_REQUIRED' });
  });
});

describe('AC2: fees need a project with a customer and a currency', () => {
  it('refuses a fee proposal on a project with no customer, or a customer and no currency', async () => {
    const t = await setup();
    const trip = await t.newProject();
    const c = await t.customer();
    const unpriced = await t.newProject({ name: 'Website', customerId: c.id });
    for (const p of [trip, unpriced]) {
      const res = await t.app.request('/v1/fee-proposals', json({ projectId: p.id, amount: '1000.00' }, { ...t.keyAuth, ...idem() }));
      expect(res.status).toBe(422);
      expect((await read(res)).error.details).toMatchObject({ reason: 'PROJECT_NEEDS_CUSTOMER' });
    }
  });
});

describe('AC3: optional dates', () => {
  it('refuses an end before the start, on create and on a PATCH of one date', async () => {
    const t = await setup();
    const bad = await t.project({ startOn: '2026-12-10', endOn: '2026-12-01' });
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details).toMatchObject({ reason: 'END_BEFORE_START' });
    const p = await t.newProject({ startOn: '2026-12-10' });
    const patch = await t.app.request(`/v1/projects/${p.id}`, json({ endOn: '2026-12-01' }, t.as({ 'if-match': '"1"' }), 'PATCH'));
    expect(patch.status).toBe(422);
    const ok = await t.app.request(`/v1/projects/${p.id}`, json({ endOn: '2026-12-12', notes: 'n', name: 'Amman trip' }, t.as({ 'if-match': '"1"' }), 'PATCH'));
    expect(ok.status).toBe(200);
    expect(await read(ok)).toMatchObject({ name: 'Amman trip', startOn: '2026-12-10', endOn: '2026-12-12', notes: 'n', version: 2 });
  });
});

describe('AC4: names and the cap', () => {
  it('keeps names unique per customer (and among no-customer projects), case-insensitive', async () => {
    const t = await setup();
    await t.newProject();
    const taken = await t.project({ name: 'JORDAN TRIP' });
    expect(taken.status).toBe(409);
    expect((await read(taken)).error.details).toMatchObject({ reason: 'PROJECT_NAME_TAKEN' });
    const orbit = await t.customer('Orbit');
    const nadia = await t.customer('Nadia');
    await t.newProject({ name: 'Website', customerId: orbit.id });
    await t.newProject({ name: 'Website', customerId: nadia.id });
    expect((await t.project({ name: 'website', customerId: orbit.id })).status).toBe(409);
  });

  it('holds 200 active no-customer projects; matters are not counted', async () => {
    const t = await setup();
    for (let i = 0; i < 200; i += 1) await t.store.projects.create({ organizationId: t.org.id, customerId: null, name: `Trip ${i}`, currency: null }, new Date());
    const c = await t.customer();
    await t.newProject({ name: 'Matter', customerId: c.id, currency: 'ILS' });
    const over = await t.project({ name: 'One more' });
    expect(over.status).toBe(409);
    expect((await read(over)).error.details).toMatchObject({ reason: 'PROJECT_CAP', max: 200 });
  });
});

describe('AC5: GET /v1/summaries/projects/{id} byCurrency', () => {
  it('gives each currency its own block, never summed; income null where a currency has no income; old fields stay', async () => {
    const t = await setup();
    const trip = await t.newProject();
    await t.expense({ projectId: trip.id, amount: '40.000', currency: 'JOD' });
    await t.expense({ projectId: trip.id, amount: '100.00', currency: 'ILS' });
    expect((await t.income({ kind: 'received', projectId: trip.id, amount: '250.00' })).status).toBe(201);
    const res = await t.app.request(`/v1/summaries/projects/${trip.id}`, { headers: t.as() });
    expect(res.status).toBe(200);
    const s = await read(res);
    expect(s.byCurrency).toEqual([
      { currency: 'ILS', income: '250.00', expenses: '100.00', left: '150.00', owed: '0.00' },
      { currency: 'JOD', income: null, expenses: '40.000', left: null, owed: '0.000' },
    ]);
    // ADR-218's single-currency wire, for Malafat and phone builds before projects: the profile's currency here.
    expect(s).toMatchObject({ projectId: trip.id, currency: 'ILS', kind: 'NONE', posted: '0.00', paid: '0.00', status: 'NONE', proposal: null, contingency: null });
  });

  it('counts a matter\'s Owed as billed income and its outstanding part as owed, in its own currency', async () => {
    const t = await setup();
    const c = await t.customer();
    const m = await t.newProject({ name: 'Website', customerId: c.id, currency: 'USD' });
    expect((await t.income({ kind: 'owed', projectId: m.id, amount: '300.00', currency: 'ILS' })).status).toBe(201);
    const s = await read(await t.app.request(`/v1/summaries/projects/${m.id}`, { headers: t.as() }));
    expect(s.byCurrency).toEqual([{ currency: 'ILS', income: '300.00', expenses: '0.00', left: '300.00', owed: '300.00' }]);
    expect(s.currency).toBe('USD');
    expect(s.posted).toBe('0.00');
  });
});

describe('AC6: POST/DELETE /v1/projects/{id}/entries', () => {
  it('adds expenses and a Received, answers what moved, and undoes', async () => {
    const t = await setup();
    const trip = await t.newProject();
    const other = await t.newProject({ name: 'Other' });
    const loose = await t.expense();
    const elsewhere = await t.expense({ projectId: other.id });
    const received = await read(await t.income({ kind: 'received' }));
    const added = await t.entries(trip.id, { expenseIds: [loose.id, elsewhere.id], paymentIds: [received.id] });
    expect(added.status).toBe(200);
    const body = await read(added);
    expect(body).toEqual({ added: 3, moved: [{ kind: 'expense', id: elsewhere.id, fromProjectId: other.id }] });
    const listed = await read(await t.app.request(`/v1/expenses?projectId=${trip.id}&limit=50`, { headers: t.as() }));
    expect(listed.items.map((e: Loose) => e.id).sort()).toEqual([loose.id, elsewhere.id].sort());
    const payments = await read(await t.app.request(`/v1/payments?projectId=${trip.id}`, { headers: t.as() }));
    expect(payments.items.map((p: Loose) => p.id)).toEqual([received.id]);
    // Undo: take the new ones off, put the moved one back.
    const removed = await t.entries(trip.id, { expenseIds: [loose.id], paymentIds: [received.id] }, 'DELETE');
    expect(await read(removed)).toEqual({ removed: 2 });
    expect((await t.entries(other.id, { expenseIds: [elsewhere.id] })).status).toBe(200);
    expect((await read(await t.app.request(`/v1/expenses?projectId=${trip.id}`, { headers: t.as() }))).items).toEqual([]);
  });

  it('refuses an Owed on a project with no customer, another customer\'s expense on a matter, unknown ids and an archived project', async () => {
    const t = await setup();
    const trip = await t.newProject();
    const orbit = await t.customer('Orbit');
    const nadia = await t.customer('Nadia');
    const matter = await t.newProject({ name: 'Website', customerId: orbit.id });
    const owed = await read(await t.income({ kind: 'owed', customerId: orbit.id }));
    const noCustomer = await t.entries(trip.id, { receivableIds: [owed.id] });
    expect(noCustomer.status).toBe(422);
    expect((await read(noCustomer)).error.details).toMatchObject({ reason: 'PROJECT_CUSTOMER_MISMATCH', kind: 'receivable' });
    expect((await t.entries(matter.id, { receivableIds: [owed.id] })).status).toBe(200);
    const nadias = await t.expense({ customerId: nadia.id });
    expect((await read(await t.entries(matter.id, { expenseIds: [nadias.id] }))).error.details).toMatchObject({ reason: 'PROJECT_CUSTOMER_MISMATCH' });
    // An expense with no customer takes the matter's.
    const plain = await t.expense();
    expect((await t.entries(matter.id, { expenseIds: [plain.id] })).status).toBe(200);
    expect(await read(await t.app.request(`/v1/expenses/${plain.id}`, { headers: t.as() }))).toMatchObject({ projectId: matter.id, customerId: orbit.id });
    const unknown = await t.entries(trip.id, { expenseIds: ['00000000-0000-4000-8000-000000000000'] });
    expect((await read(unknown)).error.details).toMatchObject({ reason: 'ENTRY_NOT_FOUND', kind: 'expense' });
    expect((await read(await t.entries(trip.id, {}))).error.details).toMatchObject({ reason: 'ENTRIES_REQUIRED' });
    await t.app.request(`/v1/projects/${trip.id}/archive`, { method: 'POST', headers: t.as(idem()) });
    expect((await read(await t.entries(trip.id, { expenseIds: [plain.id] }))).error.details).toMatchObject({ reason: 'PROJECT_ARCHIVED' });
  });
});

describe('Firm SUBMITTER and entries', () => {
  it('moves only their own expenses, only onto a project with no customer', async () => {
    const t = await setup();
    const trip = await t.newProject();
    const c = await t.customer();
    const matter = await t.newProject({ name: 'Website', customerId: c.id });
    const ownersExpense = await t.expense();
    const email = `omar${++seq}@studio.ps`;
    const omar = await provisionUser(t.app, { email, displayName: 'Omar', organizationId: t.org.id });
    expect((await t.app.request(`/admin/v1/organizations/${t.org.id}`, json({ firmEnabled: true, ownerUserIds: [t.userId] }, admin, 'PATCH'))).status).toBe(200);
    expect((await t.app.request(`/admin/v1/organizations/${t.org.id}/members/${omar.user.id}/role`, json({ role: 'SUBMITTER' }, admin, 'PUT'))).status).toBe(200);
    const res = await t.app.request('/v1/sessions', json({ email, password: omar.password }, SAME_ORIGIN));
    const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
    const asOmar = (extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': t.org.id as string, ...SAME_ORIGIN, ...extra });
    const own = await read(await t.app.request('/v1/expenses', json({ occurredOn: '2026-12-05', amount: '5.00', currency: 'ILS' }, asOmar(idem()))));
    const move = (projectId: string, ids: string[]) => t.app.request(`/v1/projects/${projectId}/entries`, json({ expenseIds: ids }, asOmar()));
    expect((await move(trip.id, [own.id])).status).toBe(200);
    expect((await move(matter.id, [own.id])).status).toBe(403);
    const others = await move(trip.id, [ownersExpense.id]);
    expect((await read(others)).error.details).toMatchObject({ reason: 'ENTRY_NOT_FOUND' });
  });
});

describe('AC7: DELETE /v1/projects/{id}', () => {
  it('deletes only an empty project', async () => {
    const t = await setup();
    const trip = await t.newProject();
    const e = await t.expense({ projectId: trip.id });
    const refused = await t.app.request(`/v1/projects/${trip.id}`, { method: 'DELETE', headers: t.as() });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'PROJECT_NOT_EMPTY', counts: { expenses: 1 } });
    await t.entries(trip.id, { expenseIds: [e.id] }, 'DELETE');
    expect((await t.app.request(`/v1/projects/${trip.id}`, { method: 'DELETE', headers: t.as() })).status).toBe(204);
    expect((await t.app.request(`/v1/projects/${trip.id}`, { headers: t.as() })).status).toBe(404);
  });

  it('archives and brings a project back', async () => {
    const t = await setup();
    const trip = await t.newProject();
    expect(await read(await t.app.request(`/v1/projects/${trip.id}/archive`, { method: 'POST', headers: t.as(idem()) }))).toMatchObject({ status: 'ARCHIVED' });
    expect(await read(await t.app.request(`/v1/projects/${trip.id}/unarchive`, { method: 'POST', headers: t.as(idem()) }))).toMatchObject({ status: 'ACTIVE', archivedAt: null });
  });
});

describe('AC8 and the list', () => {
  it('lists matters by default and every project with kind=all', async () => {
    const t = await setup();
    const trip = await t.newProject();
    const c = await t.customer();
    const m = await t.newProject({ name: 'Website', customerId: c.id, currency: 'ILS' });
    const ids = async (q: string) => (await read(await t.app.request(`/v1/projects${q}`, { headers: t.as() }))).items.map((p: Loose) => p.id).sort();
    expect(await ids('')).toEqual([m.id]);
    expect(await ids('?kind=all')).toEqual([trip.id, m.id].sort());
    expect(await ids('?kind=no-customer')).toEqual([trip.id]);
    // MUT-2612: Malafat's key reads matters only; a person's project with a customer is not one.
    const byKey = await read(await t.app.request('/v1/projects', { headers: t.keyAuth }));
    expect(byKey.items).toEqual([]);
  });
});

describe('Income on a project with no customer', () => {
  it('takes a Received with its own customer, and refuses an Owed', async () => {
    const t = await setup();
    const trip = await t.newProject();
    const c = await t.customer();
    const received = await t.income({ kind: 'received', projectId: trip.id, customerId: c.id });
    expect(received.status).toBe(201);
    expect(await read(received)).toMatchObject({ projectId: trip.id, customerId: c.id });
    const owed = await t.income({ kind: 'owed', projectId: trip.id, customerId: c.id });
    expect(owed.status).toBe(422);
    expect((await read(owed)).error.details).toMatchObject({ reason: 'PROJECT_CUSTOMER_MISMATCH' });
    // A person's own matter takes income in any currency (only a Malafat matter keeps its currency check, ADR-475).
    const m = await t.newProject({ name: 'Website', customerId: c.id, currency: 'USD' });
    expect((await t.income({ kind: 'received', projectId: m.id, currency: 'ILS' })).status).toBe(201);
  });
});

describe('AC10: PROJECTS_V2', () => {
  it('answers the group routes as before while off, and names nothing in /v1/me', async () => {
    const t = await setup({ projectsV2: false });
    expect((await t.app.request('/v1/expense-groups', { headers: t.as() })).status).toBe(200);
    expect((await read(await t.app.request('/v1/me', { headers: t.as() }))).user.features).not.toContain('projects_v2');
  });

  it('names projects_v2 in /v1/me while on', async () => {
    const t = await setup();
    expect((await read(await t.app.request('/v1/me', { headers: t.as() }))).user.features).toContain('projects_v2');
  });
});

/** MUT-2470: groups are events, beside projects. The group routes answer whatever PROJECTS_V2 says. */
describe('MUT-2470: events beside projects', () => {
  it.each([true, false])('answers list, create, get, mark and summary with no 410 (projectsV2 %s), and names expense_events', async (projectsV2) => {
    const t = await setup({ projectsV2 });
    const created = await t.post('/v1/expense-groups', { name: 'Trip to Istanbul', startOn: '2026-12-01', endOn: '2026-12-07' });
    expect(created.status).toBe(201);
    const event = await read(created);
    const e = await t.expense({ occurredOn: '2026-11-30' });
    const mark = await t.app.request(`/v1/expense-groups/${event.id}/expenses/${e.id}`, json({ mode: 'included' }, t.as(), 'PUT'));
    expect(mark.status).toBeLessThan(300);
    for (const path of ['/v1/expense-groups', `/v1/expense-groups/${event.id}`, `/v1/expense-groups/${event.id}/summary`]) {
      expect((await t.app.request(path, { headers: t.as() })).status).toBe(200);
    }
    expect((await read(await t.app.request(`/v1/expenses?groupId=${event.id}`, { headers: t.as() }))).items.map((x: Loose) => x.id)).toEqual([e.id]);
    expect((await read(await t.app.request('/v1/me', { headers: t.as() }))).user.features).toContain('expense_events');
  });

  it('lists and counts an expense on a project dated inside an event in both', async () => {
    const t = await setup();
    const event = await read(await t.post('/v1/expense-groups', { name: 'Fair', startOn: '2026-12-01', endOn: '2026-12-07' }));
    const trip = await t.newProject();
    const e = await t.expense({ occurredOn: '2026-12-05', projectId: trip.id });
    expect(e.projectId).toBe(trip.id);
    const ids = async (q: string) => (await read(await t.app.request(`/v1/expenses?${q}`, { headers: t.as() }))).items.map((x: Loose) => x.id);
    expect(await ids(`groupId=${event.id}`)).toEqual([e.id]);
    expect(await ids(`projectId=${trip.id}`)).toEqual([e.id]);
    const eventSummary = await read(await t.app.request(`/v1/expense-groups/${event.id}/summary`, { headers: t.as() }));
    expect(eventSummary.currencies).toEqual([expect.objectContaining({ currency: 'JOD', total: '10.000' })]);
    const projectSummary = await read(await t.app.request(`/v1/summaries/projects/${trip.id}`, { headers: t.as() }));
    expect(projectSummary.byCurrency).toEqual([expect.objectContaining({ currency: 'JOD', expenses: '10.000' })]);
  });
});

describe('PROJECTS_V2 off: projects act exactly as before', () => {
  it('lists no project without a customer after a switch back, to a person or to the API key', async () => {
    const t = await setup({ projectsV2: false });
    const c = await t.customer();
    const m = await t.newProject({ customerId: c.id, currency: 'ILS' });
    await t.store.projects.create({ organizationId: t.org.id, customerId: null, name: 'Jordan trip', currency: null }, new Date('2026-12-08T09:00:00Z'));
    const ids = async (headers: Record<string, string>) => (await read(await t.app.request('/v1/projects?kind=all', { headers }))).items.map((p: Loose) => p.id);
    expect(await ids(t.as())).toEqual([m.id]);
    // MUT-2612: the key lists matters only, and this profile's project is not one.
    expect(await ids(t.keyAuth)).toEqual([]);
  });

  it('needs a customer and a currency, keeps PATCH and archive for the key, hides the new routes and byCurrency', async () => {
    const t = await setup({ projectsV2: false });
    const noCustomer = await t.project({ currency: 'ILS' });
    expect(noCustomer.status).toBe(422);
    expect((await read(noCustomer)).error.details).toMatchObject({ reason: 'CUSTOMER_REQUIRED' });
    const c = await t.customer();
    expect((await read(await t.project({ customerId: c.id }))).error.details).toMatchObject({ reason: 'CURRENCY_REQUIRED' });
    const m = await t.newProject({ customerId: c.id, currency: 'ILS', startOn: '2026-12-01', notes: 'ignored' });
    expect(m).toMatchObject({ customerId: c.id, currency: 'ILS', startOn: null, notes: null });
    // No name check and no cap before projects: a second "Jordan trip" for the same customer is accepted, as before.
    expect((await t.project({ customerId: c.id, currency: 'ILS' })).status).toBe(201);
    const patch = await t.app.request(`/v1/projects/${m.id}`, json({ name: 'x' }, t.as({ 'if-match': '"1"' }), 'PATCH'));
    expect(patch.status).toBe(404);
    expect((await t.app.request(`/v1/projects/${m.id}/archive`, { method: 'POST', headers: t.as(idem()) })).status).toBe(404);
    const byKey = await t.app.request(`/v1/projects/${m.id}`, json({ name: 'Renamed' }, { ...t.keyAuth, 'if-match': '"1"' }, 'PATCH'));
    expect(byKey.status).toBe(200);
    const keyDates = await t.app.request(`/v1/projects/${m.id}`, json({ notes: 'n' }, { ...t.keyAuth, 'if-match': '"2"' }, 'PATCH'));
    expect(keyDates.status).toBe(422);
    expect((await t.app.request(`/v1/projects/${m.id}/unarchive`, { method: 'POST', headers: t.as(idem()) })).status).toBe(404);
    expect((await t.app.request(`/v1/projects/${m.id}`, { method: 'DELETE', headers: t.as() })).status).toBe(404);
    const e = await t.expense();
    expect((await t.entries(m.id, { expenseIds: [e.id] })).status).toBe(404);
    const summary = await read(await t.app.request(`/v1/summaries/projects/${m.id}`, { headers: t.as() }));
    expect(summary).not.toHaveProperty('byCurrency');
    expect(summary).toMatchObject({ projectId: m.id, currency: 'ILS', kind: 'NONE', posted: '0.00' });
  });

  it('never shows byCurrency to the API key, even while on (it counts expenses)', async () => {
    const t = await setup();
    const c = await t.customer();
    const m = await t.newProject({ customerId: c.id, currency: 'ILS' });
    expect(await read(await t.app.request(`/v1/summaries/projects/${m.id}`, { headers: t.keyAuth }))).not.toHaveProperty('byCurrency');
  });
});

