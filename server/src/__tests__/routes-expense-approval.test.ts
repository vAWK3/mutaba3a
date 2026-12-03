import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-307 (firm-books §5, ADR-099): expense approval. Rana OWNER, Lina BOOKKEEPER, Omar SUBMITTER on a firm.
 * The summary exclusion on both stores is in store-contract-expense-approval.ts; this file proves the routes.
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


const RANGE = '?from=2026-11-01&to=2026-11-30';
async function spent(h: Harness, p: Person): Promise<string | null> {
  const res = await h.app.request(`/v1/summaries/expenses${RANGE}`, { headers: p.on() });
  expect(res.status).toBe(200);
  const body = await read(res);
  return body.currencies.find((b: { currency: string }) => b.currency === 'ILS')?.total ?? null;
}
const setApproval = (h: Harness, p: Person, on: boolean) => h.app.request('/v1/firm/approval', json({ requireApproval: on }, p.on(), 'PUT'));
const decide = (h: Harness, p: Person, e: { id: string; version: number }, decision: string, reason?: string) =>
  h.app.request(`/v1/expenses/${e.id}/decision`, json({ decision, ...(reason !== undefined ? { reason } : {}) }, p.on({ 'if-match': `"${e.version}"` })));

describe('expense approval (MUT-307)', () => {
  it('with the setting off, a submitter’s expense is approved and counts, as before (AC1)', async () => {
    const { h, rana, omar, addExpense } = await setup();
    const e = await addExpense(omar, 'Taxi', '7.00');
    expect((await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: omar.on() }))).approval).toBe('APPROVED');
    expect(await spent(h, rana)).toBe('7.00');
  });

  it('only an OWNER turns it on; /v1/me says so; a bookkeeper and a submitter are refused', async () => {
    const { h, firm, rana, lina, omar } = await setup();
    expect((await setApproval(h, lina, true)).status).toBe(403);
    expect((await setApproval(h, omar, true)).status).toBe(403);
    const res = await setApproval(h, rana, true);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ requireApproval: true });
    const me = await read(await h.app.request('/v1/me', { headers: lina.me() }));
    expect(me.profiles.find((p: { id: string }) => p.id === firm.id).requireApproval).toBe(true);
    const events = await h.store.audit.list(firm.id, {}, { limit: 50, cursor: null });
    expect(events.items.filter((e) => e.action === 'firm.approval_changed')).toHaveLength(1);
    // The same body again writes nothing.
    expect((await setApproval(h, rana, true)).status).toBe(200);
    expect((await h.store.audit.list(firm.id, {}, { limit: 50, cursor: null })).items.filter((e) => e.action === 'firm.approval_changed')).toHaveLength(1);
  });

  it('with it on, a submitter’s expense waits and is left out of totals until approved (AC2)', async () => {
    const { h, rana, lina, omar, addExpense } = await setup();
    await setApproval(h, rana, true);
    await addExpense(rana, 'Rent', '100.00');
    const e = await addExpense(omar, 'Taxi', '7.00');
    const row = await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: omar.on() }));
    expect(row).toMatchObject({ approval: 'PENDING', rejectionReason: null, decidedAt: null });
    expect(await spent(h, rana)).toBe('100.00');
    const queue = await read(await h.app.request('/v1/expenses?approval=PENDING', { headers: lina.on() }));
    expect(queue.items.map((x: { id: string }) => x.id)).toEqual([e.id]);
    // Lists show every state.
    expect((await read(await h.app.request('/v1/expenses', { headers: rana.on() }))).items).toHaveLength(2);
    const approved = await decide(h, lina, e, 'APPROVED');
    expect(approved.status).toBe(200);
    expect(await read(approved)).toMatchObject({ approval: 'APPROVED', rejectionReason: null });
    expect(await spent(h, rana)).toBe('107.00');
  });

  it('a rejection needs a reason, stays with the submitter, and an edit resubmits it (DR9)', async () => {
    const { h, firm, rana, lina, omar, addExpense } = await setup();
    await setApproval(h, rana, true);
    const e = await addExpense(omar, 'Stationery', '48.00');
    const noReason = await decide(h, lina, e, 'REJECTED', '  ');
    expect(noReason.status).toBe(422);
    expect((await read(noReason)).error.details).toMatchObject({ reason: 'REASON_REQUIRED' });
    const rejected = await read(await decide(h, lina, e, 'REJECTED', 'Receipt unreadable'));
    expect(rejected).toMatchObject({ approval: 'REJECTED', rejectionReason: 'Receipt unreadable' });
    expect(await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: omar.on() }))).toMatchObject({ approval: 'REJECTED', rejectionReason: 'Receipt unreadable' });
    expect(await spent(h, rana)).toBeNull();
    const resubmit = await h.app.request(`/v1/expenses/${e.id}`, json({ title: 'Stationery (clear photo)' }, omar.on({ 'if-match': `"${rejected.version}"` }), 'PATCH'));
    expect(resubmit.status).toBe(200);
    expect(await read(resubmit)).toMatchObject({ approval: 'PENDING', rejectionReason: null, decidedAt: null });
    const events = await h.store.audit.list(firm.id, {}, { limit: 50, cursor: null });
    expect(events.items.find((x) => x.action === 'expense.rejected' && x.entityId === e.id)).toMatchObject({ actorType: 'USER', actorId: lina.userId });
  });

  it('a submitter can’t decide, and can’t change or delete an approved row while approval is on; a waiting one they can delete', async () => {
    const { h, rana, lina, omar, addExpense } = await setup();
    await setApproval(h, rana, true);
    const e = await addExpense(omar, 'Taxi');
    const own = await decide(h, omar, e, 'APPROVED');
    expect(own.status).toBe(403);
    expect((await read(own)).error).toMatchObject({ code: 'ROLE_NOT_PERMITTED', details: { action: 'expenses:approve', role: 'SUBMITTER' } });
    const approved = await read(await decide(h, lina, e, 'APPROVED'));
    const edit = await h.app.request(`/v1/expenses/${e.id}`, json({ title: 'x' }, omar.on({ 'if-match': `"${approved.version}"` }), 'PATCH'));
    expect(edit.status).toBe(403);
    expect((await h.app.request(`/v1/expenses/${e.id}`, { method: 'DELETE', headers: omar.on() })).status).toBe(403);
    const waiting = await addExpense(omar, 'Parking');
    expect((await h.app.request(`/v1/expenses/${waiting.id}`, { method: 'DELETE', headers: omar.on() })).status).toBe(204);
  });

  it('a decided row is not decided again; a stale If-Match is a 409', async () => {
    const { h, rana, lina, omar, addExpense } = await setup();
    await setApproval(h, rana, true);
    const e = await addExpense(omar, 'Taxi');
    const first = await read(await decide(h, lina, e, 'APPROVED'));
    const stale = await decide(h, rana, e, 'REJECTED', 'no');
    expect(stale.status).toBe(409);
    expect((await read(stale)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'VERSION_MISMATCH' } });
    const again = await decide(h, rana, first, 'REJECTED', 'no');
    expect(again.status).toBe(409);
    expect((await read(again)).error.details).toMatchObject({ reason: 'NOT_PENDING' });
  });

  it('turning it off leaves waiting rows waiting until decided (AC3), and new rows are approved', async () => {
    const { h, rana, lina, omar, addExpense } = await setup();
    await setApproval(h, rana, true);
    const waiting = await addExpense(omar, 'Taxi', '7.00');
    await setApproval(h, rana, false);
    expect((await read(await h.app.request(`/v1/expenses/${waiting.id}`, { headers: omar.on() }))).approval).toBe('PENDING');
    const later = await addExpense(omar, 'Bus', '3.00');
    expect((await read(await h.app.request(`/v1/expenses/${later.id}`, { headers: omar.on() }))).approval).toBe('APPROVED');
    expect(await spent(h, rana)).toBe('3.00');
    expect((await decide(h, lina, waiting, 'APPROVED')).status).toBe(200);
    expect(await spent(h, rana)).toBe('10.00');
  });

  it('owners and bookkeepers record approved expenses with approval on', async () => {
    const { h, rana, lina, addExpense } = await setup();
    await setApproval(h, rana, true);
    for (const p of [rana, lina]) {
      const e = await addExpense(p, 'Court fee');
      expect((await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: p.on() }))).approval).toBe('APPROVED');
    }
  });

  it('a profile without team features has no approval', async () => {
    const { h, rana } = await setup();
    const res = await h.app.request('/v1/firm/approval', json({ requireApproval: true }, rana.me({ 'x-mutaba3a-profile': rana.personalId }), 'PUT'));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'NOT_FIRM' });
  });
});
