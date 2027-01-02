import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SCOPES } from '../auth/scopes.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-308 (ADR-360): vendor bills, bill payments and the payables summary. Firm profiles only, sessions only.
 * AC1: two parts read PARTIAL then SETTLED, a reversal reopens. AC2: aging per currency. AC3: never counted twice.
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
let ik = 0;
const idem = () => ({ 'idempotency-key': `bill-key-${++ik}-${Math.random().toString(36).slice(2, 8)}` });

async function setup() {
  const store = new MemoryLedgerStore();
  const clock = { now: new Date('2026-11-29T09:00:00Z') };
  const storage = new MemoryAttachmentStorage();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptsLibrary: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  const organization = async () => {
    const org = await read(await app.request('/admin/v1/organizations', json({ name: `Office ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
    const key = await read(await app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, admin)));
    return { id: org.id as string, key: { authorization: `Bearer ${key.secret}` } };
  };
  const firm = await organization();
  const plain = await organization();
  const email = `bills${++seq}@office.ps`;
  const created = await provisionUser(app, { email, displayName: 'Rana Khoury', organizationId: firm.id });
  const userId = created.user.id as string;
  await app.request(`/admin/v1/users/${userId}/memberships`, json({ organizationId: plain.id }, admin));
  const enabled = await app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [userId] }, admin, 'PATCH'));
  expect(enabled.status).toBe(200);
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = (profile = firm.id) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN });

  const get = async (path: string, profile = firm.id) => app.request(path, { headers: as(profile) });
  const addBill = async (body: Record<string, unknown> = {}, expected = 201) => {
    const r = await app.request('/v1/bills', json({ vendor: 'Al-Quds Stationery', currency: 'ILS', amount: '1170.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 }, issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Paper and toner', ...body }, { ...as(), ...idem() }));
    expect(r.status).toBe(expected);
    return read(r);
  };
  const pay = async (body: Record<string, unknown>, expected = 201) => {
    const r = await app.request('/v1/bill-payments', json({ currency: 'ILS', paidOn: '2026-11-20', method: 'BANK', ...body }, { ...as(), ...idem() }));
    expect(r.status).toBe(expected);
    return read(r);
  };
  const reverse = async (paymentId: string, expected = 200) => {
    const r = await app.request(`/v1/bill-payments/${paymentId}/reverse`, json({ reason: 'Paid from the wrong account' }, { ...as(), ...idem() }));
    expect(r.status).toBe(expected);
    return read(r);
  };
  const bill = async (id: string) => read(await get(`/v1/bills/${id}`));
  return { app, store, clock, storage, firm, plain, userId, as, get, addBill, pay, reverse, bill };
}

describe('bills: who may call (B308-1, B308-2)', () => {
  it('MUT-1448 (ADR-480): a business profile without firm features has bills too (a Personal one: routes-bills-business)', async () => {
    const { app, plain, as, get } = await setup();
    for (const path of ['/v1/bills', '/v1/bill-payments', '/v1/summaries/payables']) expect((await get(path, plain.id)).status, path).toBe(200);
    const r = await app.request('/v1/bills', json({ vendor: 'x', currency: 'ILS', amount: '1.00', issueDate: '2026-11-01', dueDate: '2026-11-01' }, { ...as(plain.id), ...idem() }));
    expect(r.status).toBe(201);
  });

  it('Malafat\'s API key reaches none of it', async () => {
    const { app, firm } = await setup();
    const r = await app.request('/v1/bills', { headers: firm.key });
    expect([401, 403]).toContain(r.status);
  });

  it('GET /v1/me publishes the bills access on the firm profile', async () => {
    const { get, firm } = await setup();
    const me = await read(await get('/v1/me'));
    const profile = me.profiles.find((p: Loose) => p.id === firm.id);
    expect(profile.access.bills).toBe('read-write');
  });
});

describe('bills: create, read, edit, delete', () => {
  it('creates a bill with the VAT split out of the amount, linked to a saved vendor', async () => {
    const { addBill } = await setup();
    const bill = await addBill({ reference: 'INV-2026-114', notes: 'Monthly order' });
    expect(bill).toMatchObject({
      vendor: 'Al-Quds Stationery',
      vendorId: expect.any(String),
      currency: 'ILS',
      amount: '1170.00',
      vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '1000.00', vat: '170.00', gross: '1170.00' },
      issueDate: '2026-11-01',
      dueDate: '2026-12-01',
      status: 'OPEN',
      paymentState: 'UNPAID',
      paid: '0.00',
      outstanding: '1170.00',
      overdue: false,
      daysOverdue: 0,
      title: 'Paper and toner',
      reference: 'INV-2026-114',
      receiptIds: [],
      version: 1,
    });
  });

  it('refuses a due date before the issue date, a zero amount and a blank vendor', async () => {
    const { addBill } = await setup();
    expect((await addBill({ dueDate: '2026-10-01' }, 422)).error.details).toMatchObject({ reason: 'DUE_BEFORE_ISSUE' });
    expect((await addBill({ amount: '0.00' }, 422)).error.details).toMatchObject({ reason: 'AMOUNT_INVALID' });
    expect((await addBill({ vendor: '   ' }, 422)).error.details).toMatchObject({ reason: 'VENDOR_REQUIRED' });
  });

  it('PATCH: money fields are locked once paid (409 BILL_HAS_PAYMENTS); the due date and title stay editable', async () => {
    const { app, as, addBill, pay } = await setup();
    const bill = await addBill();
    const patch = (version: number, body: Record<string, unknown>) => app.request(`/v1/bills/${bill.id}`, json(body, { ...as(), 'if-match': String(version) }, 'PATCH'));
    const r1 = await patch(1, { amount: '2340.00' });
    expect(r1.status).toBe(200);
    expect(await read(r1)).toMatchObject({ amount: '2340.00', vat: { vat: '340.00' }, version: 2 });
    await pay({ amount: '100.00', allocations: [{ billId: bill.id, amount: '100.00' }] });
    const r2 = await patch(3, { amount: '50.00' });
    expect(r2.status).toBe(409);
    expect((await read(r2)).error.details).toMatchObject({ reason: 'BILL_HAS_PAYMENTS' });
    const r3 = await patch(3, { dueDate: '2026-12-20', title: 'Toner' });
    expect(r3.status).toBe(200);
    const r4 = await patch(1, { title: 'stale' });
    expect(r4.status).toBe(409);
    expect((await read(r4)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH' });
  });

  it('DELETE: refused while paid; 204 once the payment is reversed, and 204 again', async () => {
    const { app, as, addBill, pay, reverse, get } = await setup();
    const bill = await addBill();
    const payment = await pay({ amount: '100.00', allocations: [{ billId: bill.id, amount: '100.00' }] });
    const del = () => app.request(`/v1/bills/${bill.id}`, { method: 'DELETE', headers: as() });
    expect((await del()).status).toBe(409);
    await reverse(payment.id);
    expect((await del()).status).toBe(204);
    expect((await del()).status).toBe(204);
    expect((await get(`/v1/bills/${bill.id}`)).status).toBe(404);
  });
});

describe('bill payments (AC1, AC3, D7, D9)', () => {
  it('paid in two parts reads PARTIAL, then SETTLED; a reversal reopens it (AC1)', async () => {
    const { addBill, pay, reverse, bill } = await setup();
    const b = await addBill();
    const first = await pay({ amount: '500.00', allocations: [{ billId: b.id, amount: '500.00' }] });
    expect(first).toMatchObject({ number: 'BILLPAY-2026-0001', status: 'POSTED', amount: '500.00', vendorId: b.vendorId, allocations: [{ billId: b.id, amount: '500.00', vat: '72.65', postedExpenseId: expect.any(String) }] });
    expect(await bill(b.id)).toMatchObject({ paymentState: 'PARTIAL', status: 'OPEN', paid: '500.00', outstanding: '670.00' });
    const second = await pay({ amount: '670.00', paidOn: '2026-11-25', allocations: [{ billId: b.id, amount: '670.00' }] });
    expect(second.allocations[0].vat).toBe('97.35');
    expect(await bill(b.id)).toMatchObject({ paymentState: 'SETTLED', status: 'SETTLED', outstanding: '0.00' });
    const reversed = await reverse(second.id);
    expect(reversed).toMatchObject({ status: 'REVERSED', reversalReason: 'Paid from the wrong account' });
    expect(await bill(b.id)).toMatchObject({ paymentState: 'PARTIAL', status: 'OPEN', outstanding: '670.00' });
    const detail = await bill(b.id);
    expect(detail.payments.map((p: Loose) => [p.number, p.status])).toEqual([
      ['BILLPAY-2026-0002', 'REVERSED'],
      ['BILLPAY-2026-0001', 'POSTED'],
    ]);
  });

  it('never counts the same money twice: spend is the posted expenses, the bill adds nothing (AC3)', async () => {
    const { addBill, pay, reverse, get } = await setup();
    const b = await addBill();
    const spend = async () => ((await read(await get('/v1/summaries/expenses?from=2026-01-01&to=2026-12-31'))).currencies as Loose[]).map((c) => [c.currency, c.total, c.count]);
    expect(await spend()).toEqual([]);
    await pay({ amount: '500.00', allocations: [{ billId: b.id, amount: '500.00' }] });
    const second = await pay({ amount: '670.00', allocations: [{ billId: b.id, amount: '670.00' }] });
    const list = await read(await get('/v1/expenses'));
    expect(list.items).toHaveLength(2);
    expect(list.items.map((e: Loose) => e.amount).sort()).toEqual(['500.00', '670.00']);
    expect(list.items.every((e: Loose) => e.postedBy?.billId === b.id)).toBe(true);
    expect(await spend()).toEqual([['ILS', '1170.00', 2]]);
    await reverse(second.id);
    const after = await read(await get('/v1/expenses'));
    expect(after.items.map((e: Loose) => e.amount)).toEqual(['500.00']);
    expect(await spend()).toEqual([['ILS', '500.00', 1]]);
    const payables = await read(await get('/v1/summaries/payables'));
    expect(payables.currencies).toEqual([expect.objectContaining({ currency: 'ILS', outstanding: '670.00' })]);
  });

  it('a posted expense is read-only: PATCH, DELETE and move answer 409 POSTED_BY_BILL (D7)', async () => {
    const { app, as, addBill, pay, firm, plain } = await setup();
    const b = await addBill();
    const payment = await pay({ amount: '500.00', allocations: [{ billId: b.id, amount: '500.00' }] });
    const expenseId = payment.allocations[0].postedExpenseId;
    const patch = await app.request(`/v1/expenses/${expenseId}`, json({ title: 'changed' }, { ...as(), 'if-match': '1' }, 'PATCH'));
    expect(patch.status).toBe(409);
    expect((await read(patch)).error.details).toEqual({ reason: 'POSTED_BY_BILL', billId: b.id });
    const del = await app.request(`/v1/expenses/${expenseId}`, { method: 'DELETE', headers: as() });
    expect(del.status).toBe(409);
    const move = await app.request(`/v1/expenses/${expenseId}/move`, json({ profileId: plain.id, expectedVersion: 1 }, { ...as(firm.id), ...idem() }));
    expect(move.status).toBe(409);
    expect((await read(move)).error.details).toMatchObject({ reason: 'POSTED_BY_BILL' });
  });

  it('vendorId pays oldest due first; one payee per payment; fully allocated', async () => {
    const { addBill, pay } = await setup();
    const late = await addBill({ amount: '100.00', vat: null, dueDate: '2026-12-20' });
    const early = await addBill({ amount: '100.00', vat: null, dueDate: '2026-11-10' });
    const other = await addBill({ vendor: 'Ramallah Power', amount: '100.00', vat: null });
    const auto = await pay({ amount: '150.00', vendorId: early.vendorId });
    expect(auto.allocations.map((a: Loose) => [a.billId, a.amount, a.vat])).toEqual([
      [early.id, '100.00', null],
      [late.id, '50.00', null],
    ]);
    expect((await pay({ amount: '60.00', vendorId: early.vendorId }, 422)).error.details).toMatchObject({ reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', outstanding: '50.00' });
    expect((await pay({ amount: '20.00', allocations: [{ billId: late.id, amount: '10.00' }, { billId: other.id, amount: '10.00' }] }, 422)).error.details).toMatchObject({ reason: 'BILL_VENDOR_MISMATCH' });
    expect((await pay({ amount: '20.00', allocations: [{ billId: late.id, amount: '10.00' }] }, 422)).error.details).toMatchObject({ reason: 'PAYMENT_NOT_FULLY_ALLOCATED' });
    expect((await pay({ amount: '20.00' }, 422)).error.details).toMatchObject({ reason: 'ALLOCATIONS_OR_VENDOR' });
    expect((await pay({ amount: '10.00', currency: 'USD', allocations: [{ billId: late.id, amount: '10.00' }] }, 422)).error.details).toMatchObject({ reason: 'CURRENCY_MISMATCH' });
    expect((await pay({ amount: '10.00', paidOn: '2027-01-01', allocations: [{ billId: late.id, amount: '10.00' }] }, 422)).error.details).toMatchObject({ reason: 'DATE_INVALID' });
  });

  it('a retried request with the same Idempotency-Key records once', async () => {
    const { app, as, addBill, get } = await setup();
    const b = await addBill();
    const key = idem();
    const send = () => app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '10.00', paidOn: '2026-11-20', method: 'CASH', allocations: [{ billId: b.id, amount: '10.00' }] }, { ...as(), ...key }));
    const one = await read(await send());
    const two = await read(await send());
    expect(two.id).toBe(one.id);
    expect((await read(await get('/v1/bill-payments'))).items).toHaveLength(1);
  });

  it('reversing twice: 409 ALREADY_REVERSED', async () => {
    const { addBill, pay, reverse } = await setup();
    const b = await addBill();
    const payment = await pay({ amount: '10.00', allocations: [{ billId: b.id, amount: '10.00' }] });
    await reverse(payment.id);
    expect((await reverse(payment.id, 409)).error.details).toMatchObject({ reason: 'ALREADY_REVERSED' });
  });
});

describe('payables summary and the bill list (AC2, MUT-310)', () => {
  it('aging per currency, never summed across currencies (AC2)', async () => {
    const { addBill, get } = await setup();
    await addBill({ amount: '100.00', vat: null, issueDate: '2026-11-01', dueDate: '2026-11-19' }); // 10 days overdue
    await addBill({ amount: '200.00', vat: null, issueDate: '2026-11-01', dueDate: '2026-12-15' }); // not due
    await addBill({ amount: '300.00', vat: null, issueDate: '2026-08-01', dueDate: '2026-09-01' }); // 89 days
    await addBill({ amount: '50.00', vat: null, currency: 'USD', issueDate: '2026-10-01', dueDate: '2026-10-20' }); // 40 days
    const summary = await read(await get('/v1/summaries/payables'));
    expect(summary).toEqual({
      asOf: '2026-11-29',
      currencies: [
        { currency: 'ILS', outstanding: '600.00', overdue: '400.00', openBills: 3, overdueBills: 2, aging: { notDue: '200.00', days1To30: '100.00', days31To60: '0.00', days60Plus: '300.00' } },
        { currency: 'USD', outstanding: '50.00', overdue: '50.00', openBills: 1, overdueBills: 1, aging: { notDue: '0.00', days1To30: '0.00', days31To60: '50.00', days60Plus: '0.00' } },
      ],
    });
    const later = await read(await get('/v1/summaries/payables?asOf=2026-12-31'));
    expect(later.currencies[0].aging.notDue).toBe('0.00');
  });

  it('lists bills due by a date and overdue ones, soonest first (the phone\'s "due this week")', async () => {
    const { addBill, get } = await setup();
    const overdue = await addBill({ dueDate: '2026-11-20' });
    const thisWeek = await addBill({ dueDate: '2026-12-03' });
    await addBill({ dueDate: '2027-01-15' });
    expect((await read(await get('/v1/bills?status=OPEN&dueOnOrBefore=2026-12-05'))).items.map((b: Loose) => b.id)).toEqual([overdue.id, thisWeek.id]);
    const late = (await read(await get('/v1/bills?overdue=true'))).items;
    expect(late.map((b: Loose) => [b.id, b.overdue, b.daysOverdue])).toEqual([[overdue.id, true, 9]]);
  });
});

describe('a bill from a receipt (D8)', () => {
  it('files a READY To-review receipt to the bill; filing it again is 409 RECEIPT_ALREADY_FILED; deleting the bill frees it', async () => {
    const { app, as, store, firm, userId, addBill } = await setup();
    const receipt = await store.expenseReceipts.create({ organizationId: firm.id, expenseId: null, filename: 'inv.pdf', mimeType: 'application/pdf', sizeBytes: 900, receivedOn: '2026-11-02', uploadedByUserId: userId, requestId: null }, new Date('2026-11-29T08:00:00Z'));
    await store.expenseReceipts.complete(firm.id, receipt.id, new Date('2026-11-29T08:00:01Z'));
    const bill = await addBill({ receiptId: receipt.id });
    expect(bill.receiptIds).toEqual([receipt.id]);
    const library = await read(await app.request(`/v1/receipts/${receipt.id}`, { headers: as() }));
    expect(library).toMatchObject({ filingStatus: 'FILED', billId: bill.id });
    expect((await addBill({ receiptId: receipt.id }, 409)).error.details).toMatchObject({ reason: 'RECEIPT_ALREADY_FILED' });
    expect((await app.request(`/v1/bills/${bill.id}`, { method: 'DELETE', headers: as() })).status).toBe(204);
    expect(await store.expenseReceipts.getById(firm.id, receipt.id)).toMatchObject({ filingStatus: 'TO_REVIEW', billId: null });
  });
});

describe('MUT-2824: a bill payment sent again with the same key after a 5xx', () => {
  it('refuses another amount and records nothing more; the first details still answer with the payment', async () => {
    const { app, as, get, store, addBill } = await setup();
    const bill = await addBill();
    const record = store.bills.recordPayment;
    // The payment commits, then the request fails: a 500 that releases the key.
    store.bills.recordPayment = async (...args) => {
      store.bills.recordPayment = record;
      await record(...args);
      throw new Error('the database went away after the payment committed');
    };
    const key = idem();
    const send = (amount: string) =>
      app.request('/v1/bill-payments', json({ currency: 'ILS', paidOn: '2026-11-20', method: 'BANK', amount, allocations: [{ billId: bill.id, amount }] }, { ...as(), ...key }));
    expect((await send('100.00')).status).toBe(500);
    const changed = await send('200.00');
    expect(changed.status).toBe(422);
    expect((await read(changed)).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const payments = (await read(await get('/v1/bill-payments'))).items;
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ amount: '100.00' });
    const same = await send('100.00');
    expect(same.status).toBe(201);
    expect((await read(same)).id).toBe(payments[0].id);
    expect((await read(await get('/v1/bill-payments'))).items).toHaveLength(1);
  });
});
