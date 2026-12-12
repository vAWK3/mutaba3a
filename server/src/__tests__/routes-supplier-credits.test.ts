import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { ReceiptSuggestion } from '../repositories/ports.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1800 (epic MUT-1402, ADR-529): supplier credits over HTTP: made from a credit note, applied to a bill or an expense
 * or kept open on the supplier, undone; a bill's outstanding net of them everywhere it is read; dark unless SUPPLIER_CREDITS.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `credit-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
const FILE = { filename: 'zikui.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };

async function setup(supplierCredits = true) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-12-12T09:00:00Z') };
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
    supplierCredits,
    reviewInbox: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `credits${++seq}@studio.ps`;
  const created = await provisionUser(app, { email, displayName: 'Lina Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const personal = created.personalProfile.id as string;
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const on = (profile: string) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN });
  const business = (await read(await app.request('/v1/profiles', json({ name: `Studio ${++seq}`, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...on(personal), ...idem() })))).id as string;
  const as = on(business);
  const get = async (path: string, profile = business) => app.request(path, { headers: on(profile) });

  const addBill = async (body: Record<string, unknown> = {}) => {
    const r = await app.request('/v1/bills', json({ vendor: 'Ramallah Print House', currency: 'ILS', amount: '1170.00', issueDate: '2026-11-20', dueDate: '2026-12-20', reference: 'INV-12345', ...body }, { ...as, ...idem() }));
    expect(r.status).toBe(201);
    return read(r);
  };
  /** A READY library receipt the reader took for a credit note (MUT-1799). */
  const creditNote = async (suggested: Partial<ReceiptSuggestion> = {}, kind = 'CREDIT_NOTE') => {
    const started = await read(await app.request('/v1/receipts/uploads', json(FILE, { ...as, ...idem() })));
    storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    expect((await app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as })).status).toBe(200);
    const receipt = (await store.expenseReceipts.getById(business, started.receipt.id))!;
    const s = { readerVersion: 't', documentKind: { value: kind, source: 'ocr', confidence: 0.95 }, vendorName: { value: 'Ramallah Print House', source: 'ocr', confidence: 0.9 }, currency: { value: 'ILS', source: 'ocr', confidence: 0.9 }, totalMinor: { value: '-11700', source: 'ocr', confidence: 0.9 }, date: { value: '2026-12-05', source: 'ocr', confidence: 0.9 }, referencedNumber: { value: '12345', source: 'ocr', confidence: 0.9 }, ...suggested };
    expect((await store.expenseReceipts.setSuggested(business, receipt.id, receipt.version, s as never)).kind).toBe('updated');
    return receipt.id as string;
  };
  const make = async (receiptId: string, body: Record<string, unknown> = {}) =>
    app.request('/v1/supplier-credits', json({ receiptId, vendor: 'Ramallah Print House', currency: 'ILS', amount: '117.00', issueDate: '2026-12-05', reference: 'CN-9', referencedNumber: '12345', ...body }, { ...as, ...idem() }));
  const apply = async (credit: { id: string; version: number }, body: Record<string, unknown>) => app.request(`/v1/supplier-credits/${credit.id}/applications`, json(body, { ...as, ...idem(), 'if-match': String(credit.version) }));
  const undo = async (creditId: string, applicationId: string) => app.request(`/v1/supplier-credits/${creditId}/applications/${applicationId}/reverse`, { method: 'POST', headers: as });
  const bill = async (id: string) => read(await get(`/v1/bills/${id}`));
  return { app, store, personal, business, as, on, get, addBill, creditNote, make, apply, undo, bill };
}

describe('MUT-1800: SUPPLIER_CREDITS switch', () => {
  it('off: every route answers 404, /v1/me does not name it, a bill\'s detail has no credit fields', async () => {
    const { get, app, as, addBill } = await setup(false);
    for (const path of ['/v1/supplier-credits', '/v1/supplier-credits/suggest?receiptId=00000000-0000-4000-8000-000000000000', '/v1/supplier-credits/00000000-0000-4000-8000-000000000000']) expect((await get(path)).status, path).toBe(404);
    expect((await app.request('/v1/supplier-credits', json({}, as))).status).toBe(404);
    expect((await read(await get('/v1/me'))).user.features).not.toContain('supplier_credits');
    const b = await addBill();
    const detail = await read(await get(`/v1/bills/${b.id}`));
    expect(detail.credited).toBe('0.00');
    expect(detail).not.toHaveProperty('credits');
  });

  it('on: /v1/me names supplier_credits', async () => {
    const { get } = await setup();
    expect((await read(await get('/v1/me'))).user.features).toContain('supplier_credits');
  });
});

describe('MUT-1800: suggest, make and apply', () => {
  it('the bill the credit note names is suggested first; nothing applies until the person confirms', async () => {
    const { get, addBill, creditNote, bill } = await setup();
    const named = await addBill({ issueDate: '2026-06-01', dueDate: '2026-07-01' });
    const near = await addBill({ reference: null, amount: '120.00' });
    const receiptId = await creditNote();
    const s = await read(await get(`/v1/supplier-credits/suggest?receiptId=${receiptId}`));
    expect(s.read).toMatchObject({ vendor: 'Ramallah Print House', currency: 'ILS', amount: '117.00', issueDate: '2026-12-05', referencedNumber: '12345' });
    expect(s.creditId).toBeNull();
    expect(s.suggestions.map((x: Loose) => [x.target.id, x.matchedBy])).toEqual([
      [named.id, 'reference'],
      [near.id, 'vendor_amount'],
    ]);
    expect((await bill(named.id)).outstanding).toBe('1170.00');
  });

  it('a credit applied to the bill lowers its outstanding, files the credit note out of To review, and shows as a line', async () => {
    const { store, business, addBill, creditNote, make, bill } = await setup();
    const b = await addBill();
    const receiptId = await creditNote();
    const r = await make(receiptId, { apply: { billId: b.id, amount: '117.00' } });
    expect(r.status).toBe(201);
    const credit = await read(r);
    expect(credit).toMatchObject({ amount: '117.00', applied: '117.00', left: '0.00', status: 'APPLIED', receiptId, applications: [{ target: { kind: 'bill', id: b.id }, amount: '117.00', appliedOn: '2026-12-05', reversedAt: null }] });
    const detail = await bill(b.id);
    expect(detail).toMatchObject({ credited: '117.00', outstanding: '1053.00', paymentState: 'PARTIAL', status: 'OPEN', credits: [{ creditId: credit.id, reference: 'CN-9', amount: '117.00', receiptId }], creditLeft: [] });
    expect(await store.expenseReceipts.getById(business, receiptId)).toMatchObject({ filingStatus: 'FILED', supplierCreditId: credit.id });
    const audit = (await store.audit.list(business, {}, { limit: 50, cursor: null })).items.filter((e) => e.entityType === 'supplier_credit').map((e) => e.action).sort();
    expect(audit).toEqual(['supplier_credit.applied', 'supplier_credit.created']);
  });

  it('MUT-1826: applied in part, the credit note stays in To review showing what is left; the rest applies through its credit, or Keep files it', async () => {
    const { store, business, get, as, app, addBill, creditNote, make, apply, bill } = await setup();
    const small = await addBill({ amount: '50.00', reference: null });
    const rest = await addBill({ amount: '200.00', reference: null });
    const receiptId = await creditNote();
    const credit = await read(await make(receiptId, { apply: { billId: small.id, amount: '50.00' } }));
    expect(credit).toMatchObject({ applied: '50.00', left: '67.00', status: 'OPEN' });
    expect(await store.expenseReceipts.getById(business, receiptId)).toMatchObject({ filingStatus: 'TO_REVIEW', supplierCreditId: credit.id });
    const row = (await read(await get('/v1/review'))).items.find((i: Loose) => i.opens.id === receiptId);
    expect(row).toMatchObject({ kind: 'CREDIT_NOTE', creditLeft: { amountMinor: '6700', currency: 'ILS' } });
    // The suggestions now speak for the credit: what is left, and the version its next application needs.
    const suggest = await read(await get(`/v1/supplier-credits/suggest?receiptId=${receiptId}`));
    expect(suggest).toMatchObject({ creditId: credit.id, creditVersion: credit.version, read: { amount: '67.00', vendor: 'Ramallah Print House' } });
    expect(suggest.suggestions.map((x: Loose) => x.target.id)).toContain(rest.id);
    // The second part goes through the credit; the last of it files the note and the row leaves To review.
    const second = await apply(credit, { billId: rest.id, amount: '67.00' });
    expect(second.status).toBe(201);
    expect(await read(second)).toMatchObject({ left: '0.00', status: 'APPLIED' });
    expect((await read(await get('/v1/review'))).items.some((i: Loose) => i.opens.id === receiptId)).toBe(false);
    expect(await bill(rest.id)).toMatchObject({ credited: '67.00', outstanding: '133.00' });

    // Keep on another credit applied in part files it (twice is harmless; an unknown credit is 404).
    const other = await creditNote();
    const partial = await read(await make(other, { apply: { billId: rest.id, amount: '10.00' } }));
    const kept = await app.request(`/v1/supplier-credits/${partial.id}/keep`, { method: 'POST', headers: as });
    expect(kept.status).toBe(200);
    expect(await read(kept)).toMatchObject({ left: '107.00', status: 'OPEN' });
    expect(await store.expenseReceipts.getById(business, other)).toMatchObject({ filingStatus: 'FILED' });
    expect((await app.request(`/v1/supplier-credits/${partial.id}/keep`, { method: 'POST', headers: as })).status).toBe(200);
    expect((await app.request('/v1/supplier-credits/00000000-0000-4000-8000-000000000000/keep', { method: 'POST', headers: as })).status).toBe(404);
    const audit = (await store.audit.list(business, {}, { limit: 80, cursor: null })).items.filter((e) => e.action === 'supplier_credit.kept');
    expect(audit.length).toBe(2);
  });

  it('kept open on the supplier, then applied to a later bill (If-Match); over the left, another currency, a stale version are refused', async () => {
    const { get, addBill, creditNote, make, apply, bill } = await setup();
    const credit = await read(await make(await creditNote()));
    expect(credit).toMatchObject({ status: 'OPEN', left: '117.00', applications: [] });
    const later = await addBill({ amount: '50.00', reference: null, issueDate: '2026-12-10', dueDate: '2027-01-10' });
    expect((await bill(later.id)).creditLeft).toEqual([{ currency: 'ILS', amount: '117.00' }]);
    const over = await apply(credit, { billId: later.id, amount: '60.00' });
    expect(over.status).toBe(409);
    expect((await read(over)).error.details).toEqual({ reason: 'AMOUNT_OVER_LEFT', left: '50.00' });
    const usd = await addBill({ currency: 'USD', amount: '50.00' });
    expect((await read(await apply(credit, { billId: usd.id, amount: '1.00' }))).error.details.reason).toBe('CURRENCY_MISMATCH');
    expect((await apply({ ...credit, version: 9 }, { billId: later.id, amount: '1.00' })).status).toBe(409);
    expect((await apply(credit, { amount: '1.00' })).status).toBe(422);
    const applied = await apply(credit, { billId: later.id, amount: '50.00' });
    expect(applied.status).toBe(201);
    expect(await read(applied)).toMatchObject({ applied: '50.00', left: '67.00', status: 'OPEN', version: 2 });
    expect(await bill(later.id)).toMatchObject({ outstanding: '0.00', status: 'SETTLED', paymentState: 'SETTLED', creditLeft: [{ currency: 'ILS', amount: '67.00' }] });
    const list = await read(await get('/v1/supplier-credits?status=OPEN'));
    expect(list.items.map((x: Loose) => x.id)).toEqual([credit.id]);
  });

  it('undo keeps the row and restores the bill; undoing again changes nothing', async () => {
    const { addBill, creditNote, make, undo, bill } = await setup();
    const b = await addBill({ amount: '117.00' });
    const credit = await read(await make(await creditNote(), { apply: { billId: b.id, amount: '117.00' } }));
    expect((await bill(b.id)).status).toBe('SETTLED');
    const appId = credit.applications[0].id;
    const r = await undo(credit.id, appId);
    expect(r.status).toBe(200);
    const after = await read(r);
    expect(after).toMatchObject({ applied: '0.00', status: 'OPEN', applications: [{ id: appId, reversedAt: expect.any(String) }] });
    expect(await bill(b.id)).toMatchObject({ status: 'OPEN', outstanding: '117.00', credits: [] });
    expect((await undo(credit.id, appId)).status).toBe(200);
  });

  it('a bill with a credit: payments pay only the net, and it is not deleted until the credit is undone', async () => {
    const { app, as, addBill, creditNote, make, undo } = await setup();
    const b = await addBill();
    const credit = await read(await make(await creditNote(), { apply: { billId: b.id, amount: '117.00' } }));
    const pay = (amount: string) => app.request('/v1/bill-payments', json({ currency: 'ILS', amount, paidOn: '2026-12-10', method: 'BANK', allocations: [{ billId: b.id, amount }] }, { ...as, ...idem() }));
    const tooMuch = await pay('1170.00');
    expect(tooMuch.status).toBe(422);
    expect((await read(tooMuch)).error.details).toMatchObject({ reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', outstanding: '1053.00' });
    const del = await app.request(`/v1/bills/${b.id}`, { method: 'DELETE', headers: as });
    expect(del.status).toBe(409);
    expect((await read(del)).error.details.reason).toBe('BILL_HAS_CREDITS');
    expect((await undo(credit.id, credit.applications[0].id)).status).toBe(200);
    expect((await app.request(`/v1/bills/${b.id}`, { method: 'DELETE', headers: as })).status).toBe(204);
  });

  it('an expense shows the credits set against it; its receipt-filed credit note is the first suggestion', async () => {
    const { app, as, get, creditNote, make, apply } = await setup();
    const e = await read(await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '300.00', currency: 'ILS', title: 'Paper', vendor: 'Ramallah Print House' }, { ...as, ...idem() })));
    const receiptId = await creditNote({ referencedNumber: undefined });
    const s = await read(await get(`/v1/supplier-credits/suggest?receiptId=${receiptId}`));
    expect(s.suggestions.map((x: Loose) => [x.target, x.matchedBy])).toEqual([[{ kind: 'expense', id: e.id }, 'vendor_amount']]);
    const credit = await read(await make(receiptId, { referencedNumber: null }));
    expect((await read(await apply(credit, { expenseId: e.id, amount: '301.00' }))).error.details).toEqual({ reason: 'AMOUNT_OVER_LEFT', left: '117.00' });
    expect((await apply(credit, { expenseId: e.id, amount: '117.00' })).status).toBe(201);
    expect((await read(await get(`/v1/expenses/${e.id}`))).credits).toMatchObject([{ creditId: credit.id, amount: '117.00', receiptId }]);
    const byCredit = await read(await get(`/v1/supplier-credits/suggest?creditId=${credit.id}`));
    expect(byCredit.creditId).toBe(credit.id);
  });

  it('a receipt makes one credit; a receipt that is not a credit note makes none; a retry with the same key answers the same credit', async () => {
    const { app, as, creditNote, make } = await setup();
    const receiptId = await creditNote();
    const body = json({ receiptId, vendor: 'Ramallah Print House', currency: 'ILS', amount: '117.00', issueDate: '2026-12-05' }, { ...as, 'idempotency-key': 'same-credit-key-1' });
    const first = await read(await app.request('/v1/supplier-credits', body));
    const replay = await read(await app.request('/v1/supplier-credits', body));
    expect(replay.id).toBe(first.id);
    const again = await make(receiptId);
    expect(again.status).toBe(409);
    expect((await read(again)).error.details).toMatchObject({ reason: 'RECEIPT_HAS_CREDIT', creditId: first.id });
    const invoice = await make(await creditNote({}, 'TAX_INVOICE'));
    expect((await read(invoice)).error.details.reason).toBe('RECEIPT_NOT_CREDIT_NOTE');
    expect((await make(receiptId, { amount: '0.00' })).status).toBe(422);
    expect((await make(receiptId, { vendor: ' ' })).status).toBe(422);
  });

  it('a Personal profile has no supplier credits (409 NOT_A_BUSINESS)', async () => {
    const { get, personal } = await setup();
    const r = await get('/v1/supplier-credits', personal);
    expect(r.status).toBe(409);
    expect((await read(r)).error.details.reason).toBe('NOT_A_BUSINESS');
  });
});

describe('MUT-1810: a credit applied to a paid expense lowers spend on the credit note\'s date', () => {
  it('that month\'s spend goes down under the expense\'s category; the expense\'s month is unchanged; undo restores; a bill\'s credit changes nothing', async () => {
    const { app, as, get, addBill, creditNote, make, apply, undo } = await setup();
    const category = (await read(await get('/v1/expense-categories'))).items[0].id as string;
    const e = await read(await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '1000.00', currency: 'ILS', title: 'Paper', vendor: 'Ramallah Print House', categoryId: category }, { ...as, ...idem() })));
    const spent = async () => {
      const s = await read(await get('/v1/summaries/activity?from=2026-11-01&to=2026-12-31&bucket=month'));
      const month = (m: string) => s.history.find((h: Loose) => h.month === m).currencies.find((c: Loose) => c.currency === 'ILS') ?? null;
      return { nov: month('2026-11')?.spent ?? null, dec: month('2026-12')?.spent ?? null, decCategory: month('2026-12')?.byCategory ?? [] };
    };
    const december = async () => (await read(await get('/v1/summaries/expenses?from=2026-12-01&to=2026-12-31'))).currencies;
    expect(await spent()).toEqual({ nov: '1000.00', dec: null, decCategory: [] });

    const credit = await read(await make(await creditNote({ referencedNumber: undefined }), { amount: '200.00', referencedNumber: null }));
    const applied = await read(await apply(credit, { expenseId: e.id, amount: '200.00' }));
    expect(await spent()).toEqual({ nov: '1000.00', dec: '-200.00', decCategory: [{ categoryId: category, total: '-200.00', count: 0 }] });
    expect(await december()).toEqual([{ currency: 'ILS', total: '-200.00', count: 0, byCategory: [{ categoryId: category, total: '-200.00', count: 0 }], byCustomer: [{ customerId: null, total: '-200.00', count: 0 }] }]);
    expect((await read(await get('/v1/summaries/expenses?from=2026-11-01&to=2026-11-30'))).currencies[0]).toMatchObject({ total: '1000.00', count: 1 });

    expect((await undo(credit.id, applied.applications[0].id)).status).toBe(200);
    expect(await spent()).toEqual({ nov: '1000.00', dec: null, decCategory: [] });
    expect(await december()).toEqual([]);

    const b = await addBill();
    await make(await creditNote(), { apply: { billId: b.id, amount: '117.00' } });
    expect(await spent()).toEqual({ nov: '1000.00', dec: null, decCategory: [] });
  });

  it('applying a credit dated in a closed month to an expense is refused (PERIOD_CLOSED); a bill\'s is not', async () => {
    const { app, as, store, business, addBill, creditNote, make, apply } = await setup();
    const e = await read(await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '1000.00', currency: 'ILS', title: 'Paper', vendor: 'Ramallah Print House' }, { ...as, ...idem() })));
    const credit = await read(await make(await creditNote({ referencedNumber: undefined }), { amount: '200.00', issueDate: '2026-10-05', referencedNumber: null }));
    // Month close is a firm's door (/v1/close); the lock it sets is the store's, which every profile's writes honour.
    expect(await store.organizations.closeMonth(business, '2026-10', null, new Date(), { actorId: null, requestId: null })).toMatchObject({ kind: 'closed' });
    const r = await apply(credit, { expenseId: e.id, amount: '100.00' });
    expect(r.status).toBe(409);
    expect((await read(r)).error.code).toBe('PERIOD_CLOSED');
    const b = await addBill({ issueDate: '2026-11-20' });
    expect((await apply(credit, { billId: b.id, amount: '100.00' })).status).toBe(201);
  });
});
