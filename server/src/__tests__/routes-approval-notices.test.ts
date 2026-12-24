import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { spendsPush, DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { renderPush } from '../push/messages.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2525 (epic MUT-2509, ADR-767): approval notices. Rana OWNER, Lina BOOKKEEPER, Omar SUBMITTER on a firm that requires
 * approval; each with a phone.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
/** 11:00 in Jerusalem: not quiet. */
const NOW = new Date('2026-11-29T09:00:00Z');
const MINUTE = 60_000;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

async function setup(options: { approvalNotices?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const sender = new FakePushSender();
  let now = NOW;
  const app = createApp({
    store,
    push: createPushService({ store, sender, logger: pino({ level: 'silent' }) }),
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => now,
    businessHome: true,
    approvalNotices: options.approvalNotices ?? true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const firm = (await read(await app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };

  async function person(displayName: string) {
    const email = `p${++seq}@firm.ps`;
    const created = await provisionUser(app, { email, displayName, organizationId: firm.id, locale: 'en' });
    const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
    const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
    const base = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
    const on = (extra: Record<string, string> = {}) => ({ ...base, 'x-mutaba3a-profile': firm.id, ...extra });
    const userId = created.user.id as string;
    const phone = `${displayName.split(' ')[0]}-phone`;
    expect((await app.request('/v1/push-devices', json({ platform: 'ios', token: phone }, base))).status).toBeLessThan(300);
    return { userId, phone, me: (extra: Record<string, string> = {}) => ({ ...base, ...extra }), on };
  }
  const rana = await person('Rana Saleh');
  const lina = await person('Lina Odeh');
  const omar = await person('Omar Haddad');
  expect((await app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, admin, 'PATCH'))).status).toBe(200);
  expect((await app.request(`/admin/v1/organizations/${firm.id}/members/${omar.userId}/role`, json({ role: 'SUBMITTER' }, admin, 'PUT'))).status).toBe(200);
  expect((await app.request('/v1/firm/approval', json({ requireApproval: true }, rana.on(), 'PUT'))).status).toBe(200);
  type Person = typeof rana;

  const addExpense = async (p: Person, title = 'Taxi') => {
    const res = await app.request('/v1/expenses', json({ occurredOn: '2026-11-20', amount: '87.65', currency: 'ILS', title, vendor: 'Paz Station' }, p.on(idem())));
    expect(res.status).toBe(201);
    return (await read(res)) as { id: string; version: number };
  };
  const decide = async (p: Person, e: { id: string; version: number }, decision: string, reason?: string) => {
    const res = await app.request(`/v1/expenses/${e.id}/decision`, json({ decision, ...(reason ? { reason } : {}) }, p.on({ 'if-match': `"${e.version}"` })));
    expect(res.status).toBe(200);
    return (await read(res)) as { id: string; version: number };
  };
  const bell = async (p: Person, extra: Record<string, string> = {}) => (await read(await app.request('/v1/me/notifications', { headers: p.me(extra) }))).items as Loose[];
  const to = (p: Person) => sender.deliveries.filter((d) => d.token === p.phone);
  return { app, store, sender, firm, rana, lina, omar, addExpense, decide, bell, to, wait: (ms: number) => (now = new Date(now.getTime() + ms)), at: (iso: string) => (now = new Date(iso)) };
}

describe('approvers are told what waits (MUT-2525)', () => {
  it('owner and bookkeeper get one push and one bell row for the queue; the sender gets nothing; no amount or name', async () => {
    const t = await setup();
    await t.addExpense(t.omar);
    for (const approver of [t.rana, t.lina]) {
      expect(t.to(approver)).toHaveLength(1);
      expect(t.to(approver)[0]).toMatchObject({ body: '1 expense waits for approval', title: 'MTB3A', data: { kind: 'approvals_waiting', profileId: t.firm.id } });
      expect(await t.bell(approver)).toMatchObject([{ reminderKind: 'approvals_waiting', count: 1, read: false, target: { type: 'expense_queue', profileId: t.firm.id } }]);
    }
    expect(t.to(t.omar)).toEqual([]);
    expect(await t.bell(t.omar)).toEqual([]);
    const sent = JSON.stringify(t.sender.deliveries);
    for (const secret of ['87.65', '8765', 'Paz', 'Taxi', 'Omar']) expect(sent).not.toContain(secret);
  });

  it('ten in a minute are one row, the phone’s notification replaced with the new count; a later window is a second one', async () => {
    const t = await setup();
    for (let i = 0; i < 10; i++) {
      await t.addExpense(t.omar);
      t.wait(5_000);
    }
    const pushes = t.to(t.rana);
    expect(new Set(pushes.map((p) => p.collapseKey))).toEqual(new Set([pushes[0]!.collapseKey]));
    expect(pushes.at(-1)!.body).toBe('10 expenses wait for approval');
    expect(await t.bell(t.rana)).toMatchObject([{ count: 10, read: false }]);
    t.wait(20 * MINUTE);
    await t.addExpense(t.omar);
    expect((await t.bell(t.rana)).map((r) => r.count)).toEqual([11, 10]);
  });

  it('a read row that gets another expense is unread again', async () => {
    const t = await setup();
    await t.addExpense(t.omar);
    const [row] = await t.bell(t.rana);
    expect((await t.app.request(`/v1/me/notifications/${row.id}/read`, { method: 'POST', headers: t.rana.me() })).status).toBe(204);
    t.wait(MINUTE);
    await t.addExpense(t.omar);
    expect(await t.bell(t.rana)).toMatchObject([{ read: false, count: 2 }]);
  });

  it('an approver’s own expense says nothing to anyone (it needs no approval)', async () => {
    const t = await setup();
    await t.addExpense(t.rana);
    await t.addExpense(t.lina);
    expect(t.sender.deliveries).toEqual([]);
  });

  it('a sent-back expense saved again waits again and tells the approvers', async () => {
    const t = await setup();
    const e = await t.addExpense(t.omar);
    const rejected = await t.decide(t.lina, e, 'REJECTED', 'Unreadable');
    t.wait(20 * MINUTE);
    t.sender.deliveries.length = 0;
    const res = await t.app.request(`/v1/expenses/${e.id}`, json({ title: 'Clear photo' }, t.omar.on({ 'if-match': `"${rejected.version}"` }), 'PATCH'));
    expect(res.status).toBe(200);
    expect(t.to(t.rana).map((p) => p.data.kind)).toEqual(['approvals_waiting']);
  });

  it('once nothing waits, the queue row is gone', async () => {
    const t = await setup();
    const e = await t.addExpense(t.omar);
    await t.decide(t.lina, e, 'APPROVED');
    expect(await t.bell(t.rana)).toEqual([]);
  });
});

describe('the sender is told the decision (MUT-2525)', () => {
  it('five approvals are one; one sent back is its own, with the expense behind it', async () => {
    const t = await setup();
    const rows = [];
    for (let i = 0; i < 6; i++) rows.push(await t.addExpense(t.omar));
    t.sender.deliveries.length = 0;
    for (const e of rows.slice(0, 5)) {
      await t.decide(t.lina, e, 'APPROVED');
      t.wait(10_000);
    }
    expect(t.to(t.omar).at(-1)).toMatchObject({ body: '5 expenses approved', data: { kind: 'expense_decided', profileId: t.firm.id } });
    expect(t.to(t.omar).at(-1)!.data.expenseId).toBeUndefined();
    await t.decide(t.rana, rows[5]!, 'REJECTED', 'Private trip');
    expect(t.to(t.omar).at(-1)).toMatchObject({ body: 'Expense sent back', data: { expenseId: rows[5]!.id } });
    // MUT-2514: kinds collapse by default, so a sent-back one names its own key (ADR-767 d2).
    expect(t.to(t.omar).at(-1)!.collapseKey).toMatch(/^returned-/);
    expect(JSON.stringify(t.sender.deliveries)).not.toContain('Private');
    const bell = await t.bell(t.omar);
    expect(bell).toHaveLength(2);
    expect(bell).toMatchObject([
      { reminderKind: 'expense_decided', decision: 'REJECTED', count: 1, target: { type: 'expense', profileId: t.firm.id, expenseId: rows[5]!.id } },
      { reminderKind: 'expense_decided', decision: 'APPROVED', count: 5, target: { type: 'expense', profileId: t.firm.id } },
    ]);
    expect(bell[1].target.expenseId).toBeUndefined();
  });

  it('one approval opens that expense', async () => {
    const t = await setup();
    const e = await t.addExpense(t.omar);
    await t.decide(t.rana, e, 'APPROVED');
    expect(t.to(t.omar)[0]).toMatchObject({ body: 'Expense approved', data: { expenseId: e.id } });
    expect((await t.bell(t.omar))[0]).toMatchObject({ count: 1, target: { type: 'expense', expenseId: e.id } });
  });
});

describe('the rules a push passes (MUT-2525)', () => {
  it('a second notice on the same day still arrives, and neither is counted in the daily limit', async () => {
    const t = await setup();
    await t.addExpense(t.omar);
    t.wait(60 * MINUTE);
    await t.addExpense(t.omar);
    expect(t.to(t.rana)).toHaveLength(2);
    const rows = await t.store.moments.eventsOf(t.rana.userId, new Date(NOW.getTime() - MINUTE));
    expect(rows.filter((r) => r.momentId === 'push.approvals_waiting')).not.toEqual([]);
    expect(rows.filter((r) => spendsPush(r, DEFAULT_MOMENTS_BUDGET))).toEqual([]);
  });

  it('quiet hours send nothing; the bell has it', async () => {
    const t = await setup();
    t.at('2026-11-29T21:30:00Z');
    await t.addExpense(t.omar);
    expect(t.sender.deliveries).toEqual([]);
    expect(await t.bell(t.rana)).toHaveLength(1);
  });

  it('the person’s own switch silences the push', async () => {
    const t = await setup();
    const res = await t.app.request('/v1/me/mail-prefs', json({ category: 'teamNotices', on: false }, t.rana.me(), 'PUT'));
    expect(await read(res)).toEqual({ category: 'teamNotices', on: false });
    await t.addExpense(t.omar);
    expect(t.to(t.rana)).toEqual([]);
    expect(t.to(t.lina)).toHaveLength(1);
    expect((await read(await t.app.request('/v1/me/mail-prefs', { headers: t.lina.me() }))).teamNotices).toEqual({ on: true });
  });

  it('a phone that does not know the kinds gets neither the rows nor the dot', async () => {
    const t = await setup();
    await t.addExpense(t.omar);
    const oldPhone = { 'x-app-platform': 'ios', 'x-app-build': '54' };
    const dot = async (extra: Record<string, string>) => (await read(await t.app.request('/v1/me', { headers: t.rana.me(extra) }))).notificationsUnread;
    expect(await t.bell(t.rana, oldPhone)).toEqual([]);
    expect(await dot(oldPhone)).toBe(false);
    const newPhone = { ...oldPhone, 'x-mutaba3a-notices': 'approvals' };
    expect(await t.bell(t.rana, newPhone)).toHaveLength(1);
    expect(await dot(newPhone)).toBe(true);
    expect(await dot({})).toBe(true);
  });

  it('words every count in ar, en and he', () => {
    const body = (kind: 'approvals_waiting' | 'expense_decided', locale: 'ar' | 'en' | 'he', count: number, returned = 0) => renderPush(kind, { count, returned }, locale).body;
    expect([1, 2, 3, 11].map((n) => body('approvals_waiting', 'ar', n))).toEqual(['مصروف بانتظار الاعتماد', 'مصروفان بانتظار الاعتماد', '3 مصروفات بانتظار الاعتماد', '11 مصروفًا بانتظار الاعتماد']);
    expect(body('approvals_waiting', 'he', 2)).toBe('2 הוצאות ממתינות לאישור');
    expect(body('expense_decided', 'ar', 1)).toBe('اعتُمد المصروف');
    expect(body('expense_decided', 'he', 1, 1)).toBe('ההוצאה הוחזרה לתיקון');
    expect(body('expense_decided', 'en', 3)).toBe('3 expenses approved');
  });
});

describe('who approves, and the flag (MUT-2525)', () => {
  it('a submitter reads the approvers by name, and nothing else', async () => {
    const t = await setup();
    const res = await t.app.request('/v1/firm/approvers', { headers: t.omar.on() });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ items: [{ name: 'Lina Odeh' }, { name: 'Rana Saleh' }] });
  });

  it('off: no push, no row, no route, no switch', async () => {
    const t = await setup({ approvalNotices: false });
    const e = await t.addExpense(t.omar);
    await t.decide(t.rana, e, 'APPROVED');
    expect(t.sender.deliveries).toEqual([]);
    expect(await t.bell(t.omar)).toEqual([]);
    expect((await t.app.request('/v1/firm/approvers', { headers: t.omar.on() })).status).toBe(404);
    expect((await read(await t.app.request('/v1/me/mail-prefs', { headers: t.omar.me() }))).teamNotices).toBeUndefined();
    expect((await read(await t.app.request('/v1/me', { headers: t.omar.me() }))).user.features).not.toContain('approval_notices');
  });
});
