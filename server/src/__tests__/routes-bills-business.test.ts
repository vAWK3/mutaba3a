import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { assertIssuablePaymentMethod } from '../issuing/payment-method.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1448 (ADR-480, amends ADR-360 d1): bills on every business profile, CARD and CHEQUE as payment methods, and
 * paying a bill asks for its receipt (קבלה): the posted expense lists on Needs receipt until a receipt is attached or it
 * is marked No receipt. The bill's own document never counts. A Personal profile keeps expenses only (409 NOT_A_BUSINESS).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `biz-bill-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
const FILE = { filename: 'kabala.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };

async function setup() {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-11-20T09:00:00Z') };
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
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `biz-bills${++seq}@studio.ps`;
  const created = await provisionUser(app, { email, displayName: 'Lina Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const personal = created.personalProfile.id as string;
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const on = (profile: string) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN });
  const business = (await read(await app.request('/v1/profiles', json({ name: `Studio ${++seq}`, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...on(personal), ...idem() })))).id as string;
  const as = on(business);

  const addBill = async (body: Record<string, unknown> = {}, profile = business) => {
    const r = await app.request('/v1/bills', json({ vendor: 'Ramallah Print House', currency: 'ILS', amount: '585.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 }, issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Business cards', ...body }, { ...on(profile), ...idem() }));
    return { status: r.status, body: await read(r) };
  };
  const pay = async (billId: string, amount: string, method = 'BANK') => {
    const r = await app.request('/v1/bill-payments', json({ currency: 'ILS', amount, paidOn: '2026-11-20', method, allocations: [{ billId, amount }] }, { ...as, ...idem() }));
    return { status: r.status, body: await read(r) };
  };
  const needs = async () => {
    const page = await read(await app.request('/v1/expenses/needs-receipt', { headers: as }));
    return (page.groups as Loose[]).flatMap((g) => g.items.map((e: Loose) => e.id as string));
  };
  const libraryReceipt = async () => {
    const started = await read(await app.request('/v1/receipts/uploads', json(FILE, { ...as, ...idem() })));
    storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    expect((await app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as })).status).toBe(200);
    return started.receipt.id as string;
  };
  const attach = async (expenseId: string) => {
    const started = await read(await app.request(`/v1/expenses/${expenseId}/receipts`, json(FILE, as)));
    storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    return app.request(`/v1/expenses/${expenseId}/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as });
  };
  const directExpense = async (title: string) => {
    const r = await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '42.00', currency: 'ILS', title }, { ...as, ...idem() }));
    expect(r.status).toBe(201);
    return (await read(r)).id as string;
  };
  return { app, store, clock, personal, business, as, on, addBill, pay, needs, libraryReceipt, attach, directExpense };
}

describe('MUT-1448: bills on every business profile', () => {
  it('a Business profile (no firm features) adds, pays and reads its bills', async () => {
    const { app, as, addBill, pay } = await setup();
    const bill = await addBill();
    expect(bill.status).toBe(201);
    expect((await pay(bill.body.id, '585.00')).status).toBe(201);
    const read1 = await read(await app.request(`/v1/bills/${bill.body.id}`, { headers: as }));
    expect(read1).toMatchObject({ status: 'SETTLED', outstanding: '0.00' });
    expect((await app.request('/v1/summaries/payables', { headers: as })).status).toBe(200);
  });

  it('a Personal profile answers 409 NOT_A_BUSINESS on every bills route, and /v1/me says bills: none there', async () => {
    const { app, personal, business, on, addBill } = await setup();
    for (const path of ['/v1/bills', '/v1/bill-payments', '/v1/summaries/payables']) {
      const r = await app.request(path, { headers: on(personal) });
      expect(r.status, path).toBe(409);
      expect((await read(r)).error.details).toEqual({ reason: 'NOT_A_BUSINESS' });
    }
    expect((await addBill({}, personal)).status).toBe(409);
    const me = await read(await app.request('/v1/me', { headers: on(business) }));
    const byId = new Map((me.profiles as Loose[]).map((p) => [p.id, p]));
    expect(byId.get(personal).access.bills).toBe('none');
    expect(byId.get(business).access.bills).toBe('read-write');
  });
});

describe('MUT-1448: CARD and CHEQUE', () => {
  it('a bill payment by card or by cheque records with its method; CASH and BANK are unchanged', async () => {
    const { addBill, pay } = await setup();
    const bill = (await addBill({ amount: '300.00', vat: null })).body;
    expect((await pay(bill.id, '100.00', 'CARD')).body).toMatchObject({ method: 'CARD' });
    expect((await pay(bill.id, '100.00', 'CHEQUE')).body).toMatchObject({ method: 'CHEQUE' });
    expect((await pay(bill.id, '100.00', 'CASH')).body).toMatchObject({ method: 'CASH' });
  });

  it('an unknown method is still refused', async () => {
    const { addBill, pay } = await setup();
    const bill = (await addBill()).body;
    expect((await pay(bill.id, '585.00', 'BARTER')).status).toBe(422);
  });

  it('an issued receipt refuses a CHEQUE payment line until the cheque carries its details (CHEQUE_DETAILS_REQUIRED)', () => {
    expect(() => assertIssuablePaymentMethod('CHEQUE')).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED', details: expect.objectContaining({ reason: 'CHEQUE_DETAILS_REQUIRED' }) }));
    // MUT-1443: with them it is issuable.
    expect(() => assertIssuablePaymentMethod('CHEQUE', { number: '1', bankCode: '12', branch: '600', account: '1', maturityOn: '2026-12-08' })).not.toThrow();
    for (const method of ['CASH', 'BANK', 'CARD', null, undefined] as const) expect(() => assertIssuablePaymentMethod(method)).not.toThrow();
  });
});

describe('MUT-1448: paying a bill asks for its receipt (קבלה)', () => {
  it('the payment answers receiptAsk with its posted expense, which lists on Needs receipt; attaching a receipt takes it off', async () => {
    const { addBill, pay, needs, attach } = await setup();
    const bill = (await addBill()).body;
    const paid = (await pay(bill.id, '585.00', 'CARD')).body;
    const posted = paid.allocations[0].postedExpenseId as string;
    expect(paid.receiptAsk).toEqual({ expenseIds: [posted] });
    expect(await needs()).toEqual([posted]);
    expect((await attach(posted)).status).toBe(200);
    expect(await needs()).toEqual([]);
  });

  it('a receipt from the library files onto a posted expense (refile too); taking it off stays 409 POSTED_BY_BILL', async () => {
    const { app, as, addBill, pay, needs, libraryReceipt } = await setup();
    const bill = (await addBill()).body;
    const posted = (await pay(bill.id, '585.00')).body.allocations[0].postedExpenseId as string;
    const receiptId = await libraryReceipt();
    const refiled = await app.request(`/v1/receipts/${receiptId}/refile`, json({ expenseId: posted }, { ...as, ...idem() }));
    expect(refiled.status).toBe(200);
    expect(await needs()).toEqual([]);
    const off = await app.request(`/v1/receipts/${receiptId}/refile`, json({ expenseId: null }, { ...as, ...idem() }));
    expect(off.status).toBe(409);
    expect((await read(off)).error.details).toMatchObject({ reason: 'POSTED_BY_BILL' });
  });

  it('marking it No receipt takes it off; clearing the mark puts it back', async () => {
    const { app, as, addBill, pay, needs } = await setup();
    const bill = (await addBill()).body;
    const posted = (await pay(bill.id, '585.00')).body.allocations[0].postedExpenseId as string;
    const waive = async (waived: boolean) => app.request(`/v1/expenses/${posted}/receipt-waived`, json({ waived }, as));
    expect((await waive(true)).status).toBe(200);
    expect(await needs()).toEqual([]);
    expect((await waive(false)).status).toBe(200);
    expect(await needs()).toEqual([posted]);
  });

  it("the bill's own document never counts: a bill added from a receipt still asks for the payment's receipt", async () => {
    const { addBill, pay, needs, libraryReceipt } = await setup();
    const document = await libraryReceipt();
    const bill = (await addBill({ receiptId: document })).body;
    expect(bill.receiptIds).toEqual([document]);
    const paid = (await pay(bill.id, '585.00')).body;
    const posted = paid.allocations[0].postedExpenseId as string;
    expect(paid.receiptAsk.expenseIds).toEqual([posted]);
    expect(await needs()).toEqual([posted]);
  });

  it('a reversed payment leaves Needs receipt with its expenses', async () => {
    const { app, as, addBill, pay, needs } = await setup();
    const bill = (await addBill()).body;
    const paid = (await pay(bill.id, '585.00')).body;
    expect((await app.request(`/v1/bill-payments/${paid.id}/reverse`, json({ reason: 'Wrong account' }, { ...as, ...idem() }))).status).toBe(200);
    expect(await needs()).toEqual([]);
  });
});

describe('MUT-1448: Needs receipt widens without flooding', () => {
  it('MUT-1651 (ADR-497, D3): a direct expense lists whenever it was entered, under the month of its date: there is no start date', async () => {
    const { app, as, clock, directExpense } = await setup();
    const old = await directExpense('Coffee entered long ago');
    clock.now = new Date('2026-12-02T09:00:00Z');
    const fresh = await directExpense('Taxi entered lately');
    const page = await read(await app.request('/v1/expenses/needs-receipt', { headers: as }));
    const ids = (page.groups as Loose[]).flatMap((g) => g.items.map((e: Loose) => e.id));
    expect(ids.sort()).toEqual([old, fresh].sort());
    expect(page.groups[0].statementMonth).toBe('2026-11');
  });

  it('answers without BANK_STATEMENTS and pages by month, date and id', async () => {
    const { app, as, clock, directExpense } = await setup();
    clock.now = new Date('2026-12-02T09:00:00Z');
    const made = [await directExpense('One'), await directExpense('Two'), await directExpense('Three')];
    const first = await read(await app.request('/v1/expenses/needs-receipt?limit=2', { headers: as }));
    const second = await read(await app.request(`/v1/expenses/needs-receipt?limit=2&cursor=${first.nextCursor}`, { headers: as }));
    const seen = [...first.groups, ...second.groups].flatMap((g: Loose) => g.items.map((e: Loose) => e.id));
    expect(second.nextCursor).toBeNull();
    expect([...seen].sort()).toEqual([...made].sort());
  });

  it('MUT-1402: counts the real total and per currency whatever the page size, and a page beyond the first carries them too', async () => {
    const { app, as, clock, directExpense } = await setup();
    clock.now = new Date('2026-12-02T09:00:00Z');
    await directExpense('One');
    await directExpense('Two');
    const usd = await app.request('/v1/expenses', json({ occurredOn: '2026-11-19', amount: '9.00', currency: 'USD', title: 'Three' }, { ...as, ...idem() }));
    expect(usd.status).toBe(201);
    const first = await read(await app.request('/v1/expenses/needs-receipt?limit=1', { headers: as }));
    expect(first.groups.flatMap((g: Loose) => g.items)).toHaveLength(1);
    expect(first.counts).toEqual({ receipts: 3, invoices: 0, byCurrency: [{ currency: 'ILS', count: 2 }, { currency: 'USD', count: 1 }] });
    const second = await read(await app.request(`/v1/expenses/needs-receipt?limit=1&cursor=${first.nextCursor}`, { headers: as }));
    expect(second.counts).toEqual(first.counts);
  });
});

describe('MUT-1486: Supplier and Date filters are the server\'s', () => {
  it('Bills: from and to narrow by due date on the whole list, and a supplier by id', async () => {
    const { app, as, addBill } = await setup();
    const a = await addBill({ vendor: 'Alpha Print', dueDate: '2026-11-10' });
    const b = await addBill({ vendor: 'Beta Paper', dueDate: '2026-12-10' });
    const c = await addBill({ vendor: 'Alpha Print', dueDate: '2027-01-10' });
    const ids = async (q: string) => (await read(await app.request(`/v1/bills?${q}`, { headers: as }))).items.map((x: Loose) => x.id).sort();
    expect(await ids('')).toEqual([a.body.id, b.body.id, c.body.id].sort());
    expect(await ids('from=2026-12-01&to=2026-12-31')).toEqual([b.body.id]);
    expect(await ids('from=2026-12-01')).toEqual([b.body.id, c.body.id].sort());
    expect(await ids('to=2026-11-10')).toEqual([a.body.id]);
    expect(await ids(`vendorId=${a.body.vendorId}`)).toEqual([a.body.id, c.body.id].sort());
    expect(await ids(`vendorId=${a.body.vendorId}&from=2026-12-01`)).toEqual([c.body.id]);
    expect((await app.request('/v1/bills?from=2026-12-31&to=2026-12-01', { headers: as })).status).toBe(422);
  });

  it('Needs receipt: a supplier and a date range narrow the page, never the totals; rows beyond the first page are found', async () => {
    const { app, as, addBill } = await setup();
    const pay = async (billId: string, paidOn: string) =>
      expect((await app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '585.00', paidOn, method: 'BANK', allocations: [{ billId, amount: '585.00' }] }, { ...as, ...idem() }))).status).toBe(201);
    const a = await addBill({ vendor: 'Alpha Print' });
    const b = await addBill({ vendor: 'Beta Paper' });
    const c = await addBill({ vendor: 'Alpha Print' });
    await pay(a.body.id, '2026-11-02');
    await pay(b.body.id, '2026-11-10');
    await pay(c.body.id, '2026-11-20');
    const get = async (q: string) => read(await app.request(`/v1/expenses/needs-receipt?${q}`, { headers: as }));
    const days = (page: Loose) => (page.groups as Loose[]).flatMap((g) => g.items.map((e: Loose) => e.occurredOn as string)).sort();
    const all = await get('');
    expect(days(all)).toEqual(['2026-11-02', '2026-11-10', '2026-11-20']);
    const alpha = await get(`vendorId=${a.body.vendorId}`);
    expect(days(alpha)).toEqual(['2026-11-02', '2026-11-20']);
    expect(days(await get('from=2026-11-05&to=2026-11-15'))).toEqual(['2026-11-10']);
    expect(days(await get(`vendorId=${a.body.vendorId}&from=2026-11-05`))).toEqual(['2026-11-20']);
    // The totals stay the profile's own, whatever the page is narrowed to.
    expect(alpha.counts.receipts).toBe(3);
    // A narrowed page that pages: the first row, then the cursor leads to the rest of the same narrowing.
    const first = await get(`vendorId=${a.body.vendorId}&limit=1`);
    expect(days(first)).toEqual(['2026-11-20']);
    expect(days(await get(`vendorId=${a.body.vendorId}&limit=1&cursor=${first.nextCursor}`))).toEqual(['2026-11-02']);
    expect((await app.request('/v1/expenses/needs-receipt?from=nope', { headers: as })).status).toBe(422);
  });

  it('the VAT period: none until the profile has a rhythm, then the one that holds today', async () => {
    const { app, store, business, as, clock } = await setup();
    const now = async () => read(await app.request('/v1/expenses/vat-period', { headers: as }));
    expect((await now()).period).toBeNull();
    const userId = (await store.organizations.getById(business))!.ownerUserId;
    await store.vatPeriods.setKind({ organizationId: business, kind: 'BIMONTHLY', userId: userId!, at: clock.now });
    expect((await now()).period).toMatchObject({ kind: 'BIMONTHLY', startDate: '2026-11-01', endDate: '2026-12-31', periodKey: '2026-B6' });
    await store.vatPeriods.setKind({ organizationId: business, kind: 'MONTHLY', userId: userId!, at: clock.now });
    expect((await now()).period).toMatchObject({ kind: 'MONTHLY', startDate: '2026-11-01', endDate: '2026-11-30' });
  });
});

describe('MUT-1421: a bill\'s own document never clears Needs receipt', () => {
  it('a receipt attached to a paid expense counts as proof, unless its kind is BILL (a חשבונית עסקה)', async () => {
    const { store, needs, addBill, pay, attach } = await setup();
    const bill = await addBill();
    const paid = await pay(bill.body.id, '585.00');
    const expenseId = paid.body.allocations[0].postedExpenseId as string;
    expect(await needs()).toContain(expenseId);
    expect((await attach(expenseId)).status).toBe(200);
    expect(await needs()).not.toContain(expenseId);
    const receipts = (store as unknown as { expReceipts: Map<string, { expenseId: string | null; documentKind?: string }> }).expReceipts;
    for (const r of receipts.values()) if (r.expenseId === expenseId) r.documentKind = 'BILL';
    expect(await needs()).toContain(expenseId);
    for (const r of receipts.values()) if (r.expenseId === expenseId) r.documentKind = 'RECEIPT';
    expect(await needs()).not.toContain(expenseId);
  });
});

describe('MUT-2029: expense and bill backing on a business profile', () => {
  type ReceiptRow = { expenseId: string | null; billId?: string | null; documentKind?: string | null; filingStatus: string };
  const receiptsOf = (store: MemoryLedgerStore) => (store as unknown as { expReceipts: Map<string, ReceiptRow> }).expReceipts;
  const kindOn = async (store: MemoryLedgerStore, expenseId: string, kind: string) => {
    for (const r of receiptsOf(store).values()) if (r.expenseId === expenseId) r.documentKind = kind;
  };

  it('an expense lists its documents; a tax invoice makes its VAT deductible, a receipt proves it; Needs receipt agrees', async () => {
    const { app, store, as, attach, needs, directExpense } = await setup();
    const id = await directExpense('Printer ink');
    expect((await read(await app.request(`/v1/expenses/${id}`, { headers: as }))).backing).toEqual({ state: 'PAID', documents: [], proof: false, vatDeductible: false, awaiting: 'NEEDS_RECEIPT' });
    expect((await attach(id)).status).toBe(200);
    await kindOn(store, id, 'TAX_INVOICE');
    const taxOnly = (await read(await app.request('/v1/expenses', { headers: as }))).items.find((e: Loose) => e.id === id);
    // Recommended answer (pending Basel): a tax invoice alone is not proof of payment, so it stays on Needs receipt.
    expect(taxOnly.backing).toMatchObject({ proof: false, vatDeductible: true, awaiting: 'NEEDS_RECEIPT', documents: [{ kind: 'TAX_INVOICE' }] });
    expect(await needs()).toContain(id);
    await kindOn(store, id, 'TAX_INVOICE_RECEIPT');
    expect((await read(await app.request(`/v1/expenses/${id}`, { headers: as }))).backing).toMatchObject({ proof: true, vatDeductible: true, awaiting: null });
    expect(await needs()).not.toContain(id);
  });

  it('a bill reads To pay, then Partly paid, then Paid', async () => {
    const { app, as, addBill, pay } = await setup();
    const bill = (await addBill()).body;
    expect((await read(await app.request(`/v1/bills/${bill.id}`, { headers: as }))).backing).toEqual({ state: 'TO_PAY', documents: [], vatDeductible: false });
    await pay(bill.id, '100.00');
    expect((await read(await app.request('/v1/bills', { headers: as }))).items[0].backing.state).toBe('PARTLY_PAID');
    await pay(bill.id, '485.00');
    expect((await read(await app.request(`/v1/bills/${bill.id}`, { headers: as }))).backing.state).toBe('PAID');
  });

  it('the VAT summary splits input VAT by tax invoice, adding up to the input figure', async () => {
    const { app, store, as, attach } = await setup();
    const add = async (title: string) => (await read(await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '117.00', currency: 'ILS', title, vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 } }, { ...as, ...idem() })))).id as string;
    const withInvoice = await add('Hosting');
    await add('Snacks');
    await attach(withInvoice);
    await kindOn(store, withInvoice, 'TAX_INVOICE');
    const summary = await read(await app.request('/v1/summaries/vat?from=2026-11-01&to=2026-11-30', { headers: as }));
    expect(summary.currencies[0]).toMatchObject({ inputVat: '34.00', inputVatWithTaxInvoice: '17.00', inputVatWithoutTaxInvoice: '17.00' });
    const rows = await read(await app.request('/v1/summaries/vat/rows?from=2026-11-01&to=2026-11-30&currency=ILS&side=input', { headers: as }));
    expect(rows.items.filter((r: Loose) => r.taxInvoice).map((r: Loose) => r.id)).toEqual([withInvoice]);
  });

  it('To review: a scan read as a bill is offered as To pay on a business profile, never on a personal one', async () => {
    const { app, store, as, on, personal, libraryReceipt } = await setup();
    const id = await libraryReceipt();
    (receiptsOf(store).get(id) as ReceiptRow).documentKind = 'BILL';
    expect((await read(await app.request(`/v1/receipts/${id}`, { headers: as }))).suggest).toBe('BILL');
    expect((await read(await app.request('/v1/receipts?filingStatus=TO_REVIEW', { headers: as }))).items.find((r: Loose) => r.id === id).suggest).toBe('BILL');
    (receiptsOf(store).get(id) as ReceiptRow).documentKind = 'RECEIPT';
    expect((await read(await app.request(`/v1/receipts/${id}`, { headers: as }))).suggest).toBeNull();
    const mine = await read(await app.request('/v1/receipts', { headers: on(personal) }));
    expect(JSON.stringify(mine)).not.toContain('"suggest"');
  });

  it('MUT-2029: GET /v1/entries gives each business expense the same backing and deductible VAT as its single read', async () => {
    const { app, store, as, on, business, personal, directExpense, attach } = await setup();
    const add = async (title: string) => (await read(await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '117.00', currency: 'ILS', title, vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 } }, { ...as, ...idem() })))).id as string;
    const withInvoice = await add('Hosting');
    expect((await attach(withInvoice)).status).toBe(200);
    await kindOn(store, withInvoice, 'TAX_INVOICE_RECEIPT');
    const ids = [withInvoice, await add('Snacks'), await directExpense('Coffee')];
    const feed = (await read(await app.request(`/v1/entries?profileId=${business}`, { headers: as }))).items.filter((e: Loose) => e.kind === 'expense').map((e: Loose) => e.expense);
    expect(feed.map((e: Loose) => e.id).sort()).toEqual([...ids].sort());
    for (const listed of feed) {
      const single = await read(await app.request(`/v1/expenses/${listed.id}`, { headers: as }));
      expect(listed.backing).toBeDefined();
      expect([listed.backing, listed.vat], listed.title).toEqual([single.backing, single.vat]);
    }
    expect(feed.find((e: Loose) => e.id === withInvoice).backing).toMatchObject({ vatDeductible: true, documents: [{ kind: 'TAX_INVOICE_RECEIPT' }] });
    await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '42.00', currency: 'ILS', title: 'Bread' }, { ...on(personal), ...idem() }));
    const mine = await read(await app.request(`/v1/entries?profileId=${personal}`, { headers: on(personal) }));
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0].expense.backing).toBeUndefined();
  });

  it('a personal profile carries no backing on its expenses', async () => {
    const { app, on, personal } = await setup();
    const r = await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '42.00', currency: 'ILS', title: 'Bread' }, { ...on(personal), ...idem() }));
    const id = (await read(r)).id;
    for (const path of ['/v1/expenses', `/v1/expenses/${id}`, `/v1/entries?profileId=${personal}`]) expect(JSON.stringify(await read(await app.request(path, { headers: on(personal) }))), path).not.toContain('"backing"');
  });
});

describe('MUT-2069: a paid bill lists once under receipt=with, as Paid, with its tax invoice', () => {
  type ReceiptRow = { documentKind?: string | null };
  const receiptsOf = (store: MemoryLedgerStore) => (store as unknown as { expReceipts: Map<string, ReceiptRow> }).expReceipts;

  it('its bill payment expense reads the bill’s documents and deductible VAT; Needs receipt still asks for proof (ADR-620)', async () => {
    const { app, store, as, addBill, pay, needs, libraryReceipt, directExpense } = await setup();
    const scan = await libraryReceipt();
    (receiptsOf(store).get(scan) as ReceiptRow).documentKind = 'TAX_INVOICE';
    const bill = (await addBill({ receiptId: scan })).body;
    const bare = await directExpense('Coffee');
    const rows = async () => (await read(await app.request('/v1/expenses?receipt=with', { headers: as }))).items as Loose[];
    // To pay: no expense yet, so nothing under receipt=with.
    expect(await rows()).toEqual([]);
    const paid = await pay(bill.id, '585.00');
    const expenseId = paid.body.allocations[0].postedExpenseId as string;
    const listed = await rows();
    expect(listed.map((e) => e.id)).toEqual([expenseId]);
    expect(listed[0].backing).toEqual({ state: 'PAID', documents: [{ receiptId: scan, kind: 'TAX_INVOICE' }], proof: false, vatDeductible: true, awaiting: 'NEEDS_RECEIPT' });
    expect((await read(await app.request(`/v1/bills/${bill.id}`, { headers: as }))).backing.state).toBe('PAID');
    expect(await needs()).toContain(expenseId);
    expect(await read(await app.request('/v1/expenses?receipt=with&count=only', { headers: as }))).toMatchObject({ count: 1 });
    // Without the filter every expense still lists.
    expect((await read(await app.request('/v1/expenses', { headers: as }))).items.map((e: Loose) => e.id).sort()).toEqual([expenseId, bare].sort());
  });
});
