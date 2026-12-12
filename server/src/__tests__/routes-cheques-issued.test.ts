import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1623 (epic MUT-1402, on MUT-1443's cheques, ADR-493): the issued-cheque pieces the Money out screens need. Several
 * cheques for one bill payment in one write (G2), the payee (G1), To clear rows that carry their other side (G3), a
 * return that makes a direct expense's bill due today and refuses a closed month (G4), the photo added later in any
 * state (G5), "Add cheque details" on the payment's version (G6) and the duplicate lookup (G7).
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
const idem = () => ({ 'idempotency-key': `issued-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const ACCOUNT = '55210098';
const cheque = (over: Record<string, unknown> = {}) => ({ number: '004812', bankCode: '10', branch: '912', account: ACCOUNT, maturityOn: '2027-01-15', payeeName: 'Ramallah Print House', ...over });

async function setup() {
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
    cheques: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const firm = (await read(await app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const email = `issued${++seq}@firm.ps`;
  const created = await provisionUser(app, { email, displayName: 'Rana Saleh', organizationId: firm.id, locale: 'en' });
  expect((await app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [created.user.id] }, admin, 'PATCH'))).status).toBe(200);
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, 'x-mutaba3a-profile': firm.id };
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => app.request(path, json(body, { ...as, ...idem(), ...headers }));
  const patch = (path: string, body: unknown, version: number) => app.request(path, json(body, { ...as, 'if-match': String(version) }, 'PATCH'));
  const get = async (path: string) => read(await app.request(path, { headers: as }));
  const act = (c: { id: string; version: number }, action: string) => app.request(`/v1/cheques/${c.id}/${action}`, { method: 'POST', headers: { ...as, 'if-match': String(c.version) } });
  const bill = async (amount: string, issueDate = '2026-11-01', vendor = 'Ramallah Print House') =>
    read(await post('/v1/bills', { vendor, currency: 'ILS', amount, vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 }, issueDate, dueDate: '2026-12-01', title: 'Business cards' }));
  return { app, store, logs, clock, firm, as, post, patch, get, act, bill, userId: created.user.id as string };
}

describe('MUT-1623 G1: the payee on a cheque you pay with', () => {
  it('a bill payment and a direct expense both keep payeeName', async () => {
    const { post, bill } = await setup();
    const b = await bill('100.00');
    const paid = await read(await post('/v1/bill-payments', { currency: 'ILS', amount: '100.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '100.00' }], cheque: cheque() }));
    expect(paid.cheque.payeeName).toBe('Ramallah Print House');
    const expense = await read(await post('/v1/expenses', { occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01', payeeName: 'Nablus Paper' }) }));
    expect(expense.cheque).toMatchObject({ direction: 'ISSUED', payeeName: 'Nablus Paper' });
  });
});

describe('MUT-1623 G2: several cheques for one bill payment', () => {
  it('writes one bill payment per cheque in the order sent, cut across the bills, with one receipt ask', async () => {
    const { post, get, bill } = await setup();
    const older = await bill('300.00', '2026-10-01');
    const newer = await bill('500.00', '2026-11-01');
    const res = await post('/v1/bill-payments', {
      currency: 'ILS', amount: '800.00', paidOn: '2026-12-08', method: 'CHEQUE',
      allocations: [{ billId: older.id, amount: '300.00' }, { billId: newer.id, amount: '500.00' }],
      cheques: [cheque({ amount: '200.00', number: '1' }), cheque({ amount: '400.00', number: '2', maturityOn: '2027-02-15' }), cheque({ amount: '200.00', number: '3', maturityOn: '2027-03-15' })],
    });
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body.payments).toHaveLength(3);
    expect(body.payments.map((p: Loose) => p.amount)).toEqual(['200.00', '400.00', '200.00']);
    expect(body.payments.map((p: Loose) => p.cheque.number)).toEqual(['1', '2', '3']);
    expect(body.id).toBe(body.payments[0].id);
    // One bundle across the three, each cheque on its own payment.
    expect(new Set(body.payments.map((p: Loose) => p.cheque.bundleId)).size).toBe(1);
    expect(body.payments.map((p: Loose) => p.cheque.billPaymentId)).toEqual(body.payments.map((p: Loose) => p.id));
    // The second cheque pays the rest of the older bill and the start of the newer one.
    expect(body.payments[1].allocations.map((a: Loose) => [a.billId, a.amount])).toEqual([[older.id, '100.00'], [newer.id, '300.00']]);
    // One ask for every posted expense (four: 1 + 2 + 1).
    expect(body.receiptAsk.expenseIds).toHaveLength(4);
    expect((await get(`/v1/bills/${older.id}`)).status).toBe('SETTLED');
    expect((await get(`/v1/bills/${newer.id}`)).status).toBe('SETTLED');
    expect((await get('/v1/cheques?direction=ISSUED&toClear=true')).items).toHaveLength(3);
  });

  it('the oldest-due-first path cuts the same way', async () => {
    const { post, bill } = await setup();
    const b = await bill('600.00');
    const body = await read(await post('/v1/bill-payments', { currency: 'ILS', amount: '600.00', paidOn: '2026-12-08', method: 'CHEQUE', vendorId: b.vendorId, cheques: [cheque({ amount: '300.00' }), cheque({ amount: '300.00', number: '9' })] }));
    expect(body.payments.map((p: Loose) => p.allocations[0].billId)).toEqual([b.id, b.id]);
  });

  it('refuses cheques that do not add up to the amount, and writes nothing', async () => {
    const { post, get, bill, store, firm } = await setup();
    const b = await bill('300.00');
    const res = await post('/v1/bill-payments', { currency: 'ILS', amount: '300.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '300.00' }], cheques: [cheque({ amount: '100.00' }), cheque({ amount: '150.00' })] });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe('CHEQUES_SUM_MISMATCH');
    expect((await get(`/v1/bills/${b.id}`)).status).toBe('OPEN');
    expect((await store.cheques.list(firm.id, {}, { limit: 10, cursor: null })).items).toHaveLength(0);
  });

  it('is all or nothing: an allocation the bills cannot take records no payment and no cheque', async () => {
    const { post, store, firm, bill } = await setup();
    const b = await bill('100.00');
    const res = await post('/v1/bill-payments', { currency: 'ILS', amount: '300.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '300.00' }], cheques: [cheque({ amount: '100.00' }), cheque({ amount: '200.00' })] });
    expect(res.status).toBe(422);
    expect((await store.bills.listPayments(firm.id, {}, { limit: 10, cursor: null })).items).toHaveLength(0);
    expect((await store.cheques.list(firm.id, {}, { limit: 10, cursor: null })).items).toHaveLength(0);
  });

  it('names the wrong cheque, refuses cheque with cheques, and refuses another method', async () => {
    const { post, bill } = await setup();
    const b = await bill('300.00');
    const pay = (over: Record<string, unknown>) => post('/v1/bill-payments', { currency: 'ILS', amount: '300.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '300.00' }], ...over }).then((r) => read(r));
    expect((await pay({ cheques: [cheque({ amount: '100.00' }), cheque({ amount: '200.00', number: '12ab' })] })).error.details).toMatchObject({ reason: 'CHEQUE_NUMBER_INVALID', field: 'cheques[1].number' });
    expect((await pay({ cheque: cheque(), cheques: [cheque({ amount: '300.00' })] })).error.details.reason).toBe('CHEQUE_OR_CHEQUES');
    expect((await pay({ method: 'BANK', cheques: [cheque({ amount: '300.00' })] })).error.details.reason).toBe('CHEQUE_METHOD_MISMATCH');
  });

  it('a retry with the same Idempotency-Key answers the same payments', async () => {
    const { post, bill } = await setup();
    const b = await bill('300.00');
    const key = { 'idempotency-key': `same-${Math.random().toString(36).slice(2, 8)}` };
    const body = { currency: 'ILS', amount: '300.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '300.00' }], cheques: [cheque({ amount: '100.00' }), cheque({ amount: '200.00' })] };
    const first = await read(await post('/v1/bill-payments', body, key));
    const again = await read(await post('/v1/bill-payments', body, key));
    expect(again.payments.map((p: Loose) => p.id)).toEqual(first.payments.map((p: Loose) => p.id));
  });

  it('a single cheque keeps working as before (no payments list)', async () => {
    const { post, bill } = await setup();
    const b = await bill('100.00');
    const body = await read(await post('/v1/bill-payments', { currency: 'ILS', amount: '100.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '100.00' }], cheque: cheque() }));
    expect(body.cheque.billPaymentId).toBe(body.id);
    expect(body.payments).toBeUndefined();
  });
});

describe('MUT-1623 G3: To clear rows carry their other side', () => {
  it('a bill payment opens its first bill, an expense itself, an income payment its payment; each names who', async () => {
    const { post, get, bill } = await setup();
    const b = await bill('100.00');
    const paid = await read(await post('/v1/bill-payments', { currency: 'ILS', amount: '100.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '100.00' }], cheque: cheque({ maturityOn: '2027-01-01' }) }));
    const expense = await read(await post('/v1/expenses', { occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2027-01-02' }) }));
    const client = await read(await post('/v1/customers', { name: 'Haddad Trading' }));
    const income = await read(await post('/v1/income', { kind: 'received', amount: '50.00', currency: 'ILS', occurredOn: '2026-12-08', customerId: client.id, method: 'CHEQUE', cheque: cheque({ maturityOn: '2027-01-03', payeeName: null }) }));
    const rows = (await get('/v1/cheques?toClear=true')).items as Loose[];
    expect(rows.map((r) => [r.counterparty?.kind, r.counterparty?.name, r.opens?.kind, r.opens?.id])).toEqual([
      ['VENDOR', 'Ramallah Print House', 'BILL', b.id],
      ['VENDOR', 'Nablus Paper', 'EXPENSE', expense.id],
      ['CUSTOMER', 'Haddad Trading', 'PAYMENT', income.id],
    ]);
    expect(rows[0].billPaymentId).toBe(paid.id);
  });
});

describe('MUT-1623 G4: a returned cheque', () => {
  it('on a direct expense makes its bill due today', async () => {
    const { post, act, get } = await setup();
    const expense = await read(await post('/v1/expenses', { occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01' }) }));
    const returned = await read(await act(expense.cheque, 'return'));
    expect(returned.cheque.state).toBe('RETURNED');
    expect((await get(`/v1/bills/${returned.billId}`)).dueDate).toBe('2026-12-08');
  });

  it('on a bill payment reverses it; the receipt on its expense stays in its history', async () => {
    const { post, act, store, firm, userId, bill, clock } = await setup();
    const b = await bill('100.00');
    const paid = await read(await post('/v1/bill-payments', { currency: 'ILS', amount: '100.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '100.00' }], cheque: cheque() }));
    const receipt = await store.expenseReceipts.create({ organizationId: firm.id, expenseId: paid.receiptAsk.expenseIds[0], filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-12-08', uploadedByUserId: userId, requestId: null }, clock.now);
    expect((await read(await act(paid.cheque, 'return'))).paymentStatus).toBe('REVERSED');
    expect(await store.expenseReceipts.getById(firm.id, receipt.id)).toMatchObject({ id: receipt.id, expenseId: paid.receiptAsk.expenseIds[0] });
  });

  it('refuses a return whose money is in a closed month (409 PERIOD_CLOSED) and changes nothing', async () => {
    const { post, act, get, app, as } = await setup();
    const expense = await read(await post('/v1/expenses', { occurredOn: '2026-11-20', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-11-20' }) }));
    expect((await app.request('/v1/close', json({ month: '2026-11' }, as))).status).toBe(200);
    const res = await act(expense.cheque, 'return');
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('PERIOD_CLOSED');
    expect((await get(`/v1/cheques/${expense.cheque.id}`)).state).toBe('ISSUED');
  });
});

describe('MUT-1623 G5: the photo later, in any state', () => {
  it('a cleared cheque takes its photo and reading; its fields stay closed', async () => {
    const { post, act, patch, store, firm, clock } = await setup();
    const expense = await read(await post('/v1/expenses', { occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01' }) }));
    const cleared = (await read(await act(expense.cheque, 'clear'))).cheque;
    const photo = await store.attachments.create({ organizationId: firm.id, kind: 'OTHER', filename: 'cheque.jpg', mimeType: 'image/jpeg', sizeBytes: 2048, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null }, clock.now);
    const readId = '7c2b3a40-1d6e-4a2a-9e5d-0a1b2c3d4e5f';
    const res = await patch(`/v1/cheques/${cleared.id}`, { imageFileId: photo.id, readId }, cleared.version);
    expect(res.status).toBe(200);
    const after = await read(res);
    expect(after).toMatchObject({ state: 'CLEARED', imageFileId: photo.id, readId });
    expect((await patch(`/v1/cheques/${cleared.id}`, { number: '5' }, after.version)).status).toBe(409);
  });
});

describe('MUT-1623 G6: Add cheque details on the payment’s version', () => {
  it('needs If-Match on the money; a stale one is 409 VERSION_MISMATCH', async () => {
    const { post, app, as } = await setup();
    const expense = await read(await post('/v1/expenses', { occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE' }));
    const attach = (headers: Record<string, string>) => app.request('/v1/cheques', json({ expenseId: expense.id, ...cheque({ maturityOn: '2026-12-01' }) }, { ...as, ...idem(), ...headers }));
    expect((await attach({})).status).toBe(422);
    const stale = await attach({ 'if-match': String(expense.version + 1) });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details.reason).toBe('VERSION_MISMATCH');
    const ok = await attach({ 'if-match': String(expense.version) });
    expect(ok.status).toBe(201);
    expect((await read(await attach({ 'if-match': String(expense.version) }))).error.details.reason).toBe('CHEQUE_EXISTS');
  });
});

describe('MUT-1623 G7: the duplicate lookup', () => {
  it('finds the same bank, branch and number; needs all three; never blocks a save', async () => {
    const { post, get, app, as } = await setup();
    const first = await read(await post('/v1/expenses', { occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01' }) }));
    const found = await get('/v1/cheques?bankCode=10&branch=912&number=4812-');
    expect(found.items).toEqual([]);
    const same = await get('/v1/cheques?bankCode=10&branch=912&number=004812');
    expect(same.items.map((c: Loose) => c.id)).toEqual([first.cheque.id]);
    expect(same.items[0].account).toBe(ACCOUNT);
    const incomplete = await app.request('/v1/cheques?bankCode=10&number=004812', { headers: as });
    expect(incomplete.status).toBe(422);
    expect((await read(incomplete)).error.details.reason).toBe('CHEQUE_LOOKUP_INCOMPLETE');
    // A second save of the same cheque goes through: the warning is the client's.
    expect((await post('/v1/expenses', { occurredOn: '2026-12-01', amount: '90.00', currency: 'ILS', vendor: 'Nablus Paper', paidWith: 'CHEQUE', cheque: cheque({ maturityOn: '2026-12-01' }) })).status).toBe(201);
  });
});

describe('MUT-1623: the account number stays private', () => {
  it('never reaches a log line or an audit row on the new paths', async () => {
    const { post, get, act, store, logs, firm, bill } = await setup();
    const b = await bill('300.00');
    const paid = await read(await post('/v1/bill-payments', { currency: 'ILS', amount: '300.00', paidOn: '2026-12-08', method: 'CHEQUE', allocations: [{ billId: b.id, amount: '300.00' }], cheques: [cheque({ amount: '100.00' }), cheque({ amount: '200.00' })] }));
    await get('/v1/cheques?bankCode=10&branch=912&number=004812');
    await act(paid.payments[1].cheque, 'return');
    const audits = await store.audit.listByOrganization(firm.id, 500);
    expect(audits.some((e: Loose) => e.action === 'cheque.state_changed')).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(ACCOUNT);
    expect(logs.join('\n')).not.toContain(ACCOUNT);
  });
});
