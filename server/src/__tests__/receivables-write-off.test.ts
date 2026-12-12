import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SCOPES } from '../auth/scopes.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { LedgerStore } from '../repositories/ports.js';
import { provisionUser } from './helpers/provision.js';

/** MUT-1662: Won't be paid, the Written off view, its undo, the reopen by a payment and the Reports line. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };

/** `wrap` lets one test hand the app a stubbed store while the assertions keep reading the real one. */
function harness(wrap: (store: MemoryLedgerStore) => LedgerStore = (s) => s, writeOff?: boolean) {
  const store = new MemoryLedgerStore();
  const clock = { now: new Date('2026-10-12T09:00:00Z') };
  const app = createApp({
    store: wrap(store),
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    ...(writeOff === undefined ? {} : { writeOff }),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, clock };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
let ik = 0;
const idem = () => ({ 'idempotency-key': `key-${++ik}-${Math.random().toString(36).slice(2, 8)}` });

async function orgs(h: Harness) {
  const p = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Personal ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const m = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const mKey = (await read(await h.app.request(`/admin/v1/organizations/${m.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, admin)))) as { secret: string; apiKey: { id: string } };
  await h.store.integrations.connect({ organizationId: m.id, provider: 'MALAFAT', externalTenantId: `tenant-${seq}`, displayName: 'Firm', connectedByApiKeyId: mKey.apiKey.id, at: h.clock.now });
  return { p, m };
}

async function person(h: Harness, organizationIds: string[]) {
  const [first, ...rest] = organizationIds;
  const email = `partner${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Nour Haddad', organizationId: first, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  for (const organizationId of rest) await h.app.request(`/admin/v1/users/${created.user.id}/memberships`, json({ organizationId }, admin));
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = (profile: string, extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN, ...extra });
  return Object.assign(as, { userId: created.user.id as string, personal: created.personalProfile.id as string });
}

async function owed(h: Harness, as: (p: string, e?: Record<string, string>) => Record<string, string>, profile: string, amount = '500.00') {
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Nadia' }, { ...as(profile), ...idem() })))) as { id: string };
  const created = await read(await h.app.request('/v1/income', json({ kind: 'owed', amount, currency: 'ILS', occurredOn: '2026-10-08', customerId: customer.id }, { ...as(profile), ...idem() })));
  return { customer, receivableId: created.id as string };
}

const rows = async (h: Harness, as: (p: string, e?: Record<string, string>) => Record<string, string>, profile: string, path: string) => read(await h.app.request(path, { headers: as(profile) }));

async function personalProfile(h: Harness) {
  const { p } = await orgs(h);
  const as = await person(h, [p.id]);
  return { profile: as.personal, as };
}

describe('MUT-1662 won\'t be paid', () => {
  it('writes off the unpaid rest: Owed and overdue drop it, the Written off view and the Reports line show it', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { receivableId } = await owed(h, as, profile, '500.00');
    const res = await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({ date: '2026-10-11', reason: 'Client closed' }, { ...as(profile), ...idem() }));
    expect(res.status).toBe(200);
    const done = await read(res);
    expect(done.taxInvoice).toBeNull();
    expect(done.receivable).toMatchObject({ outstanding: '0.00', status: 'PAID', paid: '0.00', writtenOff: { amount: '500.00', date: '2026-10-11', reason: 'Client closed' } });

    const open = await rows(h, as, profile, '/v1/receivables?status=OPEN');
    expect(open.items).toHaveLength(0);
    const summary = await rows(h, as, profile, '/v1/summaries/organization');
    const ils = summary.currencies.find((c: Loose) => c.currency === 'ILS');
    expect(!ils || ils.outstanding === '0.00').toBe(true);
    expect(!ils || ils.overdue === '0.00').toBe(true);

    const bucket = await rows(h, as, profile, '/v1/receivables/written-off');
    expect(bucket.currencies).toEqual([expect.objectContaining({ currency: 'ILS', total: '500.00', count: 1 })]);
    expect(bucket.items[0]).toMatchObject({ id: receivableId, amount: '500.00', date: '2026-10-11', reason: 'Client closed', taxInvoiceNumber: null });

    const activity = await rows(h, as, profile, '/v1/summaries/activity?from=2026-10-01&to=2026-10-31&bucket=day');
    expect(activity.writtenOff).toEqual([{ currency: 'ILS', amount: '500.00', count: 1 }]);
    // Not received money: the period's received figure never holds it.
    expect(activity.currencies.every((c: Loose) => c.received === '0.00')).toBe(true);
    const outside = await rows(h, as, profile, '/v1/summaries/activity?from=2026-09-01&to=2026-09-30&bucket=day');
    expect(outside.writtenOff).toBeUndefined();
  });

  it('writes off only the unpaid rest of a part-paid item', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { receivableId } = await owed(h, as, profile, '500.00');
    await h.app.request(`/v1/receivables/${receivableId}/settle`, json({ amount: '200.00' }, { ...as(profile), ...idem() }));
    const res = await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({}, { ...as(profile), ...idem() }));
    const done = await read(res);
    expect(done.receivable).toMatchObject({ paid: '200.00', outstanding: '0.00', writtenOff: { amount: '300.00' } });
    const bucket = await rows(h, as, profile, '/v1/receivables/written-off');
    expect(bucket.currencies[0]).toMatchObject({ total: '300.00', count: 1 });
  });

  it('refuses a future date, an item with nothing left, and an unknown item', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { receivableId } = await owed(h, as, profile, '80.00');
    const future = await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({ date: '2026-10-20' }, { ...as(profile), ...idem() }));
    expect(future.status).toBe(422);
    expect((await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({}, { ...as(profile), ...idem() }))).status).toBe(200);
    const again = await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({}, { ...as(profile), ...idem() }));
    expect(again.status).toBe(409);
    expect((await read(again)).error.details.reason).toBe('NOTHING_OUTSTANDING');
    const unknown = await h.app.request('/v1/receivables/00000000-0000-4000-8000-000000000001/write-off', json({}, { ...as(profile), ...idem() }));
    expect(unknown.status).toBe(404);
  });

  it('undo makes it owed again with its due date; a second undo is refused', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { receivableId } = await owed(h, as, profile, '500.00');
    await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({}, { ...as(profile), ...idem() }));
    const res = await h.app.request(`/v1/receivables/${receivableId}/undo-write-off`, json({}, { ...as(profile), ...idem() }));
    expect(res.status).toBe(200);
    const undone = await read(res);
    expect(undone.reopened).toBe('500.00');
    expect(undone.receivable).toMatchObject({ outstanding: '500.00', writtenOff: null });
    expect(['DUE', 'OVERDUE']).toContain(undone.receivable.status);
    expect((await rows(h, as, profile, '/v1/receivables?status=OPEN')).items).toHaveLength(1);
    expect((await rows(h, as, profile, '/v1/receivables/written-off')).items).toHaveLength(0);
    const again = await h.app.request(`/v1/receivables/${receivableId}/undo-write-off`, json({}, { ...as(profile), ...idem() }));
    expect(again.status).toBe(409);
  });

  it('a payment on a written-off item reopens only what it pays', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { receivableId } = await owed(h, as, profile, '500.00');
    await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({ reason: 'later paid' }, { ...as(profile), ...idem() }));
    const paid = await h.app.request(`/v1/receivables/${receivableId}/settle`, json({ amount: '120.00' }, { ...as(profile), ...idem() }));
    expect(paid.status).toBe(201);
    const after = (await read(paid)).receivable;
    expect(after).toMatchObject({ paid: '120.00', outstanding: '0.00', writtenOff: { amount: '380.00', reason: 'later paid' } });
    const bucket = await rows(h, as, profile, '/v1/receivables/written-off');
    expect(bucket.currencies[0]).toMatchObject({ total: '380.00' });
    const audit = (await h.store.audit.list(profile, { action: 'receivable.write_off_undone' }, { limit: 10, cursor: null })).items;
    expect(audit.map((e) => (e.metadata as Loose).source)).toEqual(['payment']);
  });

  it('a payment of everything reopens the whole write-off and settles the item', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { receivableId } = await owed(h, as, profile, '500.00');
    await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({}, { ...as(profile), ...idem() }));
    const paid = await h.app.request(`/v1/receivables/${receivableId}/settle`, json({}, { ...as(profile), ...idem() }));
    expect(paid.status).toBe(201);
    expect((await read(paid)).receivable).toMatchObject({ paid: '500.00', outstanding: '0.00', writtenOff: null, status: 'PAID' });
  });

  async function twoOwed(h: Harness, as: (p: string, e?: Record<string, string>) => Record<string, string>, profile: string) {
    const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Nadia' }, { ...as(profile), ...idem() })))) as { id: string };
    const make = async (amount: string) => (await read(await h.app.request('/v1/income', json({ kind: 'owed', amount, currency: 'ILS', occurredOn: '2026-10-08', customerId: customer.id }, { ...as(profile), ...idem() })))).id as string;
    return { customerId: customer.id, a: await make('500.00'), b: await make('300.00') };
  }

  it('the lump sum reopens each written-off entry by what its allocation pays', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { customerId, a, b } = await twoOwed(h, as, profile);
    for (const id of [a, b]) await h.app.request(`/v1/receivables/${id}/write-off`, json({ reason: 'closed' }, { ...as(profile), ...idem() }));
    const res = await h.app.request('/v1/receivables/settle', json({ customerId, currency: 'ILS', allocations: [{ receivableId: a, amount: '200.00' }, { receivableId: b, amount: '300.00' }] }, { ...as(profile), ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    const byId = new Map((await read(res)).receivables.map((r: Loose) => [r.id, r]));
    expect(byId.get(a)).toMatchObject({ paid: '200.00', outstanding: '0.00', writtenOff: { amount: '300.00', reason: 'closed' } });
    expect(byId.get(b)).toMatchObject({ paid: '300.00', outstanding: '0.00', writtenOff: null, status: 'PAID' });
    const audit = (await h.store.audit.list(profile, { action: 'receivable.write_off_undone' }, { limit: 10, cursor: null })).items;
    expect(audit.map((e) => (e.metadata as Loose).source)).toEqual(['payment', 'payment']);
  });

  it('a lump sum that is refused leaves the write-offs as they were', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { customerId, a, b } = await twoOwed(h, as, profile);
    for (const id of [a, b]) await h.app.request(`/v1/receivables/${id}/write-off`, json({}, { ...as(profile), ...idem() }));
    // The second entry is asked for more than it ever held: the first, already reopened, goes back.
    const res = await h.app.request('/v1/receivables/settle', json({ customerId, currency: 'ILS', allocations: [{ receivableId: a, amount: '100.00' }, { receivableId: b, amount: '999.00' }] }, { ...as(profile), ...idem() }));
    expect(res.status).toBe(422);
    const bucket = await rows(h, as, profile, '/v1/receivables/written-off');
    expect(bucket.currencies[0]).toMatchObject({ total: '800.00', count: 2 });
    expect((await rows(h, as, profile, '/v1/receivables?status=OPEN')).items).toHaveLength(0);
  });

  it('a payment of a past date that fails restores the single settle write-off', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { receivableId } = await owed(h, as, profile, '500.00');
    await h.app.request(`/v1/receivables/${receivableId}/write-off`, json({ reason: 'kept' }, { ...as(profile), ...idem() }));
    const bad = await h.app.request(`/v1/receivables/${receivableId}/settle`, json({ amount: '100.00', paidAt: '2026-12-31' }, { ...as(profile), ...idem() }));
    expect(bad.status).toBe(422);
    const bucket = await rows(h, as, profile, '/v1/receivables/written-off');
    expect(bucket.items[0]).toMatchObject({ id: receivableId, amount: '500.00', reason: 'kept' });
  });

  it('the Written off routes answer 404 and /v1/me drops write_off while WRITE_OFF is off', async () => {
    const on = harness();
    const { profile: p1, as: as1 } = await personalProfile(on);
    expect((await read(await on.app.request('/v1/me', { headers: as1(p1) }))).user.features).toContain('write_off');

    const off = harness((s) => s, false);
    const { profile, as } = await personalProfile(off);
    const { receivableId } = await owed(off, as, profile, '50.00');
    expect((await off.app.request('/v1/receivables/written-off', { headers: as(profile) })).status).toBe(404);
    expect((await off.app.request(`/v1/receivables/${receivableId}/write-off`, json({}, { ...as(profile), ...idem() }))).status).toBe(404);
    expect((await off.app.request(`/v1/receivables/${receivableId}/undo-write-off`, json({}, { ...as(profile), ...idem() }))).status).toBe(404);
    expect((await read(await off.app.request('/v1/me', { headers: as(profile) }))).user.features).not.toContain('write_off');
  });

  it('the item detail names the tax invoice number (null without one)', async () => {
    const h = harness();
    const { profile, as } = await personalProfile(h);
    const { receivableId } = await owed(h, as, profile, '50.00');
    expect((await rows(h, as, profile, `/v1/receivables/${receivableId}`)).taxInvoiceNumber).toBeNull();
  });
});
