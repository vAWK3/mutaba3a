import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { ReceiptSuggestion } from '../repositories/ports.js';
import { provisionUser } from './helpers/provision.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `paper-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
const FILE = { filename: 'note.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };

/**
 * MUT-2177 (epic MUT-2175, ADR-643): a bill's and an expense's `linked[]`, the paper link and unlink on a bill, the
 * Matches ranking, the credit-note guard and the Needs receipt rule over HTTP, on the memory store; dark unless LINKED_PAPERS.
 */
async function setup(linkedPapers = true, supplierCredits = true) {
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
    linkedPapers,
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
  const addExpense = async (body: Record<string, unknown> = {}) => {
    const r = await app.request('/v1/expenses', json({ occurredOn: '2026-11-18', amount: '42.00', currency: 'ILS', title: 'Paper', vendor: 'Ramallah Print House', ...body }, { ...as, ...idem() }));
    expect(r.status).toBe(201);
    return read(r);
  };
  /** A READY To-review file, with the kind and reading a person or the reader gave it. */
  const upload = async (kind: string | null, suggested: Partial<ReceiptSuggestion> = {}) => {
    const started = await read(await app.request('/v1/receipts/uploads', json(FILE, { ...as, ...idem() })));
    storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    expect((await app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as })).status).toBe(200);
    const receipt = (await store.expenseReceipts.getById(business, started.receipt.id))!;
    if (Object.keys(suggested).length > 0) expect((await store.expenseReceipts.setSuggested(business, receipt.id, receipt.version, { readerVersion: 't', ...suggested } as never)).kind).toBe('updated');
    if (kind) {
      const fresh = (await store.expenseReceipts.getById(business, receipt.id))!;
      expect((await store.expenseReceipts.setDocumentKind(business, receipt.id, fresh.version, kind as never)).kind).toBe('updated');
    }
    return receipt.id as string;
  };
  const field = <T>(value: T) => ({ value, source: 'ocr', confidence: 0.95 }) as never;
  const link = (billId: string, receiptId: string) => app.request(`/v1/bills/${billId}/papers`, json({ receiptId }, as));
  const unlink = (billId: string, receiptId: string) => app.request(`/v1/bills/${billId}/papers/${receiptId}`, { method: 'DELETE', headers: as });
  const bill = async (id: string) => read(await get(`/v1/bills/${id}`));
  return { app, store, personal, business, as, on, get, addBill, addExpense, upload, field, link, unlink, bill };
}

describe('MUT-2177: LINKED_PAPERS switch', () => {
  it('off: no linked[], the paper routes answer 404, /v1/me does not name it', async () => {
    const h = await setup(false);
    const b = await h.addBill();
    const e = await h.addExpense();
    expect((await h.bill(b.id)).linked).toBeUndefined();
    expect((await read(await h.get(`/v1/expenses/${e.id}`))).linked).toBeUndefined();
    const file = await h.upload('DELIVERY_NOTE');
    expect((await h.link(b.id, file)).status).toBe(404);
    expect((await h.get(`/v1/bills/${b.id}/link-matches`)).status).toBe(404);
    expect((await h.get(`/v1/expenses/${e.id}/link-matches`)).status).toBe(404);
    expect((await read(await h.get('/v1/me'))).user.features).not.toContain('linked_papers');
  });

  it('on: /v1/me names linked_papers and both details carry linked[]', async () => {
    const h = await setup();
    expect((await read(await h.get('/v1/me'))).user.features).toContain('linked_papers');
    const b = await h.addBill();
    expect((await h.bill(b.id)).linked).toEqual([]);
    const e = await h.addExpense();
    expect((await read(await h.get(`/v1/expenses/${e.id}`))).linked).toEqual([]);
  });
});

describe('MUT-2177: a paper linked to a bill', () => {
  it('links a delivery note, shows it in linked[], moves no money, and unlinks it back to To review', async () => {
    const h = await setup();
    const b = await h.addBill();
    const file = await h.upload('DELIVERY_NOTE', { documentNumber: h.field('5534') });
    const res = await h.link(b.id, file);
    expect(res.status).toBe(200);
    const linked = await read(res);
    expect(linked.linked.map((i: Loose) => [i.source, i.kind, i.number, i.amount])).toEqual([['PAPER', 'DELIVERY_NOTE', '5534', null]]);
    const after = await h.bill(b.id);
    expect([after.amount, after.outstanding, after.status, after.version]).toEqual([b.amount, b.outstanding, b.status, b.version]);
    expect(after.linked).toHaveLength(1);
    expect((await h.store.expenseReceipts.getById(h.business, file))?.filingStatus).toBe('FILED');

    const back = await read(await h.unlink(b.id, file));
    expect(back.linked).toEqual([]);
    const row = await h.store.expenseReceipts.getById(h.business, file);
    expect([row?.filingStatus, row?.billId ?? null]).toEqual(['TO_REVIEW', null]);
    // Undo is linking again.
    expect((await h.link(b.id, file)).status).toBe(200);
  });

  it('refuses a filed file, an unknown file, a stranger bill; unlinking a file not on the bill is 404', async () => {
    const h = await setup();
    const b = await h.addBill();
    const other = await h.addBill({ reference: 'INV-2' });
    const file = await h.upload('ORDER');
    expect((await h.link(b.id, file)).status).toBe(200);
    const again = await h.link(other.id, file);
    expect(again.status).toBe(409);
    expect((await read(again)).error.details.reason).toBe('RECEIPT_ALREADY_FILED');
    expect((await h.link(b.id, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await h.link('00000000-0000-4000-8000-000000000000', await h.upload('ORDER'))).status).toBe(404);
    expect((await h.unlink(other.id, file)).status).toBe(404);
  });

  it('a credit note is applied, not filed: 409 USE_SUPPLIER_CREDIT while SUPPLIER_CREDITS is on', async () => {
    const h = await setup();
    const b = await h.addBill();
    const credit = await h.upload('CREDIT_NOTE');
    const res = await h.link(b.id, credit);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('USE_SUPPLIER_CREDIT');
    expect((await h.store.expenseReceipts.getById(h.business, credit))?.filingStatus).toBe('TO_REVIEW');
  });

  it('a bill lists its own file first, then papers in link order', async () => {
    const h = await setup();
    const b = await h.addBill();
    const order = await h.upload('ORDER');
    const bill = await h.upload('BILL');
    expect((await h.link(b.id, order)).status).toBe(200);
    expect((await h.link(b.id, bill)).status).toBe(200);
    expect((await h.bill(b.id)).linked.map((i: Loose) => [i.source, i.kind])).toEqual([['BILL_FILE', 'BILL'], ['PAPER', 'ORDER']]);
  });

  it('read-only access cannot link', async () => {
    const h = await setup();
    const b = await h.addBill();
    const file = await h.upload('ORDER');
    const res = await h.app.request(`/v1/bills/${b.id}/papers`, json({ receiptId: file }, { ...h.as, cookie: '' }));
    expect([401, 403]).toContain(res.status);
  });
});

describe('MUT-2177: a bill’s payments and credits', () => {
  it('MUT-2177: linked[] shows a payment’s receipt and an applied supplier credit, and drops the credit once reversed', async () => {
    const h = await setup();
    const b = await h.addBill();
    const paid = await h.app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '1000.00', paidOn: '2026-12-01', method: 'BANK', allocations: [{ billId: b.id, amount: '1000.00' }] }, { ...h.as, ...idem() }));
    expect(paid.status).toBe(201);
    const payment = await read(paid);
    const receipt = await h.upload('RECEIPT');
    expect((await h.app.request(`/v1/receipts/${receipt}/file`, json({ expenseId: payment.allocations[0].postedExpenseId }, { ...h.as, ...idem() }))).status).toBe(200);
    const note = await h.upload('CREDIT_NOTE');
    const made = await h.app.request('/v1/supplier-credits', json({ receiptId: note, vendor: 'Ramallah Print House', currency: 'ILS', amount: '100.00', issueDate: '2026-12-02', reference: 'CN-7', apply: { billId: b.id, amount: '100.00' } }, { ...h.as, ...idem() }));
    expect(made.status, await made.clone().text()).toBe(201);
    const credit = await read(made);
    const rows = async () => (await h.bill(b.id)).linked.map((i: Loose) => [i.source, i.receiptId, i.billPaymentId, i.creditId, i.amount]);
    expect(await rows()).toEqual([
      ['PAYMENT_RECEIPT', receipt, payment.id, null, null],
      ['CREDIT', note, null, credit.id, '100.00'],
    ]);
    const reversed = await h.app.request(`/v1/supplier-credits/${credit.id}/applications/${credit.applications[0].id}/reverse`, { method: 'POST', headers: { ...h.as, ...idem() } });
    expect(reversed.status, await reversed.clone().text()).toBe(200);
    expect(await rows()).toEqual([['PAYMENT_RECEIPT', receipt, payment.id, null, null]]);
  });
});

describe('MUT-2177: Matches', () => {
  it('ranks To-review files for a bill: number, then supplier and amount, then recent; credit notes and strangers left out', async () => {
    const h = await setup();
    const b = await h.addBill();
    const byNumber = await h.upload('DELIVERY_NOTE', { vendorName: h.field('Ramallah Print House'), documentNumber: h.field('12345') });
    const byAmount = await h.upload('ORDER', { vendorName: h.field('Ramallah Print House'), totalMinor: h.field('117000'), currency: h.field('ILS'), date: h.field('2026-02-01') });
    const recent = await h.upload('ORDER', { vendorName: h.field('Ramallah Print House'), date: h.field('2026-11-25') });
    await h.upload('ORDER', { vendorName: h.field('Somebody Else'), date: h.field('2026-11-25') });
    await h.upload('CREDIT_NOTE', { vendorName: h.field('Ramallah Print House'), date: h.field('2026-11-25') });
    const res = await read(await h.get(`/v1/bills/${b.id}/link-matches`));
    expect(res.items.map((i: Loose) => [i.receipt.id, i.matchedBy])).toEqual([[byNumber, 'number'], [byAmount, 'party_amount'], [recent, 'recent']]);
  });

  it('ranks for an expense, by supplier and amount or date', async () => {
    const h = await setup();
    const e = await h.addExpense({ amount: '42.00' });
    const near = await h.upload('DELIVERY_NOTE', { vendorName: h.field('Ramallah Print House'), date: h.field('2026-11-20') });
    const res = await read(await h.get(`/v1/expenses/${e.id}/link-matches`));
    expect(res.items.map((i: Loose) => [i.receipt.id, i.matchedBy])).toEqual([[near, 'recent']]);
  });
});

describe('MUT-2177: an expense\'s papers and the Needs receipt rule', () => {
  it('a delivery note filed on an expense shows in linked[] and never clears Needs receipt; a receipt does', async () => {
    const h = await setup();
    const e = await h.addExpense();
    const needs = async () => ((await read(await h.get('/v1/expenses/needs-receipt'))).groups as Loose[]).flatMap((g) => g.items.map((x: Loose) => x.id as string));
    expect(await needs()).toContain(e.id);
    const note = await h.upload('DELIVERY_NOTE');
    expect((await h.app.request(`/v1/receipts/${note}/file`, json({ expenseId: e.id }, { ...h.as, ...idem() }))).status).toBe(200);
    const detail = await read(await h.get(`/v1/expenses/${e.id}`));
    expect(detail.linked.map((i: Loose) => [i.source, i.kind])).toEqual([['PAPER', 'DELIVERY_NOTE']]);
    expect(await needs()).toContain(e.id);
    const order = await h.upload('ORDER');
    expect((await h.app.request(`/v1/receipts/${order}/file`, json({ expenseId: e.id }, { ...h.as, ...idem() }))).status).toBe(200);
    expect(await needs()).toContain(e.id);
    const receipt = await h.upload('RECEIPT');
    expect((await h.app.request(`/v1/receipts/${receipt}/file`, json({ expenseId: e.id }, { ...h.as, ...idem() }))).status).toBe(200);
    expect(await needs()).not.toContain(e.id);
    // The expense's own receipt stays in its own block, not repeated in linked[].
    expect((await read(await h.get(`/v1/expenses/${e.id}`))).linked.map((i: Loose) => i.kind).sort()).toEqual(['DELIVERY_NOTE', 'ORDER']);
  });

  it('an OTHER file is no longer proof of payment (MUT-2177)', async () => {
    const h = await setup();
    const e = await h.addExpense();
    const other = await h.upload('OTHER');
    expect((await h.app.request(`/v1/receipts/${other}/file`, json({ expenseId: e.id }, { ...h.as, ...idem() }))).status).toBe(200);
    expect(((await read(await h.get('/v1/expenses/needs-receipt'))).groups as Loose[]).flatMap((g) => g.items.map((x: Loose) => x.id as string))).toContain(e.id);
  });
});
