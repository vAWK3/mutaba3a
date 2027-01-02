import { describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1443 (epic MUT-1401, ADR-493): cheques received and paid with. One record per payment, one state machine, bounce
 * and return reverse the money, the bundle is one transaction, the flag hides it all, and the account number never
 * reaches a log or an audit row.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `cheque-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const ACCOUNT = '987654321';
const cheque = (over: Record<string, unknown> = {}) => ({ number: '000123', bankCode: '12', branch: '600', account: ACCOUNT, maturityOn: '2027-01-15', drawerName: 'Haddad Trading', ...over });

async function setup(options: { cheques?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const logs: string[] = [];
  const clock = { now: new Date('2026-12-08T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (line: string) => void logs.push(line) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    cheques: options.cheques ?? true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const firm = (await read(await app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const email = `cheques${++seq}@firm.ps`;
  const created = await provisionUser(app, { email, displayName: 'Rana Saleh', organizationId: firm.id, locale: 'en' });
  expect((await app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [created.user.id] }, admin, 'PATCH'))).status).toBe(200);
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, 'x-mutaba3a-profile': firm.id };
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => app.request(path, json(body, { ...as, ...idem(), ...headers }));
  const get = async (path: string) => read(await app.request(path, { headers: as }));
  const act = (c: { id: string; version: number }, action: string, body?: unknown) =>
    app.request(`/v1/cheques/${c.id}/${action}`, body === undefined ? { method: 'POST', headers: { ...as, 'if-match': String(c.version) } } : json(body, { ...as, 'if-match': String(c.version) }));
  const client = (await read(await post('/v1/customers', { name: 'Haddad Trading' }))) as { id: string };
  const owed = async (amount: string, occurredOn: string) => (await read(await post('/v1/income', { kind: 'owed', amount, currency: 'ILS', occurredOn, customerId: client.id }))).id as string;
  return { app, store, logs, clock, firm, as, post, get, act, client, owed, userId: created.user.id as string };
}

describe('MUT-1443: recording a cheque with its money', () => {
  it('a Received paid by cheque saves the cheque with it: in hand, to clear, post-dated, amount from the payment', async () => {
    const { post, get } = await setup();
    const res = await post('/v1/income', { kind: 'received', amount: '1200.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque() });
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body.cheque).toMatchObject({ direction: 'RECEIVED', paymentId: body.id, number: '000123', bankCode: '12', branch: '600', account: ACCOUNT, amount: '1200.00', currency: 'ILS', state: 'IN_HAND', toClear: true, postDated: true, version: 1 });
    const page = await get('/v1/cheques?toClear=true&direction=RECEIVED');
    expect(page.items.map((c: Loose) => c.id)).toEqual([body.cheque.id]);
    // The payment embeds its cheque.
    expect((await get(`/v1/payments/${body.id}`)).cheque.id).toBe(body.cheque.id);
  });

  it('refuses a cheque on another method, and each wrong field by its reason', async () => {
    const { post } = await setup();
    const bad = async (body: Record<string, unknown>) => (await read(await post('/v1/income', { kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', ...body }))).error.details.reason;
    expect(await bad({ method: 'CASH', cheque: cheque() })).toBe('CHEQUE_METHOD_MISMATCH');
    expect(await bad({ cheque: cheque({ number: '12ab' }) })).toBe('CHEQUE_NUMBER_INVALID');
    expect(await bad({ cheque: cheque({ bankCode: '1234' }) })).toBe('BANK_CODE_INVALID');
    expect(await bad({ cheque: cheque({ branch: '123456' }) })).toBe('BRANCH_INVALID');
    expect(await bad({ cheque: cheque({ account: 'x' }) })).toBe('ACCOUNT_INVALID');
    expect(await bad({ cheque: cheque({ maturityOn: '2030-12-08' }) })).toBe('MATURITY_INVALID');
    expect(await bad({ cheque: cheque({ maturityOn: '2026-01-01' }) })).toBe('MATURITY_INVALID');
  });

  it('a CHEQUE payment saved without details takes them later (POST /v1/cheques), once', async () => {
    const { post } = await setup();
    const paid = await read(await post('/v1/income', { kind: 'received', amount: '50.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE' }));
    expect(paid.cheque).toBeUndefined();
    // MUT-1623 G6: If-Match on the payment's version.
    const on = (v: { version: number }) => ({ 'if-match': String(v.version) });
    const added = await post('/v1/cheques', { paymentId: paid.id, ...cheque({ maturityOn: '2026-12-08' }) }, on(paid));
    expect(added.status).toBe(201);
    expect(await read(added)).toMatchObject({ paymentId: paid.id, amount: '50.00', postDated: false });
    expect((await read(await post('/v1/cheques', { paymentId: paid.id, ...cheque() }, on(paid)))).error.details.reason).toBe('CHEQUE_EXISTS');
    const cash = await read(await post('/v1/income', { kind: 'received', amount: '5.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CASH' }));
    expect((await read(await post('/v1/cheques', { paymentId: cash.id, ...cheque() }, on(cash)))).error.details.reason).toBe('CHEQUE_METHOD_MISMATCH');
  });
});

describe('MUT-1443: states', () => {
  it('deposit, then clear; a cleared cheque bounces no more and edits no more; a stale If-Match is 409', async () => {
    const { post, act, app, as } = await setup();
    const c = (await read(await post('/v1/income', { kind: 'received', amount: '30.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque() }))).cheque;
    const deposited = await read(await act(c, 'deposit'));
    expect(deposited.cheque).toMatchObject({ state: 'DEPOSITED', toClear: true, version: 2 });
    expect(deposited.paymentStatus).toBe('POSTED');
    expect((await read(await act(c, 'clear'))).error.details.reason).toBe('VERSION_MISMATCH');
    const cleared = await read(await act(deposited.cheque, 'clear'));
    expect(cleared.cheque).toMatchObject({ state: 'CLEARED', toClear: false });
    expect((await read(await act(cleared.cheque, 'bounce'))).error.details.reason).toBe('CHEQUE_STATE');
    expect((await read(await act(cleared.cheque, 'return'))).error.details.reason).toBe('CHEQUE_STATE');
    const edit = await app.request(`/v1/cheques/${c.id}`, json({ branch: '601' }, { ...as, 'if-match': String(cleared.cheque.version) }, 'PATCH'));
    expect((await read(edit)).error.details.reason).toBe('CHEQUE_STATE');
  });

  it('PATCH corrects the fields while in hand, checked whole', async () => {
    const { post, app, as } = await setup();
    const c = (await read(await post('/v1/income', { kind: 'received', amount: '30.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque() }))).cheque;
    const res = await app.request(`/v1/cheques/${c.id}`, json({ branch: '601', maturityOn: '2026-12-20' }, { ...as, 'if-match': '1' }, 'PATCH'));
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ branch: '601', maturityOn: '2026-12-20', number: '000123', version: 2 });
    const bad = await app.request(`/v1/cheques/${c.id}`, json({ account: '12-ab' }, { ...as, 'if-match': '2' }, 'PATCH'));
    expect((await read(bad)).error.details.reason).toBe('ACCOUNT_INVALID');
  });
});

describe('MUT-1443: a bounced cheque', () => {
  it('reverses its payment and reopens the Owed it paid; the same day’s undo restores both', async () => {
    const { post, act, get, owed, store, firm } = await setup();
    const owedId = await owed('400.00', '2026-11-01');
    const settled = await read(await post(`/v1/receivables/${owedId}/settle`, { method: 'CHEQUE', paidAt: '2026-12-08', cheque: cheque() }));
    expect(settled.receivable.status).toBe('PAID');
    const [c] = (await get('/v1/cheques')).items;
    const bounced = await read(await act(c, 'bounce'));
    expect(bounced).toMatchObject({ paymentStatus: 'REVERSED', reopenedReceivableIds: [owedId], owedId: null });
    expect(bounced.cheque).toMatchObject({ state: 'BOUNCED', toClear: false });
    const payment = await get(`/v1/payments/${settled.payment.id}`);
    expect(payment).toMatchObject({ status: 'REVERSED', reversalReasonCode: 'CHEQUE_BOUNCED' });
    expect((await store.receivables.getById(firm.id, owedId))).toMatchObject({ paidMinor: 0n, status: 'OPEN' });

    const undone = await read(await act(bounced.cheque, 'undo-bounce'));
    expect(undone.cheque.state).toBe('IN_HAND');
    expect(undone.paymentStatus).toBe('POSTED');
    expect((await get(`/v1/payments/${settled.payment.id}`)).reversalReasonCode).toBeNull();
    expect((await store.receivables.getById(firm.id, owedId))).toMatchObject({ paidMinor: 40000n, status: 'SETTLED' });
  });

  it('a Received that paid no Owed raises a new Owed of its client for the amount; undo removes it', async () => {
    const { post, act, get, store, firm, client } = await setup();
    const paid = await read(await post('/v1/income', { kind: 'received', amount: '250.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', customerId: client.id, cheque: cheque() }));
    const deposited = (await read(await act(paid.cheque, 'deposit'))).cheque;
    const bounced = await read(await act(deposited, 'bounce'));
    expect(bounced.owedId).toBeTruthy();
    const raised = await store.receivables.getById(firm.id, bounced.owedId);
    expect(raised).toMatchObject({ customerId: client.id, grossMinor: 25000n, currency: 'ILS', bouncedChequeId: paid.cheque.id, origin: 'ADJUSTMENT' });
    const undone = await read(await act(bounced.cheque, 'undo-bounce'));
    expect(undone.cheque.state).toBe('DEPOSITED');
    expect((await store.receivables.getById(firm.id, bounced.owedId))?.deletedAt ?? 'gone').not.toBeNull();
    expect((await get(`/v1/payments/${paid.id}`)).status).toBe('POSTED');
  });

  it('undo is the same day only', async () => {
    const { post, act, clock } = await setup();
    const paid = await read(await post('/v1/income', { kind: 'received', amount: '20.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque() }));
    const bounced = await read(await act(paid.cheque, 'bounce'));
    clock.now = new Date('2026-12-09T09:00:00Z');
    expect((await read(await act(bounced.cheque, 'undo-bounce'))).error.details.reason).toBe('CHEQUE_STATE');
  });
});

describe('MUT-1443: a bundle of cheques', () => {
  it('one payment per cheque, oldest Owed first, one bundleId; a replay answers the same bundle', async () => {
    const { app, as, owed, client } = await setup();
    const older = await owed('300.00', '2026-10-01');
    const newer = await owed('300.00', '2026-11-01');
    const key = { 'idempotency-key': `bundle-${++seq}` };
    const body = { customerId: client.id, currency: 'ILS', receivableIds: [newer, older], cheques: [cheque({ number: '1', maturityOn: '2026-12-15' }), cheque({ number: '2', maturityOn: '2027-01-15' }), cheque({ number: '3', maturityOn: '2027-02-15' })].map((ch) => ({ ...ch, amount: '200.00' })) };
    const res = await app.request('/v1/cheque-bundles', json(body, { ...as, ...key }));
    expect(res.status).toBe(201);
    const bundle = await read(res);
    expect(bundle.payments).toHaveLength(3);
    expect(new Set(bundle.cheques.map((c: Loose) => c.bundleId))).toEqual(new Set([bundle.bundleId]));
    expect(bundle.cheques.map((c: Loose) => c.number)).toEqual(['1', '2', '3']);
    // 200 to the older; 100 older + 100 newer; 200 newer.
    expect(bundle.payments.map((p: Loose) => p.allocations.map((a: Loose) => [a.receivableId === older ? 'older' : 'newer', a.amount]).sort())).toEqual([
      [['older', '200.00']],
      [['newer', '100.00'], ['older', '100.00']],
      [['newer', '200.00']],
    ]);
    const again = await read(await app.request('/v1/cheque-bundles', json(body, { ...as, ...key })));
    expect(again.bundleId).toBe(bundle.bundleId);
  });

  it('is all or nothing: one wrong cheque records none', async () => {
    const { post, get, client } = await setup();
    const res = await post('/v1/cheque-bundles', { customerId: client.id, currency: 'ILS', cheques: [{ ...cheque(), amount: '10.00' }, { ...cheque({ branch: 'x' }), amount: '10.00' }] });
    expect(res.status).toBe(422);
    expect((await get('/v1/cheques')).items).toHaveLength(0);
  });
});

describe('MUT-1443: cheques I pay with', () => {
  it('a bill payment by cheque saves it; return reopens the bill; the same day’s undo pays it again', async () => {
    const { post, act, get } = await setup();
    const bill = await read(await post('/v1/bills', { vendor: 'Ramallah Print House', currency: 'ILS', amount: '585.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 }, issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Business cards' }));
    const paid = await post('/v1/bill-payments', { currency: 'ILS', amount: '585.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: bill.id, amount: '585.00' }], cheque: cheque({ payeeName: 'Ramallah Print House', drawerName: null }) });
    expect(paid.status).toBe(201);
    const view = await read(paid);
    expect(view.cheque).toMatchObject({ direction: 'ISSUED', billPaymentId: view.id, state: 'ISSUED', toClear: true, payeeName: 'Ramallah Print House' });
    const returned = await read(await act(view.cheque, 'return'));
    expect(returned).toMatchObject({ paymentStatus: 'REVERSED', billId: null });
    expect(returned.cheque.state).toBe('RETURNED');
    expect((await get(`/v1/bills/${bill.id}`)).status).toBe('OPEN');
    const undone = await read(await act(returned.cheque, 'undo-return'));
    expect(undone).toMatchObject({ paymentStatus: 'POSTED' });
    expect(undone.cheque.state).toBe('ISSUED');
    expect((await get(`/v1/bills/${bill.id}`)).status).toBe('SETTLED');
  });

  it('an expense paid directly by cheque takes its cheque; its return makes it a bill (ADR-481)', async () => {
    const { post, app, as } = await setup();
    const expense = await read(await post('/v1/expenses', { occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01', drawerName: null }) }));
    expect(expense.cheque).toMatchObject({ direction: 'ISSUED', expenseId: expense.id, amount: '90.00' });
    const returned = await read(await app.request(`/v1/cheques/${expense.cheque.id}/return?dueDate=2026-12-20`, { method: 'POST', headers: { ...as, 'if-match': String(expense.cheque.version) } }));
    expect(returned.cheque.state).toBe('RETURNED');
    expect(returned.billId).toBeTruthy();
  });
});

describe('MUT-2409: a refused cheque saves nothing', () => {
  const body = (over: Record<string, unknown> = {}) => ({ occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01' }), ...over });
  const refusals: Array<[string, Record<string, unknown>, string]> = [
    ['another method', { paidWith: 'CASH' }, 'CHEQUE_METHOD_MISMATCH'],
    ['no method', { paidWith: undefined }, 'CHEQUE_METHOD_MISMATCH'],
    ['a maturity too far off', { cheque: cheque({ maturityOn: '2030-12-08' }) }, 'MATURITY_INVALID'],
    ['an unknown photo', { cheque: cheque({ maturityOn: '2026-12-01', imageFileId: '00000000-0000-4000-8000-000000000001' }) }, 'CHEQUE_IMAGE_NOT_FOUND'],
  ];
  const stored = async (s: Awaited<ReturnType<typeof setup>>) => ({
    expenses: (await s.store.expenses.list(s.firm.id, {}, { limit: 50, cursor: null })).items.length,
    vendors: (await s.store.vendors.search(s.firm.id, '', 50)).length,
    cheques: (await s.store.cheques.list(s.firm.id, {}, { limit: 50, cursor: null })).items.length,
    audits: (await s.store.audit.listByOrganization(s.firm.id, 500)).filter((e) => /^(expense|cheque|vendor)\./.test(e.action)).length,
  });
  const NOTHING = { expenses: 0, vendors: 0, cheques: 0, audits: 0 };

  it.each(refusals)('POST with %s: 422, and no expense, vendor, cheque or audit row; a corrected request leaves one', async (_name, over, reason) => {
    const s = await setup();
    const key = idem();
    const refused = await s.post('/v1/expenses', body(over), key);
    expect(refused.status).toBe(422);
    const answer = await read(refused);
    expect(answer.error.details.reason).toBe(reason);
    expect(await stored(s)).toEqual(NOTHING);
    // The same key replays the refusal and still saves nothing.
    const again = await s.post('/v1/expenses', body(over), key);
    expect(again.status).toBe(422);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect(await stored(s)).toEqual(NOTHING);
    expect((await s.post('/v1/expenses', body())).status).toBe(201);
    expect(await stored(s)).toMatchObject({ expenses: 1, vendors: 1, cheques: 1 });
  });

  it('POST with CHEQUES off: FEATURE_OFF and nothing saved', async () => {
    const s = await setup({ cheques: false });
    expect((await read(await s.post('/v1/expenses', body()))).error.details.reason).toBe('FEATURE_OFF');
    expect(await stored(s)).toEqual(NOTHING);
  });

  it('a cheque that fails to insert rolls the expense back; the same key then records one of each', async () => {
    const s = await setup();
    const key = idem();
    const chequeMap = (s.store as unknown as { chequeMap: Map<string, unknown> }).chequeMap;
    const failing = vi.spyOn(chequeMap, 'set').mockImplementationOnce(() => { throw new Error('connection lost'); });
    expect((await s.post('/v1/expenses', body(), key)).status).toBe(500);
    expect(await stored(s)).toMatchObject({ expenses: 0, cheques: 0, audits: 0 });
    failing.mockRestore();
    const saved = await s.post('/v1/expenses', body(), key);
    expect(saved.status).toBe(201);
    expect((await read(saved)).cheque).toMatchObject({ direction: 'ISSUED', amount: '90.00', number: '000123' });
    expect(await stored(s)).toMatchObject({ expenses: 1, vendors: 1, cheques: 1 });
  });

  it.each(refusals.filter(([name]) => name !== 'no method'))('PATCH with %s leaves the expense as it was', async (_name, over, reason) => {
    const s = await setup();
    const made = await read(await s.post('/v1/expenses', body({ cheque: undefined, paidWith: 'CARD' })));
    const before = await s.get(`/v1/expenses/${made.id}`);
    const was = await stored(s);
    const patch = (b: unknown) => s.app.request(`/v1/expenses/${made.id}`, json(b, { ...s.as, 'if-match': String(made.version) }, 'PATCH'));
    const change = { paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01' }), ...over };
    // The payment answer alone, and an edit of the row with a new vendor.
    for (const b of [change, { ...change, amount: '95.00', vendor: 'Ramallah Ink' }]) {
      const res = await patch(b);
      expect(res.status).toBe(422);
      expect((await read(res)).error.details.reason).toBe(reason);
      expect(await s.get(`/v1/expenses/${made.id}`)).toEqual(before);
      expect(await stored(s)).toEqual(was);
    }
  });

  it('PATCH checks the cheque against the date the edit leaves, and records it with a valid one', async () => {
    const s = await setup();
    const made = await read(await s.post('/v1/expenses', body({ cheque: undefined, paidWith: 'CARD' })));
    const res = await s.app.request(`/v1/expenses/${made.id}`, json({ paidWith: 'CHEQUE', occurredOn: '2026-12-05', cheque: cheque({ maturityOn: '2026-12-05' }) }, { ...s.as, 'if-match': String(made.version) }, 'PATCH'));
    expect(res.status).toBe(200);
    expect((await read(res)).cheque).toMatchObject({ expenseId: made.id, maturityOn: '2026-12-05', postDated: false });
  });

  it('PATCH with a second cheque: 409 CHEQUE_EXISTS and the edit is not saved', async () => {
    const s = await setup();
    const made = await read(await s.post('/v1/expenses', body()));
    const before = await s.get(`/v1/expenses/${made.id}`);
    const res = await s.app.request(`/v1/expenses/${made.id}`, json({ amount: '95.00', cheque: cheque({ maturityOn: '2026-12-01' }) }, { ...s.as, 'if-match': String(made.version) }, 'PATCH'));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CHEQUE_EXISTS', chequeId: made.cheque.id });
    expect(await s.get(`/v1/expenses/${made.id}`)).toEqual(before);
  });
});

describe('MUT-1443: switched off, and private', () => {
  it('CHEQUES off: the routes answer 404 and a cheque field is refused (FEATURE_OFF)', async () => {
    const { app, as, post } = await setup({ cheques: false });
    expect((await app.request('/v1/cheques', { headers: as })).status).toBe(404);
    expect((await app.request('/v1/cheque-bundles', json({}, as))).status).toBe(404);
    const res = await post('/v1/income', { kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque() });
    expect((await read(res)).error.details.reason).toBe('FEATURE_OFF');
    expect((await read(await post('/v1/income', { kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE' }))).kind).toBe('received');
  });

  it('the account number never reaches a log line or an audit row', async () => {
    const { post, act, store, logs, firm } = await setup();
    const paid = await read(await post('/v1/income', { kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque() }));
    await act(paid.cheque, 'bounce');
    const audits = { items: await store.audit.listByOrganization(firm.id, 500) };
    expect(audits.items.some((e: Loose) => e.action === 'cheque.state_changed')).toBe(true);
    expect(JSON.stringify(audits.items)).not.toContain(ACCOUNT);
    expect(logs.join('\n')).not.toContain(ACCOUNT);
  });

  it('the deposit reminder counts cheques in hand per maturity day (an overdue one on today)', async () => {
    const { post, store, firm } = await setup();
    for (const maturityOn of ['2026-12-01', '2026-12-20', '2026-12-20', '2027-03-01']) await post('/v1/income', { kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque({ maturityOn }) });
    expect(await store.cheques.toDepositByDay(firm.id, '2026-12-08', '2027-02-06')).toEqual([{ on: '2026-12-08', count: 1 }, { on: '2026-12-20', count: 2 }]);
  });
});

describe('MUT-1443 AC 7: the deposit reminder feed', () => {
  async function owned(cheques: boolean) {
    const w = await setup({ cheques });
    const { 'x-mutaba3a-profile': _drop, ...cookie } = w.as;
    void _drop;
    const profile = await read(await w.app.request('/v1/profiles', json({ name: 'Own shop', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...cookie, ...idem() })));
    const on = { ...cookie, 'x-mutaba3a-profile': profile.id as string };
    return { ...w, on, profileId: profile.id as string };
  }

  it('period-status carries the cheques in hand by deposit day while CHEQUES is on, null while off', async () => {
    const w = await owned(true);
    await w.app.request('/v1/income', json({ kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-20' }) }, { ...w.on, ...idem() }));
    const status = await read(await w.app.request(`/v1/profiles/${w.profileId}/period-status`, { headers: w.on }));
    expect(status.cheques).toEqual({ toDeposit: [{ on: '2026-12-20', count: 1 }] });
    const off = await owned(false);
    expect((await read(await off.app.request(`/v1/profiles/${off.profileId}/period-status`, { headers: off.on }))).cheques).toBeNull();
  });
});

describe('MUT-1825: what MUT-1415 left unbuilt, on the server', () => {
  it('undo-deposit puts a deposited cheque back in hand; undo-clear returns a cleared one to where it was, any day', async () => {
    const { post, act, clock } = await setup();
    const paid = await read(await post('/v1/income', { kind: 'received', amount: '30.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque() }));
    expect((await read(await act(paid.cheque, 'undo-deposit'))).error.details.reason).toBe('CHEQUE_STATE');
    const deposited = (await read(await act(paid.cheque, 'deposit'))).cheque;
    const back = (await read(await act(deposited, 'undo-deposit'))).cheque;
    expect(back).toMatchObject({ state: 'IN_HAND', toClear: true });
    // Cleared straight from in hand: its undo goes back to in hand; from deposited, to deposited.
    const cleared = (await read(await act(back, 'clear'))).cheque;
    clock.now = new Date('2026-12-20T09:00:00Z');
    const reopened = (await read(await act(cleared, 'undo-clear'))).cheque;
    expect(reopened).toMatchObject({ state: 'IN_HAND', toClear: true });
    const again = (await read(await act((await read(await act(reopened, 'deposit'))).cheque, 'clear'))).cheque;
    expect((await read(await act(again, 'undo-clear'))).cheque.state).toBe('DEPOSITED');
  });

  it('an issued cheque cleared can be undone to issued', async () => {
    const { post, act } = await setup();
    const expense = await read(await post('/v1/expenses', { amount: '50.00', currency: 'ILS', occurredOn: '2026-12-08', vendor: 'Supplier', paidWith: 'CHEQUE', cheque: cheque({ drawerName: undefined, payeeName: 'Supplier' }) }));
    expect(expense.cheque?.direction).toBe('ISSUED');
    const cleared = (await read(await act(expense.cheque, 'clear'))).cheque;
    expect((await read(await act(cleared, 'undo-clear'))).cheque.state).toBe('ISSUED');
  });

  it('a bank outside the Israeli list keeps its typed name; PATCH changes it; too long is refused', async () => {
    const { post, app, as } = await setup();
    const paid = await read(await post('/v1/income', { kind: 'received', amount: '30.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque({ bankCode: '93', bankName: '  Bank of Palestine ' }) }));
    expect(paid.cheque).toMatchObject({ bankCode: '93', bankName: 'Bank of Palestine' });
    const plain = await read(await post('/v1/income', { kind: 'received', amount: '30.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque({ number: '9' }) }));
    expect(plain.cheque.bankName).toBeNull();
    const patch = await app.request(`/v1/cheques/${paid.cheque.id}`, json({ bankName: 'Quds Bank' }, { ...as, 'if-match': '1' }, 'PATCH'));
    expect(await read(patch)).toMatchObject({ bankName: 'Quds Bank', bankCode: '93' });
    const long = await post('/v1/income', { kind: 'received', amount: '30.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: cheque({ number: '8', bankName: 'x'.repeat(61) }) });
    expect(long.status).toBe(422);
  });

  it('the Owed raised for a bounced cheque names it; the statement line says why it was reversed', async () => {
    const { post, act, get, client } = await setup();
    const paid = await read(await post('/v1/income', { kind: 'received', amount: '250.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', customerId: client.id, cheque: cheque() }));
    const bounced = await read(await act(paid.cheque, 'bounce'));
    const raised = await get(`/v1/receivables/${bounced.owedId}`);
    expect(raised).toMatchObject({ bouncedChequeId: paid.cheque.id, postingDate: '2026-12-08' });
    const statement = await get(`/v1/customers/${client.id}/statement?currency=ILS`);
    expect(statement.lines.find((l: Loose) => l.kind === 'PAYMENT_REVERSAL')).toMatchObject({ reasonCode: 'CHEQUE_BOUNCED', reason: 'Cheque bounced', cheque: { number: '000123', bankCode: '12', bankName: null } });
    // MUT-1830: the account never rides on the statement.
    expect(JSON.stringify(statement)).not.toContain(ACCOUNT);
    const ordinary = await read(await post('/v1/income', { kind: 'owed', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-08', customerId: client.id }));
    expect((await get(`/v1/receivables/${ordinary.id}`)).bouncedChequeId).toBeNull();
  });
});

describe('MUT-2057: why a cheque bounced, when, and the bank fee', () => {
  const received = async (w: Awaited<ReturnType<typeof setup>>) => (await read(await w.post('/v1/income', { kind: 'received', amount: '400.00', currency: 'ILS', occurredOn: '2026-12-01', method: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01' }) }))).cheque;

  it('GET /v1/cheques/return-reasons serves the Bank of Israel list as data, common first, hidden codes left out', async () => {
    const { get } = await setup();
    const list = await get('/v1/cheques/return-reasons');
    expect(list.source).toContain('Bank of Israel');
    expect(list.versionDate).toBe('2026-12-18');
    const codes = list.items.map((r: Loose) => r.code);
    expect(codes).toContain('2');
    expect(codes).not.toContain('63');
    expect(codes).not.toContain('66');
    expect(list.items.find((r: Loose) => r.code === '2')).toMatchObject({ common: true, labels: { he: 'אין כיסוי מספיק', en: 'Insufficient funds' } });
  });

  it('the statement’s bounced-cheque line carries the recorded reason, day and fee (MUT-2216)', async () => {
    const w = await setup();
    const paid = await read(await w.post('/v1/income', { kind: 'received', amount: '250.00', currency: 'ILS', occurredOn: '2026-12-01', method: 'CHEQUE', customerId: w.client.id, cheque: cheque() }));
    await read(await w.act(paid.cheque, 'bounce', { returnedOn: '2026-12-05', returnReasonCode: '2', bankFee: { amount: '28.50', currency: 'ILS', saveAsExpense: false } }));
    const statement = await w.get(`/v1/customers/${w.client.id}/statement?currency=ILS`);
    expect(statement.lines.find((l: Loose) => l.kind === 'PAYMENT_REVERSAL').cheque).toMatchObject({ returnedOn: '2026-12-05', returnReason: { en: 'Insufficient funds' }, returnReasonNote: null, bankFee: { amount: '28.50', currency: 'ILS' } });
  });

  it('a bounce with its return keeps the reason, the day and the fee; the fee becomes an expense in Bank fees', async () => {
    const w = await setup();
    const category = await read(await w.post('/v1/expense-categories', { name: 'Bank Fees' }));
    const c = await received(w);
    const res = await read(await w.act(c, 'bounce', { returnedOn: '2026-12-05', returnReasonCode: '2', bankFee: { amount: '28.50', currency: 'ILS' } }));
    expect(res.cheque).toMatchObject({ state: 'BOUNCED', returnedOn: '2026-12-05', returnReasonCode: '2', returnReason: { en: 'Insufficient funds' }, bankFee: { amount: '28.50', currency: 'ILS' } });
    const expense = await w.get(`/v1/expenses/${res.cheque.bankFee.expenseId}`);
    expect(expense).toMatchObject({ amount: '28.50', currency: 'ILS', occurredOn: '2026-12-05' });
    expect(expense.categoryId).toBe(category.id);
    // The cheque reads the same afterwards.
    expect((await w.get(`/v1/cheques/${c.id}`)).returnReasonCode).toBe('2');
  });

  it('saveAsExpense false keeps the fee on the cheque and writes no expense', async () => {
    const w = await setup();
    const c = await received(w);
    const res = await read(await w.act(c, 'bounce', { returnedOn: '2026-12-05', returnReasonCode: '6', bankFee: { amount: '10.00', currency: 'ILS', saveAsExpense: false } }));
    expect(res.cheque.bankFee).toEqual({ amount: '10.00', currency: 'ILS', expenseId: null });
  });

  it('the body stays optional: a bounce without it moves the state only', async () => {
    const w = await setup();
    const res = await read(await w.act(await received(w), 'bounce'));
    expect(res.cheque).toMatchObject({ state: 'BOUNCED', returnedOn: null, returnReasonCode: null, returnReason: null, bankFee: null });
  });

  it('refuses a wrong code, a future or too-early day, Other without a note, a long note, a zero fee', async () => {
    const w = await setup();
    const why = async (body: Record<string, unknown>) => {
      const c = await received(w);
      return (await read(await w.act(c, 'bounce', { returnedOn: '2026-12-05', returnReasonCode: '2', ...body }))).error.details.reason;
    };
    expect(await why({ returnReasonCode: '999' })).toBe('RETURN_REASON_INVALID');
    expect(await why({ returnedOn: '2026-12-09' })).toBe('RETURN_DATE_INVALID');
    expect(await why({ returnedOn: '2026-11-30' })).toBe('RETURN_DATE_INVALID');
    expect(await why({ returnReasonCode: 'OTHER' })).toBe('RETURN_NOTE_REQUIRED');
    expect((await w.act(await received(w), 'bounce', { returnedOn: '2026-12-05', returnReasonCode: 'OTHER', returnReasonNote: 'x'.repeat(121) })).status).toBe(422);
    expect(await why({ bankFee: { amount: '0.00', currency: 'ILS' } })).toBe('AMOUNT_INVALID');
    const ok = await read(await w.act(await received(w), 'bounce', { returnedOn: '2026-12-05', returnReasonCode: 'OTHER', returnReasonNote: 'Drawer disputes it' }));
    expect(ok.cheque).toMatchObject({ returnReasonCode: 'OTHER', returnReason: null, returnReasonNote: 'Drawer disputes it' });
  });

  it('undo-bounce clears the return and removes the fee expense it made, unless it was edited', async () => {
    const w = await setup();
    const c = await received(w);
    const bounced = await read(await w.act(c, 'bounce', { returnedOn: '2026-12-05', returnReasonCode: '2', bankFee: { amount: '28.50', currency: 'ILS' } }));
    const feeId = bounced.cheque.bankFee.expenseId as string;
    const undone = await read(await w.act(bounced.cheque, 'undo-bounce'));
    expect(undone.cheque).toMatchObject({ state: 'IN_HAND', returnedOn: null, returnReasonCode: null, bankFee: null });
    expect((await w.app.request(`/v1/expenses/${feeId}`, { headers: w.as })).status).toBe(404);

    const c2 = await received(w);
    const b2 = await read(await w.act(c2, 'bounce', { returnedOn: '2026-12-05', returnReasonCode: '2', bankFee: { amount: '12.00', currency: 'ILS' } }));
    const fee2 = b2.cheque.bankFee.expenseId as string;
    expect((await w.app.request(`/v1/expenses/${fee2}`, json({ notes: 'checked with the bank' }, { ...w.as, 'if-match': '1' }, 'PATCH'))).status).toBe(200);
    await w.act(b2.cheque, 'undo-bounce');
    expect((await w.app.request(`/v1/expenses/${fee2}`, { headers: w.as })).status).toBe(200);
  });

  it('the return text never reaches the audit row or the logs', async () => {
    const w = await setup();
    const c = await received(w);
    await w.act(c, 'bounce', { returnedOn: '2026-12-05', returnReasonCode: 'OTHER', returnReasonNote: 'SECRET-NOTE-9' });
    const audits = await w.store.audit.listByOrganization(w.firm.id, 500);
    expect(JSON.stringify(audits)).not.toContain('SECRET-NOTE-9');
    expect(w.logs.join('\n')).not.toContain('SECRET-NOTE-9');
  });
});

describe('MUT-2824: a cheque bundle sent again with the same key after a 5xx', () => {
  it('refuses other details and records nothing more; the first details still answer with the bundle', async () => {
    const { app, as, get, store, client } = await setup();
    const append = store.audit.append;
    // The bundle is committed, then the first audit row fails: a 500 that releases the key.
    store.audit.append = async (...args) => {
      if (args[0].action !== 'payment.recorded') return append(...args);
      store.audit.append = append;
      throw new Error('the database went away after the bundle committed');
    };
    const key = { 'idempotency-key': `bundle-${++seq}` };
    const send = (second: string) =>
      app.request('/v1/cheque-bundles', json({ customerId: client.id, currency: 'ILS', cheques: [{ ...cheque({ number: '1' }), amount: '200.00' }, { ...cheque({ number: '2' }), amount: second }] }, { ...as, ...key }));
    expect((await send('200.00')).status).toBe(500);
    const changed = await send('300.00');
    expect(changed.status).toBe(422);
    expect((await read(changed)).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const recorded = (await get('/v1/cheques')).items as Loose[];
    expect(recorded.map((c) => c.amount)).toEqual(['200.00', '200.00']);
    const same = await send('200.00');
    expect(same.status).toBe(201);
    expect((await read(same)).cheques.map((c: Loose) => c.id).sort()).toEqual(recorded.map((c) => c.id).sort());
    expect((await get('/v1/cheques')).items).toHaveLength(2);
  });
});
