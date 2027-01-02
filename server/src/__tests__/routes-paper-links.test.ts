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

describe('MUT-2178: Link to… picker read', () => {
  it('ranks the match first, groups the rest, filters by q, 404 while off', async () => {
    const h = await setup();
    const bill = await h.addBill();
    await h.addBill({ vendor: 'Other Supplier', reference: 'X-9', amount: '10.00' });
    const expense = await h.addExpense();
    const rid = await h.upload('DELIVERY_NOTE', { vendorName: h.field('Ramallah Print House'), documentNumber: h.field('12345') });
    const all = await read(await h.get(`/v1/receipts/${rid}/link-targets`));
    expect(all.matches[0]).toMatchObject({ type: 'bill', id: bill.id });
    expect(all.bills).toHaveLength(2);
    expect(all.expenses.map((e: { id: string }) => e.id)).toContain(expense.id);
    expect(all.issued).toEqual([]);
    const filtered = await read(await h.get(`/v1/receipts/${rid}/link-targets?q=other`));
    expect(filtered.bills).toHaveLength(1);
    expect(filtered.matches).toEqual([]);
    expect((await h.get('/v1/receipts/00000000-0000-4000-8000-000000000000/link-targets')).status).toBe(404);
    const off = await setup(false);
    const orid = await off.upload(null);
    expect((await off.get(`/v1/receipts/${orid}/link-targets`)).status).toBe(404);
  });
});

describe('MUT-2177: Matches on a delivery note’s Link to…', () => {
  it('MUT-2177 AC6: the same supplier’s bill or expense within 14 days is in matches; outside the window or another supplier’s is not', async () => {
    const h = await setup();
    const billOn = (issueDate: string, vendor = 'Ramallah Print House') => h.addBill({ issueDate, vendor, reference: null });
    const expenseOn = (occurredOn: string, vendor = 'Ramallah Print House') => h.addExpense({ occurredOn, vendor });
    const inBill = await billOn('2026-12-04');
    const inExpense = await expenseOn('2026-11-06');
    await billOn('2026-11-05');
    await expenseOn('2026-11-05');
    await billOn('2026-11-20', 'Somebody Else');
    await expenseOn('2026-11-20', 'Somebody Else');
    const note = await h.upload('DELIVERY_NOTE', { vendorName: h.field('Ramallah Print House'), date: h.field('2026-11-20') });
    const res = await read(await h.get(`/v1/receipts/${note}/link-targets`));
    expect(res.matches.map((m: Loose) => [m.type, m.id]).sort()).toEqual([['bill', inBill.id], ['expense', inExpense.id]]);
    // The others are still there to pick by hand.
    expect([res.bills.length, res.expenses.length]).toEqual([3, 3]);
  });
});
