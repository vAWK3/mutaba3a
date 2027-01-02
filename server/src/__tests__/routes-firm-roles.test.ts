import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-305 (ADR-099 decision 2; `.claude/designs/mut-305-firm-roles.md`): on a firm, the member's role narrows every
 * session domain (firm-books.md §4.2). The role refusal table (firm-books-tests.md row 17) over the routes that exist
 * today, the own-rows rule, the cross-profile feed, records export, members, /v1/me, and the operator's role change.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-11-29T09:00:00Z');

function harness() {
  const store = new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

async function person(h: Harness, organizationId: string, displayName: string) {
  const email = `p${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName, organizationId, locale: 'en' });
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const base = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  const on = (extra: Record<string, string> = {}) => ({ ...base, 'x-mutaba3a-profile': organizationId, ...extra });
  return { userId: created.user.id as string, personalId: created.personalProfile.id as string, me: (extra: Record<string, string> = {}) => ({ ...base, ...extra }), on };
}
type Person = Awaited<ReturnType<typeof person>>;

const putRole = (h: Harness, organizationId: string, userId: string, role: string) =>
  h.app.request(`/admin/v1/organizations/${organizationId}/members/${userId}/role`, json({ role }, admin, 'PUT'));

/** An operator firm with firm features on: Rana OWNER, Lina BOOKKEEPER, Omar SUBMITTER. */
async function setup() {
  const h = harness();
  const firm = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const rana = await person(h, firm.id, 'Rana Saleh');
  const lina = await person(h, firm.id, 'Lina Odeh');
  const omar = await person(h, firm.id, 'Omar Haddad');
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, admin, 'PATCH'))).status).toBe(200);
  expect((await putRole(h, firm.id, omar.userId, 'SUBMITTER')).status).toBe(200);
  const addExpense = async (p: Person, title: string, amount = '10.00') => {
    const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-20', amount, currency: 'ILS', title }, p.on(idem())));
    expect(res.status).toBe(201);
    return (await read(res)) as { id: string; version: number };
  };
  return { h, firm, rana, lina, omar, addExpense };
}

const expectRole = async (res: Response, details: Record<string, unknown>) => {
  expect(res.status).toBe(403);
  const body = await read(res);
  expect(body.error.code).toBe('ROLE_NOT_PERMITTED');
  expect(body.error.details).toMatchObject(details);
};

describe('a SUBMITTER (firm-books.md §4.2, D6, O7)', () => {
  it('records an expense, audited as themselves, and lists only their own', async () => {
    const { h, firm, rana, omar, addExpense } = await setup();
    await addExpense(rana, 'Court fee', '500.00');
    const mine = await addExpense(omar, 'Taxi', '7.00');
    const list = await read(await h.app.request('/v1/expenses', { headers: omar.on() }));
    expect(list.items.map((e: { id: string }) => e.id)).toEqual([mine.id]);
    const events = await h.store.audit.list(firm.id, {}, { limit: 50, cursor: null });
    expect(events.items.find((e) => e.action === 'expense.created' && e.entityId === mine.id)).toMatchObject({ actorType: 'USER', actorId: omar.userId });
  });

  it('can’t read, change or delete another person’s expense (404, as if absent), and can change their own', async () => {
    const { h, rana, omar, addExpense } = await setup();
    const hers = await addExpense(rana, 'Court fee');
    const mine = await addExpense(omar, 'Taxi');
    expect((await h.app.request(`/v1/expenses/${hers.id}`, { headers: omar.on() })).status).toBe(404);
    expect((await h.app.request(`/v1/expenses/${hers.id}`, json({ title: 'x' }, omar.on({ 'if-match': String(hers.version) }), 'PATCH'))).status).toBe(404);
    expect((await h.app.request(`/v1/expenses/${hers.id}`, { method: 'DELETE', headers: omar.on() })).status).toBe(404);
    expect((await h.app.request(`/v1/expenses/${hers.id}`, { headers: rana.on() })).status).toBe(200);
    expect((await h.app.request(`/v1/expenses/${mine.id}`, json({ title: 'Taxi to court' }, omar.on({ 'if-match': String(mine.version) }), 'PATCH'))).status).toBe(200);
    expect((await h.app.request(`/v1/expenses/${mine.id}`, { method: 'DELETE', headers: omar.on() })).status).toBe(204);
  });

  it('sees only their own expense total', async () => {
    const { h, rana, omar, addExpense } = await setup();
    await addExpense(rana, 'Court fee', '500.00');
    await addExpense(omar, 'Taxi', '7.00');
    const res = await h.app.request('/v1/summaries/expenses?from=2026-11-01&to=2026-11-30', { headers: omar.on() });
    expect(res.status).toBe(200);
    const ils = (await read(res)).currencies.find((c: { currency: string }) => c.currency === 'ILS');
    expect(ils).toMatchObject({ count: 1 });
  });

  it('adds, renames, archives and restores categories as a submitter, a bookkeeper and a partner (MUT-964)', async () => {
    const { h, rana, lina, omar } = await setup();
    expect((await h.app.request('/v1/expense-categories', { headers: omar.on() })).status).toBe(200);
    for (const [who, name] of [[omar, 'Mine'], [lina, 'Couriers'], [rana, 'Filing']] as const) {
      const created = await h.app.request('/v1/expense-categories', json({ name }, who.on(idem())));
      expect(created.status).toBe(201);
      const category = await read(created);
      const renamed = await h.app.request(`/v1/expense-categories/${category.id}`, json({ name: `${name} 2` }, who.on({ 'If-Match': `"${category.version}"` }), 'PATCH'));
      expect(renamed.status).toBe(200);
      const next = await read(renamed);
      const archived = await h.app.request(`/v1/expense-categories/${category.id}`, json({ archived: true }, who.on({ 'If-Match': `"${next.version}"` }), 'PATCH'));
      expect((await read(archived)).archived).toBe(true);
      const again = await read(await h.app.request('/v1/expense-categories?includeArchived=true', { headers: who.on() }));
      const row = again.items.find((c: { id: string }) => c.id === category.id);
      const restored = await h.app.request(`/v1/expense-categories/${category.id}`, json({ archived: false }, who.on({ 'If-Match': `"${row.version}"` }), 'PATCH'));
      expect((await read(restored)).archived).toBe(false);
    }
  });

  it('takes a template offer as a submitter (MUT-2136)', async () => {
    const { h, omar } = await setup();
    expect((await h.app.request('/v1/expense-categories/offers', { headers: omar.on() })).status).toBe(200);
    const applied = await h.app.request('/v1/expense-categories/offers/apply', json({ entries: ['feed'] }, omar.on(idem())));
    expect(applied.status).toBe(200);
    expect((await read(applied)).added).toHaveLength(1);
  });

  it('is refused client money, summaries and conversions with ROLE_NOT_PERMITTED, naming the domain and role', async () => {
    const { h, omar } = await setup();
    await expectRole(await h.app.request('/v1/payments', { headers: omar.on() }), { domain: 'payments', role: 'SUBMITTER' });
    await expectRole(await h.app.request('/v1/summaries/organization', { headers: omar.on() }), { domain: 'summaries', role: 'SUBMITTER' });
    await expectRole(await h.app.request('/v1/conversions', { headers: omar.on() }), { domain: 'conversions', role: 'SUBMITTER' });
    await expectRole(await h.app.request('/v1/income', json({ kind: 'received', occurredOn: '2026-11-20', amount: '10.00', currency: 'ILS' }, omar.on(idem()))), { domain: 'capture', role: 'SUBMITTER' });
    await expectRole(await h.app.request('/v1/members', { headers: omar.on() }), { domain: 'members', role: 'SUBMITTER' });
    await expectRole(await h.app.request('/v1/records-export', { headers: omar.on() }), { action: 'records-export', role: 'SUBMITTER' });
  });

  it('sees only their own expenses of the firm in the cross-profile feed, and everything on their own profile', async () => {
    const { h, rana, omar, addExpense } = await setup();
    const hers = await addExpense(rana, 'Court fee');
    const mine = await addExpense(omar, 'Taxi');
    const personal = await read(await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-21', amount: '3.00', currency: 'ILS', title: 'Coffee' }, { ...omar.me(idem()), 'x-mutaba3a-profile': omar.personalId })));
    const feed = await read(await h.app.request('/v1/entries', { headers: omar.me() }));
    const ids = feed.items.map((e: { kind: string; expense?: { id: string } }) => e.expense?.id ?? e.kind);
    expect(ids).toEqual(expect.arrayContaining([mine.id, personal.id]));
    expect(ids).not.toContain(hers.id);
  });

  it('GET /v1/me publishes the role’s access, from the same derivation', async () => {
    const { h, firm, omar } = await setup();
    const me = await read(await h.app.request('/v1/me', { headers: omar.me() }));
    const profile = me.profiles.find((p: { id: string }) => p.id === firm.id);
    expect(profile).toMatchObject({ firm: true, role: 'SUBMITTER' });
    expect(profile.access).toMatchObject({ expenses: 'read-write', customers: 'read', payments: 'none', summaries: 'none', conversions: 'none', capture: 'none', issuing: 'none' });
    // The phone builds its Received / Owed choices from `income`: a submitter records no income (MUT-305 portal+phone).
    expect(profile.income).toMatchObject({ received: false, owed: false });
  });
});

describe('a BOOKKEEPER', () => {
  it('sees every expense, manages tagging data, reads members and exports the firm (R6)', async () => {
    const { h, rana, lina, omar, addExpense } = await setup();
    await addExpense(rana, 'Court fee');
    await addExpense(omar, 'Taxi');
    expect((await read(await h.app.request('/v1/expenses', { headers: lina.on() }))).items).toHaveLength(2);
    expect((await h.app.request('/v1/expense-categories', json({ name: 'Couriers' }, lina.on(idem())))).status).toBe(201);
    expect((await h.app.request('/v1/members', { headers: lina.on() })).status).toBe(200);
    expect((await h.app.request('/v1/records-export', { headers: lina.on() })).status).toBe(200);
    const me = await read(await h.app.request('/v1/me', { headers: lina.me() }));
    expect(me.profiles.find((p: { role: string | null }) => p.role === 'BOOKKEEPER').income).toMatchObject({ received: true, owed: true });
    expect(me.profiles.find((p: { role: string | null }) => p.role === 'BOOKKEEPER').access).toMatchObject({ issuing: 'read-write', payments: 'read-write' });
  });
});

describe('an OWNER', () => {
  it('exports the firm and reads everything, as before MUT-305', async () => {
    const { h, rana, omar, addExpense } = await setup();
    await addExpense(omar, 'Taxi');
    expect((await h.app.request('/v1/records-export', { headers: rana.on() })).status).toBe(200);
    expect((await read(await h.app.request('/v1/expenses', { headers: rana.on() }))).items).toHaveLength(1);
    expect((await h.app.request('/v1/summaries/organization', { headers: rana.on() })).status).toBe(200);
  });
});

describe('a SUBMITTER keeps their role when team features go off (MUT-959 D6; overrides firm-books-tests.md row 19)', () => {
  it('still sees only their own expenses and can’t take the records file once firm features are off', async () => {
    const { h, firm, rana, omar, addExpense } = await setup();
    await addExpense(rana, 'Court fee');
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: false }, admin, 'PATCH'))).status).toBe(200);
    expect((await read(await h.app.request('/v1/expenses', { headers: omar.on() }))).items).toHaveLength(0);
    expect((await h.app.request('/v1/expense-categories', json({ name: 'Mine' }, omar.on(idem())))).status).toBe(201);
    expect((await h.app.request('/v1/records-export', { headers: omar.on() })).status).toBe(403);
  });
});

describe('PUT /admin/v1/organizations/{organizationId}/members/{userId}/role (R7)', () => {
  it('changes a role, audited membership.role_changed with from and to; the same role is a no-op', async () => {
    const { h, firm, lina } = await setup();
    const res = await putRole(h, firm.id, lina.userId, 'OWNER');
    expect(res.status).toBe(200);
    expect((await read(res)).membership).toMatchObject({ organizationId: firm.id, role: 'OWNER' });
    expect((await putRole(h, firm.id, lina.userId, 'OWNER')).status).toBe(200);
    const events = (await h.store.audit.list(firm.id, {}, { limit: 50, cursor: null })).items.filter((e) => e.action === 'membership.role_changed' && e.entityId === lina.userId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorType: 'ADMIN', metadata: { from: 'BOOKKEEPER', to: 'OWNER' } });
  });

  it('keeps the last OWNER (409 LAST_OWNER), still after the switch is turned off: an operator firm always has a team (MUT-960)', async () => {
    const { h, firm, rana } = await setup();
    const last = await putRole(h, firm.id, rana.userId, 'BOOKKEEPER');
    expect(last.status).toBe(409);
    expect((await read(last)).error.details).toMatchObject({ reason: 'LAST_OWNER' });
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: false }, admin, 'PATCH'))).status).toBe(200);
    const off = await putRole(h, firm.id, rana.userId, 'SUBMITTER');
    expect(off.status).toBe(409);
    expect((await read(off)).error.details).toMatchObject({ reason: 'LAST_OWNER' });
  });

  it('answers 404 for someone who isn’t a member, 422 for an unknown role, and needs the admin token', async () => {
    const { h, firm } = await setup();
    expect((await putRole(h, firm.id, '00000000-0000-4000-8000-000000000000', 'SUBMITTER')).status).toBe(404);
    expect((await putRole(h, firm.id, '00000000-0000-4000-8000-000000000000', 'PARTNER')).status).toBe(422);
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/00000000-0000-4000-8000-000000000000/role`, json({ role: 'OWNER' }, {}, 'PUT'))).status).toBe(401);
  });
});

/** MUT-801 (TD-391): the `bills` row of the role matrix (firm-books.md §4.2): OWNER and BOOKKEEPER read-write, SUBMITTER none. */
describe('bills and payables by role (MUT-801)', () => {
  const REFUSED: Array<[string, string, (p: Person) => RequestInit]> = [
    ['GET /v1/bills', '/v1/bills', (p) => ({ headers: p.on() })],
    ['POST /v1/bills', '/v1/bills', (p) => json({ vendorName: 'Supplier', currency: 'ILS', grossAmount: '10.00', issuedOn: '2026-11-20', dueOn: '2026-12-20' }, p.on(idem()))],
    ['GET /v1/bills/{id}', '/v1/bills/00000000-0000-4000-8000-000000000001', (p) => ({ headers: p.on() })],
    ['PATCH /v1/bills/{id}', '/v1/bills/00000000-0000-4000-8000-000000000001', (p) => json({ notes: 'x' }, { ...p.on(), 'if-match': '"1"' }, 'PATCH')],
    ['DELETE /v1/bills/{id}', '/v1/bills/00000000-0000-4000-8000-000000000001', (p) => ({ method: 'DELETE', headers: p.on() })],
    ['GET /v1/bill-payments', '/v1/bill-payments', (p) => ({ headers: p.on() })],
    ['POST /v1/bill-payments', '/v1/bill-payments', (p) => json({ vendorId: '00000000-0000-4000-8000-000000000002', currency: 'ILS', amount: '1.00', paidOn: '2026-11-20' }, p.on(idem()))],
    ['GET /v1/bill-payments/{id}', '/v1/bill-payments/00000000-0000-4000-8000-000000000003', (p) => ({ headers: p.on() })],
    ['POST /v1/bill-payments/{id}/reverse', '/v1/bill-payments/00000000-0000-4000-8000-000000000003/reverse', (p) => json({}, p.on(idem()))],
    ['GET /v1/summaries/payables', '/v1/summaries/payables', (p) => ({ headers: p.on() })],
  ];

  it.each(REFUSED)('refuses a SUBMITTER on %s with ROLE_NOT_PERMITTED, naming bills', async (_name, path, init) => {
    const { h, omar } = await setup();
    await expectRole(await h.app.request(path, init(omar)), { domain: 'bills', role: 'SUBMITTER' });
  });

  it('lets an OWNER and a BOOKKEEPER read bills and payables', async () => {
    const { h, rana, lina } = await setup();
    for (const person of [rana, lina]) {
      expect((await h.app.request('/v1/bills', { headers: person.on() })).status).toBe(200);
      expect((await h.app.request('/v1/bill-payments', { headers: person.on() })).status).toBe(200);
      expect((await h.app.request('/v1/summaries/payables', { headers: person.on() })).status).toBe(200);
    }
  });

  it('GET /v1/me shows access.bills: none for a submitter and read-write for a bookkeeper', async () => {
    const { h, firm, lina, omar } = await setup();
    const accessOf = async (p: Person) => (await read(await h.app.request('/v1/me', { headers: p.me() }))).profiles.find((x: { id: string }) => x.id === firm.id).access;
    expect(await accessOf(omar)).toMatchObject({ bills: 'none' });
    expect(await accessOf(lina)).toMatchObject({ bills: 'read-write' });
  });
});

describe('MUT-2551: the Suppliers list and Add supplier by role', () => {
  it('refuses a SUBMITTER both, and gives a BOOKKEEPER both', async () => {
    const { h, lina, omar } = await setup();
    await expectRole(await h.app.request('/v1/suppliers/overview', { headers: omar.on() }), { action: 'suppliers.overview', role: 'SUBMITTER' });
    await expectRole(await h.app.request('/v1/vendors', json({ name: 'Paz' }, omar.on(idem()))), { action: 'suppliers.create', role: 'SUBMITTER' });
    expect((await h.app.request('/v1/vendors', json({ name: 'Paz' }, lina.on(idem())))).status).toBe(201);
    expect((await h.app.request('/v1/suppliers/overview', { headers: lina.on() })).status).toBe(200);
  });
});

describe('MUT-2890: a supplier’s country, by role and by business', () => {
  const countryOf = async (h: Harness, as: Person, id: string) => (await read(await h.app.request(`/v1/vendors/${id}`, { headers: as.on() }))).country;

  it('refuses a SUBMITTER, and the country stays as it was', async () => {
    const { h, lina, omar } = await setup();
    const paz = await read(await h.app.request('/v1/vendors', json({ name: 'Paz' }, lina.on(idem()))));
    await expectRole(await h.app.request(`/v1/vendors/${paz.id}`, json({ country: 'CY' }, omar.on(), 'PATCH')), { action: 'suppliers.create', role: 'SUBMITTER' });
    expect(await countryOf(h, lina, paz.id)).toBeNull();
    expect((await h.app.request(`/v1/vendors/${paz.id}`, json({ country: 'CY' }, lina.on(), 'PATCH'))).status).toBe(200);
    expect(await countryOf(h, lina, paz.id)).toBe('CY');
  });

  it('answers 404 for another business’s supplier, and its country stays as it was', async () => {
    const { h, rana } = await setup();
    const other = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
    const sami = await person(h, other.id, 'Sami Nasser');
    const theirs = await read(await h.app.request('/v1/vendors', json({ name: 'Delek' }, sami.on(idem()))));
    const res = await h.app.request(`/v1/vendors/${theirs.id}`, json({ country: 'CY' }, rana.on(), 'PATCH'));
    expect(res.status).toBe(404);
    expect((await read(res)).error.code).toBe('NOT_FOUND');
    expect(await countryOf(h, sami, theirs.id)).toBeNull();
  });
});
