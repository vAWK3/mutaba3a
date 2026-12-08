import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1468 (epic MUT-1402): "Not paid yet" on an expense already logged. POST /v1/expenses/{id}/make-bill makes it a
 * bill in one step, its receipts follow, and the money is counted once: out of the spent totals, into payables, and
 * the VAT summary counts the bill (by its date) instead of the expense, never both. Then paying the bill posts the spend.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `make-bill-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
const FILE = { filename: 'toner.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };

async function setup() {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-11-20T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: 'test-admin-token-with-at-least-32-characters',
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `make-bill${++seq}@studio.ps`;
  const created = await provisionUser(app, { email, displayName: 'Lina Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const personal = created.personalProfile.id as string;
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const on = (profile: string) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN });
  const business = (await read(await app.request('/v1/profiles', json({ name: `Studio ${++seq}`, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...on(personal), ...idem() })))).id as string;
  const as = on(business);

  const addExpense = async (body: Record<string, unknown> = {}, profile = business) => {
    const r = await app.request('/v1/expenses', json({ occurredOn: '2026-11-10', amount: '1170.00', currency: 'ILS', title: 'Printer toner', vendor: 'Ramallah Office Supply', notes: 'Two boxes', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 }, allocationNumber: '123456789', ...body }, { ...on(profile), ...idem() }));
    expect(r.status).toBe(201);
    return read(r);
  };
  const makeBill = (expense: { id: string; version: number }, body: Record<string, unknown> = { dueDate: '2026-12-10' }, headers: Record<string, string> = idem(), profile = business) =>
    app.request(`/v1/expenses/${expense.id}/make-bill`, json(body, { ...on(profile), 'if-match': String(expense.version), ...headers }));
  const attach = async (expenseId: string, finish = true) => {
    const started = await read(await app.request(`/v1/expenses/${expenseId}/receipts`, json(FILE, as)));
    storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    if (finish) expect((await app.request(`/v1/expenses/${expenseId}/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as })).status).toBe(200);
    return started.receipt.id as string;
  };
  const spent = async () => (await read(await app.request('/v1/summaries/expenses?from=2026-11-01&to=2026-11-30', { headers: as }))).currencies as Loose[];
  const payables = async () => (await read(await app.request('/v1/summaries/payables', { headers: as }))).currencies as Loose[];
  const vat = async () => (await read(await app.request('/v1/summaries/vat?from=2026-11-01&to=2026-11-30', { headers: as }))).currencies as Loose[];
  return { app, store, clock, personal, business, as, on, addExpense, makeBill, attach, spent, payables, vat };
}

describe('MUT-1468: make-bill', () => {
  it('makes the expense a bill: everything carries over, the receipt follows, the expense is gone', async () => {
    const { app, as, addExpense, makeBill, attach } = await setup();
    const expense = await addExpense();
    const receiptId = await attach(expense.id);
    const res = await makeBill(expense, { dueDate: '2026-12-10', reference: 'INV-42' });
    expect(res.status).toBe(201);
    const bill = await read(res);
    expect(bill).toMatchObject({
      vendor: 'Ramallah Office Supply',
      vendorId: expense.vendorId,
      currency: 'ILS',
      amount: '1170.00',
      vat: expense.vat,
      allocationNumber: '123456789',
      issueDate: '2026-11-10',
      dueDate: '2026-12-10',
      title: 'Printer toner',
      notes: 'Two boxes',
      reference: 'INV-42',
      status: 'OPEN',
      receiptIds: [receiptId],
    });
    expect((await app.request(`/v1/expenses/${expense.id}`, { headers: as })).status).toBe(404);
    const detail = await read(await app.request(`/v1/bills/${bill.id}`, { headers: as }));
    expect(detail.receipts.map((r: Loose) => r.id)).toEqual([receiptId]);
  });

  it('counts the money once: out of spent, into payables, VAT by the bill; paying it posts the spend once', async () => {
    const { app, as, addExpense, makeBill, spent, payables, vat } = await setup();
    const expense = await addExpense();
    expect(await spent()).toMatchObject([{ currency: 'ILS', total: '1170.00', count: 1 }]);
    expect(await payables()).toEqual([]);
    const vatBefore = await vat();
    expect(vatBefore).toMatchObject([{ currency: 'ILS', inputVat: '170.00' }]);

    const bill = await read(await makeBill(expense));
    expect(await spent()).toEqual([]);
    expect(await payables()).toMatchObject([{ currency: 'ILS', outstanding: '1170.00', openBills: 1 }]);
    expect(await vat()).toEqual(vatBefore);

    const paid = await app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '1170.00', paidOn: '2026-11-20', method: 'CARD', allocations: [{ billId: bill.id, amount: '1170.00' }] }, { ...as, ...idem() }));
    expect(paid.status).toBe(201);
    expect(await spent()).toMatchObject([{ currency: 'ILS', total: '1170.00', count: 1 }]);
    expect(await payables()).toEqual([]);
    expect(await vat()).toEqual(vatBefore);
    const posted = (await read(await app.request('/v1/expenses', { headers: as }))).items as Loose[];
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ paidWith: 'CARD', allocationNumber: '123456789', postedBy: { billId: bill.id } });
  });

  it('a retry with the same Idempotency-Key answers the same bill; a new key on the deleted expense is 404', async () => {
    const { app, as, addExpense, makeBill } = await setup();
    const expense = await addExpense();
    const key = idem();
    const first = await makeBill(expense, { dueDate: '2026-12-10' }, key);
    const again = await makeBill(expense, { dueDate: '2026-12-10' }, key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect((await read(again)).id).toBe((await read(first)).id);
    expect((await read(await app.request('/v1/bills', { headers: as }))).items).toHaveLength(1);
    expect((await makeBill(expense)).status).toBe(404);
  });

  it('refuses with 409 and a reason, writing nothing', async () => {
    const { app, store, as, personal, addExpense, makeBill, attach } = await setup();
    const refusal = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason });

    const onPersonal = await addExpense({ vat: null, allocationNumber: null }, personal);
    expect(await refusal(await makeBill(onPersonal, { dueDate: '2026-12-10' }, idem(), personal))).toEqual({ status: 409, reason: 'NOT_A_BUSINESS' });

    // Customers and matters are written by Malafat or the import, not a session: set the links on the rows directly.
    const forClient = await addExpense();
    Object.assign(store['exps'].get(forClient.id) as Loose, { customerId: crypto.randomUUID() });
    expect(await refusal(await makeBill(forClient))).toEqual({ status: 409, reason: 'LINKED_TO_CUSTOMER' });
    const forMatter = await addExpense();
    Object.assign(store['exps'].get(forMatter.id) as Loose, { projectId: crypto.randomUUID() });
    expect(await refusal(await makeBill(forMatter))).toEqual({ status: 409, reason: 'LINKED_TO_PROJECT' });
    const waiting = await addExpense();
    Object.assign(store['exps'].get(waiting.id) as Loose, { approval: 'PENDING' });
    expect(await refusal(await makeBill(waiting))).toEqual({ status: 409, reason: 'NOT_APPROVED' });

    const stale = await addExpense();
    expect(await refusal(await makeBill({ id: stale.id, version: stale.version + 1 }))).toEqual({ status: 409, reason: 'VERSION_MISMATCH' });

    const fromStatement = await addExpense();
    Object.assign(store['exps'].get(fromStatement.id) as Loose, { statementConfirmId: crypto.randomUUID() });
    expect(await refusal(await makeBill(fromStatement))).toEqual({ status: 409, reason: 'FROM_STATEMENT' });

    const uploading = await addExpense();
    await attach(uploading.id, false);
    expect(await refusal(await makeBill(uploading))).toEqual({ status: 409, reason: 'RECEIPT_NOT_READY' });

    const noVendor = await addExpense({ vendor: undefined });
    const novendor = await makeBill(noVendor);
    expect(novendor.status).toBe(422);
    expect((await read(novendor)).error.details.reason).toBe('VENDOR_REQUIRED');

    const early = await addExpense();
    const before = await makeBill(early, { dueDate: '2026-11-01' });
    expect(before.status).toBe(422);
    expect((await read(before)).error.details.reason).toBe('DUE_BEFORE_ISSUE');

    expect((await read(await app.request('/v1/bills', { headers: as }))).items).toEqual([]);
  });

  it('a bill payment’s expense is POSTED_BY_BILL; a closed month is 409 PERIOD_CLOSED', async () => {
    const { app, store, business, as, addExpense, makeBill } = await setup();
    const bill = await read(await app.request('/v1/bills', json({ vendor: 'Landlord', currency: 'ILS', amount: '500.00', issueDate: '2026-11-01', dueDate: '2026-11-30' }, { ...as, ...idem() })));
    await app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '500.00', paidOn: '2026-11-15', method: 'BANK', allocations: [{ billId: bill.id, amount: '500.00' }] }, { ...as, ...idem() }));
    const posted = ((await read(await app.request('/v1/expenses', { headers: as }))).items as Loose[])[0];
    const res = await makeBill(posted);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('POSTED_BY_BILL');

    const october = await addExpense({ occurredOn: '2026-10-20' });
    expect((await store.organizations.closeMonth(business, '2026-10', null, new Date('2026-11-20T09:00:00Z'), { actorId: null, requestId: null })).kind).toBe('closed');
    const closed = await makeBill(october, { dueDate: '2026-11-19' });
    expect(closed.status).toBe(409);
    expect((await read(closed)).error.code).toBe('PERIOD_CLOSED');
  });
});

describe('MUT-1468: the profile’s bill due days', () => {
  const patch = (app: Loose, on: Loose, profileId: string, version: number, body: unknown) =>
    app.request(`/v1/profiles/${profileId}`, json(body, { ...on, 'if-match': String(version) }, 'PATCH'));
  const profilesOf = async (app: Loose, headers: Loose) => new Map(((await read(await app.request('/v1/me', { headers }))).profiles as Loose[]).map((p) => [p.id, p]));

  it('reads 30 by default, an owner sets 0..365 on a Business profile, and it reads back', async () => {
    const { app, business, as } = await setup();
    const before = (await profilesOf(app, as)).get(business);
    expect(before.billTermDays).toBe(30);
    const res = await patch(app, as, business, before.version, { billTermDays: 45 });
    expect(res.status).toBe(200);
    expect((await read(res)).profile.billTermDays).toBe(45);
    expect((await profilesOf(app, as)).get(business).billTermDays).toBe(45);
    const zero = await patch(app, as, business, before.version + 1, { billTermDays: 0 });
    expect(zero.status).toBe(200);
  });

  it('refuses out of range (422) and on a Personal profile (409 NOT_BUSINESS)', async () => {
    const { app, business, personal, as, on } = await setup();
    const profiles = await profilesOf(app, as);
    for (const bad of [-1, 366, 1.5]) expect((await patch(app, as, business, profiles.get(business).version, { billTermDays: bad })).status, String(bad)).toBe(422);
    const res = await patch(app, on(personal), personal, profiles.get(personal).version, { billTermDays: 10 });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('NOT_BUSINESS');
  });
});
