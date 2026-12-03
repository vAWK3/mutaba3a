import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-312 (firm-books §9, D2, DR4, DR10, O6): month close over the routes. Rana OWNER, Lina BOOKKEEPER, Omar SUBMITTER;
 * today is 2026-11-29, so October is the last month that has ended. The lock on both stores is store-contract-month-close.ts.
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
  const addExpense = async (p: Person, title: string, amount = '10.00', on = '2026-10-20') => {
    const res = await h.app.request('/v1/expenses', json({ occurredOn: on, amount, currency: 'ILS', title }, p.on(idem())));
    expect(res.status).toBe(201);
    return (await read(res)) as { id: string; version: number };
  };
  return { h, firm, rana, lina, omar, addExpense };
}



const close = (h: Harness, p: Person, month: string) => h.app.request('/v1/close', json({ month }, p.on()));
const reopen = (h: Harness, p: Person, month: string, reason: string) => h.app.request('/v1/close/reopen', json({ month, reason }, p.on()));
const errorOf = async (res: Response) => (await read(res)).error;

describe('month close (MUT-312)', () => {
  it('a bookkeeper closes the month that ended; /v1/me and GET /v1/close say so', async () => {
    const { h, firm, lina } = await setup();
    const before = await read(await h.app.request('/v1/close', { headers: lina.on() }));
    expect(before).toEqual({ closedThrough: null, next: '2026-10', lastEnded: '2026-10', pending: { count: 0, more: false, ids: [] } });
    const res = await close(h, lina, '2026-10');
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ closedThrough: '2026-10' });
    // The same close again answers the same.
    expect((await close(h, lina, '2026-10')).status).toBe(200);
    expect((await read(await h.app.request('/v1/close', { headers: lina.on() }))).next).toBeNull();
    const me = await read(await h.app.request('/v1/me', { headers: lina.me() }));
    expect(me.profiles.find((p: { id: string }) => p.id === firm.id).closedThroughMonth).toBe('2026-10');
  });

  it('refuses a month that has not ended, and a gap', async () => {
    const { h, rana } = await setup();
    expect(await errorOf(await close(h, rana, '2026-11'))).toMatchObject({ code: 'CONFLICT', details: { reason: 'NOT_ENDED' } });
    await close(h, rana, '2026-08');
    expect(await errorOf(await close(h, rana, '2026-10'))).toMatchObject({ code: 'CONFLICT', details: { reason: 'NOT_NEXT', closedThrough: '2026-08' } });
    expect((await close(h, rana, '2026-09')).status).toBe(200);
  });

  it('a submitter can’t close, read the close or reopen; a bookkeeper can’t reopen', async () => {
    const { h, rana, lina, omar } = await setup();
    expect(await errorOf(await close(h, omar, '2026-10'))).toMatchObject({ code: 'ROLE_NOT_PERMITTED', details: { domain: 'close' } });
    expect((await h.app.request('/v1/close', { headers: omar.on() })).status).toBe(403);
    await close(h, rana, '2026-10');
    expect(await errorOf(await reopen(h, lina, '2026-10', 'fix'))).toMatchObject({ code: 'ROLE_NOT_PERMITTED', details: { action: 'close:reopen' } });
  });

  it('a closed month refuses expense writes with PERIOD_CLOSED naming the month; reopening lets them through, audited', async () => {
    const { h, firm, rana, lina, addExpense } = await setup();
    const oct = await addExpense(lina, 'Court fee');
    await close(h, lina, '2026-10');
    const create = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-05', amount: '5.00', currency: 'ILS' }, lina.on(idem())));
    expect(create.status).toBe(409);
    expect(await errorOf(create)).toMatchObject({ code: 'PERIOD_CLOSED', details: { month: '2026-10', closedThrough: '2026-10' } });
    const patch = await h.app.request(`/v1/expenses/${oct.id}`, json({ title: 'x' }, lina.on({ 'if-match': `"${oct.version}"` }), 'PATCH'));
    expect((await errorOf(patch)).code).toBe('PERIOD_CLOSED');
    expect((await errorOf(await h.app.request(`/v1/expenses/${oct.id}`, { method: 'DELETE', headers: lina.on() }))).code).toBe('PERIOD_CLOSED');
    // Moving a November expense into October is refused too (the new date).
    const nov = await addExpense(lina, 'Taxi', '3.00', '2026-11-02');
    const into = await h.app.request(`/v1/expenses/${nov.id}`, json({ occurredOn: '2026-10-30' }, lina.on({ 'if-match': `"${nov.version}"` }), 'PATCH'));
    expect((await errorOf(into)).code).toBe('PERIOD_CLOSED');
    expect(await errorOf(await reopen(h, rana, '2026-10', ' '))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await read(await reopen(h, rana, '2026-10', 'Wrong date on a fee'))).toEqual({ closedThrough: '2026-09' });
    expect((await h.app.request(`/v1/expenses/${oct.id}`, json({ title: 'Court fee (fixed)' }, lina.on({ 'if-match': `"${oct.version}"` }), 'PATCH'))).status).toBe(200);
    const events = await h.store.audit.list(firm.id, {}, { limit: 100, cursor: null });
    expect(events.items.find((e) => e.action === 'period.reopened')).toMatchObject({ actorId: rana.userId, metadata: { month: '2026-10', reason: 'Wrong date on a fee' } });
  });

  it('a waiting expense blocks the close (DR10), and a decision in a closed month is refused (O6)', async () => {
    const { h, rana, lina, omar, addExpense } = await setup();
    await h.app.request('/v1/firm/approval', json({ requireApproval: true }, rana.on(), 'PUT'));
    const waiting = await addExpense(omar, 'Taxi');
    const view = await read(await h.app.request('/v1/close', { headers: lina.on() }));
    expect(view.pending).toEqual({ count: 1, more: false, ids: [waiting.id] });
    expect(await errorOf(await close(h, lina, '2026-10'))).toMatchObject({ code: 'CONFLICT', details: { reason: 'PENDING_EXPENSES', count: 1, ids: [waiting.id] } });
    // An approved firm closes; then the submitter's later late-dated waiting row can't be decided in the closed month.
    const approved = await h.app.request(`/v1/expenses/${waiting.id}/decision`, json({ decision: 'APPROVED' }, lina.on({ 'if-match': `"${waiting.version}"` })));
    expect(approved.status).toBe(200);
    expect((await close(h, lina, '2026-10')).status).toBe(200);
    const late = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-29', amount: '1.00', currency: 'ILS' }, omar.on(idem())));
    expect((await errorOf(late)).code).toBe('PERIOD_CLOSED');
  });
  it('a closed month refuses bill and bill-payment writes with PERIOD_CLOSED (MUT-800); reopening lets the reversal through', async () => {
    const { h, rana, lina } = await setup();
    const bill = (issueDate: string, title: string) => h.app.request('/v1/bills', json({ vendor: 'Al-Quds Stationery', currency: 'ILS', amount: '117.00', issueDate, dueDate: '2026-12-15', title }, lina.on(idem())));
    const pay = (billId: string, paidOn: string) => h.app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '50.00', paidOn, method: 'BANK', allocations: [{ billId, amount: '50.00' }] }, lina.on(idem())));
    const oct = (await read(await bill('2026-10-10', 'Paper'))) as { id: string; version: number };
    const nov = (await read(await bill('2026-11-03', 'Toner'))) as { id: string; version: number };
    const octPayment = (await read(await pay(oct.id, '2026-10-20'))) as { id: string };
    oct.version = ((await read(await h.app.request(`/v1/bills/${oct.id}`, { headers: lina.on() }))) as { version: number }).version;
    expect((await close(h, lina, '2026-10')).status).toBe(200);

    expect(await errorOf(await bill('2026-10-05', 'Late'))).toMatchObject({ code: 'PERIOD_CLOSED', details: { month: '2026-10', closedThrough: '2026-10' } });
    const edit = (id: string, version: number, body: object) => h.app.request(`/v1/bills/${id}`, json(body, lina.on({ 'if-match': `"${version}"` }), 'PATCH'));
    expect((await errorOf(await edit(oct.id, oct.version, { title: 'x' }))).code).toBe('PERIOD_CLOSED');
    expect((await errorOf(await edit(nov.id, nov.version, { issueDate: '2026-10-30' }))).code).toBe('PERIOD_CLOSED');
    expect((await errorOf(await h.app.request(`/v1/bills/${oct.id}`, { method: 'DELETE', headers: lina.on() }))).code).toBe('PERIOD_CLOSED');
    expect((await errorOf(await pay(nov.id, '2026-10-31'))).code).toBe('PERIOD_CLOSED');
    const reverse = () => h.app.request(`/v1/bill-payments/${octPayment.id}/reverse`, json({ reason: 'Wrong account' }, lina.on(idem())));
    expect((await errorOf(await reverse())).code).toBe('PERIOD_CLOSED');
    expect((await h.app.request(`/v1/bill-payments/${octPayment.id}`, { headers: lina.on() })).status).toBe(200);
    expect((await read(await h.app.request(`/v1/bill-payments/${octPayment.id}`, { headers: lina.on() }))).status).toBe('POSTED');

    expect((await edit(nov.id, nov.version, { title: 'Toner (Nov)' })).status).toBe(200);
    expect((await pay(nov.id, '2026-11-05')).status).toBe(201);
    expect((await reopen(h, rana, '2026-10', 'Wrong account')).status).toBe(200);
    expect((await reverse()).status).toBe(200);
  });
});
