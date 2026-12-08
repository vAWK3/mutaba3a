import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { ExpenseRecord } from '../repositories/ports.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1327 (server): both receipt DELETE routes refuse a receipt on a locked expense. MUT-1328: POST
 * /v1/receipts/{id}/refile moves a receipt onto another expense of the profile, or back to To review (ADR-461).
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
  const storage = new MemoryAttachmentStorage();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, storage };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `refile-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
const FILE = { filename: 'cafe.jpg', mimeType: 'image/jpeg', sizeBytes: 2048 };

async function setup() {
  const h = harness();
  const email = `refile${++seq}@studio.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Lina Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const a = created.personalProfile.id as string;
  const other = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Elsewhere ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))).id as string;
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = (extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': a, ...SAME_ORIGIN, ...extra });
  return { h, a, other, as, userId: created.user.id as string };
}

/** A READY To-review receipt in the library. */
async function upload(h: Harness, headers: Record<string, string>, opts: { complete?: boolean } = {}) {
  const started = await read(await h.app.request('/v1/receipts/uploads', json(FILE, { ...headers, ...idem() })));
  if (opts.complete === false) return started.receipt.id as string;
  h.storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
  expect((await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers })).status).toBe(200);
  return started.receipt.id as string;
}

async function expense(h: Harness, headers: Record<string, string>, title: string, on = '2026-11-20') {
  const res = await h.app.request('/v1/expenses', json({ occurredOn: on, amount: '10.00', currency: 'ILS', title }, { ...headers, ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

async function fileOnto(h: Harness, headers: Record<string, string>, receiptId: string, expenseId: string) {
  expect((await h.app.request(`/v1/receipts/${receiptId}/file`, json({ expenseId }, { ...headers, ...idem() }))).status).toBe(200);
}

const refile = (h: Harness, headers: Record<string, string>, receiptId: string, expenseId: string | null) => h.app.request(`/v1/receipts/${receiptId}/refile`, json({ expenseId }, headers));
const receiptsOf = async (h: Harness, headers: Record<string, string>, expenseId: string) => ((await read(await h.app.request(`/v1/expenses/${expenseId}`, { headers }))).receipts as Array<{ id: string }>).map((r) => r.id);

/** Marks the expense as one a bill payment posted (MUT-308), as the bills routes would. */
function postByBill(h: Harness, expenseId: string) {
  const row = (h.store as unknown as { exps: Map<string, ExpenseRecord> }).exps.get(expenseId)!;
  Object.assign(row, { billId: '00000000-0000-4000-8000-0000000000b1', billPaymentId: '00000000-0000-4000-8000-0000000000b2' });
}

async function closeThrough(h: Harness, organizationId: string, month: string) {
  const current = (await h.store.organizations.getById(organizationId))?.closedThroughMonth ?? null;
  expect((await h.store.organizations.closeMonth(organizationId, month, current, NOW, { actorId: null, requestId: null })).kind).toBe('closed');
}

describe('POST /v1/receipts/{id}/refile (MUT-1328)', () => {
  it('moves a filed receipt to another expense: it leaves the first and shows on the second, same id and file', async () => {
    const { h, a, as } = await setup();
    const receiptId = await upload(h, as());
    const first = await expense(h, as(), 'Wrong');
    const second = await expense(h, as(), 'Right');
    await fileOnto(h, as(), receiptId, first);
    const before = (await h.store.expenseReceipts.getById(a, receiptId))!;

    const res = await refile(h, as(), receiptId, second);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ id: receiptId, expenseId: second, filingStatus: 'FILED', version: before.version + 1 });
    expect(body).toHaveProperty('vendorDefaults');
    expect(body).toHaveProperty('allocationNumberExpected');
    expect(await receiptsOf(h, as(), first)).toEqual([]);
    expect(await receiptsOf(h, as(), second)).toEqual([receiptId]);
    expect((await h.store.expenseReceipts.getById(a, receiptId))!.storageKey).toBe(before.storageKey);
  });

  it('null unfiles it back to To review; the expense stays', async () => {
    const { h, as } = await setup();
    const receiptId = await upload(h, as());
    const first = await expense(h, as(), 'Wrong');
    await fileOnto(h, as(), receiptId, first);

    const res = await refile(h, as(), receiptId, null);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ id: receiptId, expenseId: null, filingStatus: 'TO_REVIEW' });
    expect(await read(await h.app.request('/v1/receipts/counts', { headers: as() }))).toEqual({ toReview: 1, filed: 0 });
    expect((await h.app.request(`/v1/expenses/${first}`, { headers: as() })).status).toBe(200);
  });

  it('files a To-review receipt onto an expense, as /file does', async () => {
    const { h, as } = await setup();
    const receiptId = await upload(h, as());
    const target = await expense(h, as(), 'Right');
    expect(await read(await refile(h, as(), receiptId, target))).toMatchObject({ expenseId: target, filingStatus: 'FILED' });
    expect(await receiptsOf(h, as(), target)).toEqual([receiptId]);
  });

  it('the same target again changes nothing (200, same version)', async () => {
    const { h, a, as } = await setup();
    const receiptId = await upload(h, as());
    const target = await expense(h, as(), 'Right');
    await fileOnto(h, as(), receiptId, target);
    const version = (await h.store.expenseReceipts.getById(a, receiptId))!.version;
    expect(await read(await refile(h, as(), receiptId, target))).toMatchObject({ expenseId: target, version });
    const toReview = await upload(h, as());
    expect((await refile(h, as(), toReview, null)).status).toBe(200);
  });

  it('keeps its history: audits expense_receipt.refiled with both sides', async () => {
    const { h, a, as, userId } = await setup();
    const receiptId = await upload(h, as());
    const first = await expense(h, as(), 'Wrong');
    const second = await expense(h, as(), 'Right');
    await fileOnto(h, as(), receiptId, first);
    await refile(h, as(), receiptId, second);
    await refile(h, as(), receiptId, null);
    const rows = (await h.store.audit.list(a, { action: 'expense_receipt.refiled' }, { limit: 10, cursor: null })).items;
    expect(rows.map((r) => r.metadata)).toEqual(expect.arrayContaining([{ fromExpenseId: first, toExpenseId: second }, { fromExpenseId: second, toExpenseId: null }]));
    expect(rows[0]).toMatchObject({ actorType: 'USER', actorId: userId, entityType: 'expense_receipt', entityId: receiptId });
  });

  it('404 RECEIPT_NOT_FOUND for an unknown receipt, EXPENSE_NOT_FOUND for an expense of another profile or a deleted one', async () => {
    const { h, as, other, userId } = await setup();
    const receiptId = await upload(h, as());
    const missing = await refile(h, as(), '00000000-0000-4000-8000-000000000001', null);
    expect(missing.status).toBe(404);
    expect((await read(missing)).error.details).toMatchObject({ reason: 'RECEIPT_NOT_FOUND' });

    const elsewhere = await h.store.expenses.create({ organizationId: other, occurredOn: '2026-11-20', amountMinor: 1000n, currency: 'ILS', title: 'Theirs', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: userId, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, NOW);
    const foreign = await refile(h, as(), receiptId, elsewhere.id);
    expect(foreign.status).toBe(404);
    expect((await read(foreign)).error.details).toMatchObject({ reason: 'EXPENSE_NOT_FOUND' });

    const gone = await expense(h, as(), 'Gone');
    const deleted = await read(await h.app.request(`/v1/expenses/${gone}`, { headers: as() }));
    expect((await h.app.request(`/v1/expenses/${gone}`, { method: 'DELETE', headers: as({ 'if-match': `"${deleted.version}"` }) })).status).toBe(204);
    expect((await refile(h, as(), receiptId, gone)).status).toBe(404);
  });

  it('422 ATTACHMENT_NOT_READY before the upload completes', async () => {
    const { h, as } = await setup();
    const pending = await upload(h, as(), { complete: false });
    const target = await expense(h, as(), 'Right');
    const res = await refile(h, as(), pending, target);
    expect(res.status).toBe(422);
    expect((await read(res)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'ATTACHMENT_NOT_READY' } });
  });

  it('409 PERIOD_CLOSED when the source or the target expense is in a closed month', async () => {
    const { h, a, as } = await setup();
    const receiptId = await upload(h, as());
    const october = await expense(h, as(), 'October', '2026-10-10');
    const november = await expense(h, as(), 'November', '2026-11-20');
    await fileOnto(h, as(), receiptId, november);
    await closeThrough(h, a, '2026-10');

    const toClosed = await refile(h, as(), receiptId, october);
    expect(toClosed.status).toBe(409);
    expect((await read(toClosed)).error).toMatchObject({ code: 'PERIOD_CLOSED', details: { month: '2026-10' } });

    const other = await upload(h, as());
    await h.store.organizations.reopenMonth(a, '2026-10', 'fix', NOW, { actorId: null, requestId: null });
    await fileOnto(h, as(), other, october);
    await closeThrough(h, a, '2026-10');
    const fromClosed = await refile(h, as(), other, null);
    expect(fromClosed.status).toBe(409);
    expect((await read(fromClosed)).error.code).toBe('PERIOD_CLOSED');
    expect(await receiptsOf(h, as(), october)).toEqual([other]);
  });

  it('MUT-1448: a receipt may move onto a bill payment\'s expense; taking one off it stays 409 POSTED_BY_BILL', async () => {
    const { h, as } = await setup();
    const receiptId = await upload(h, as());
    const posted = await expense(h, as(), 'Posted');
    const plain = await expense(h, as(), 'Plain');
    await fileOnto(h, as(), receiptId, plain);
    postByBill(h, posted);
    expect((await refile(h, as(), receiptId, posted)).status).toBe(200);

    const res = await refile(h, as(), receiptId, plain);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'POSTED_BY_BILL' });
    expect((await refile(h, as(), receiptId, null)).status).toBe(409);
  });
});

describe('receipt DELETE on a locked expense (MUT-1327)', () => {
  const deleteLibrary = (h: Harness, headers: Record<string, string>, receiptId: string) => h.app.request(`/v1/receipts/${receiptId}`, { method: 'DELETE', headers });
  const deleteOnExpense = (h: Harness, headers: Record<string, string>, expenseId: string, receiptId: string) => h.app.request(`/v1/expenses/${expenseId}/receipts/${receiptId}`, { method: 'DELETE', headers });

  it('both routes answer 409 PERIOD_CLOSED for a receipt on an expense in a closed month; the receipt stays', async () => {
    const { h, a, as } = await setup();
    const receiptId = await upload(h, as());
    const october = await expense(h, as(), 'October', '2026-10-10');
    await fileOnto(h, as(), receiptId, october);
    await closeThrough(h, a, '2026-10');

    const viaLibrary = await deleteLibrary(h, as(), receiptId);
    expect(viaLibrary.status).toBe(409);
    expect((await read(viaLibrary)).error.code).toBe('PERIOD_CLOSED');
    const viaExpense = await deleteOnExpense(h, as(), october, receiptId);
    expect(viaExpense.status).toBe(409);
    expect((await read(viaExpense)).error.code).toBe('PERIOD_CLOSED');
    expect(await receiptsOf(h, as(), october)).toEqual([receiptId]);
  });

  it('both routes answer 409 POSTED_BY_BILL for a receipt on a bill payment\'s expense', async () => {
    const { h, as } = await setup();
    const receiptId = await upload(h, as());
    const posted = await expense(h, as(), 'Posted');
    await fileOnto(h, as(), receiptId, posted);
    postByBill(h, posted);
    expect((await read(await deleteLibrary(h, as(), receiptId))).error.details).toMatchObject({ reason: 'POSTED_BY_BILL' });
    expect((await deleteOnExpense(h, as(), posted, receiptId)).status).toBe(409);
  });

  it('a To-review receipt and a receipt on an open expense still delete (204)', async () => {
    const { h, a, as } = await setup();
    await closeThrough(h, a, '2026-10');
    const toReview = await upload(h, as());
    expect((await deleteLibrary(h, as(), toReview)).status).toBe(204);
    const filed = await upload(h, as());
    const november = await expense(h, as(), 'November');
    await fileOnto(h, as(), filed, november);
    expect((await deleteOnExpense(h, as(), november, filed)).status).toBe(204);
    expect(await receiptsOf(h, as(), november)).toEqual([]);
  });
});
