import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SCOPES } from '../auth/scopes.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { MAX_RECEIPTS_PER_EXPENSE } from '../expenses/compose.js';
import { MAX_PENDING_LIBRARY_UPLOADS, RECEIPT_UPLOAD_POLICY } from '../routes/receipts.js';
import { provisionUser } from './helpers/provision.js';
import { scanAll } from '../attachments/__tests__/scan-support.js';

/** MUT-255: the receipts library — To-review uploads, the list and counts, approval into an expense, limits. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };

function harness(opts: { bucket?: boolean; uploadsPerMinute?: number; receiptsLibrary?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-10-22T21:30:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: opts.bucket === false ? null : storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(opts.uploadsPerMinute ?? 1_000),
    receiptsLibrary: opts.receiptsLibrary ?? true,
    cheques: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, storage, clock };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
let ik = 0;
const idem = () => ({ 'idempotency-key': `key-${++ik}-${Math.random().toString(36).slice(2, 8)}` });

async function setup(opts: { bucket?: boolean; uploadsPerMinute?: number; receiptsLibrary?: boolean } = {}) {
  const h = harness(opts);
  const org = await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
  const other = await read(await h.app.request('/admin/v1/organizations', json({ name: `Other ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
  const key = await read(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, admin)));
  const email = `nour${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Nour Haddad', organizationId: org.id, locale: 'en' });
  await h.app.request(`/admin/v1/users/${created.user.id}/memberships`, json({ organizationId: other.id }, admin));
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = (profile: string = org.id, extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN, ...extra });
  return { h, org: org as { id: string }, other: other as { id: string }, as, apiKey: { authorization: `Bearer ${key.secret}` }, userId: created.user.id as string, personalProfileId: created.personalProfile.id as string };
}

const FILE = { filename: 'cafe.jpg', mimeType: 'image/jpeg', sizeBytes: 2048 };
const SUGGESTION = {
  readerVersion: 'phone-1.0',
  date: { value: '2026-10-22', source: 'ocr', confidence: 0.9 },
  totalMinor: { value: '1500', source: 'ocr', confidence: 0.8 },
  currency: { value: 'ILS', source: 'qr', confidence: 1 },
};
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

/** Start, upload and complete a library receipt. */
async function upload(h: Harness, headers: Record<string, string>, body: object = FILE) {
  const started = await h.app.request('/v1/receipts/uploads', json(body, { ...headers, ...idem() }));
  expect(started.status).toBe(201);
  const s = await read(started);
  const file = body as { sizeBytes: number; mimeType: string };
  h.storage.put(keyOf(s.upload.url), { sizeBytes: file.sizeBytes, contentType: file.mimeType });
  const done = await h.app.request(`/v1/receipts/${s.receipt.id}/complete`, { method: 'POST', headers });
  expect(done.status).toBe(200);
  return read(done);
}

const approveBody = { occurredOn: '2026-10-22', amount: '15.00', currency: 'ILS', vendor: 'Cafe' };

describe('POST /v1/receipts/uploads → complete → GET /v1/receipts (AC1)', () => {
  it('a receipt uploaded with no expense appears under To review on its profile, with its upload day in the profile timezone', async () => {
    const { h, org, other, as } = await setup();
    const started = await read(await h.app.request('/v1/receipts/uploads', json({ ...FILE, suggested: SUGGESTION }, { ...as(), ...idem() })));
    // 21:30 UTC on 22 Oct is already 23 Oct in Jerusalem.
    expect(started.receipt).toMatchObject({ expenseId: null, filingStatus: 'TO_REVIEW', status: 'PENDING_UPLOAD', receivedOn: '2026-10-23', suggested: SUGGESTION, approved: null, version: 1 });
    expect(started.upload).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'image/jpeg' } });
    expect(keyOf(started.upload.url)).toBe(`org/${org.id}/expense-receipts/${started.receipt.id}`);
    expect((await read(await h.app.request('/v1/receipts', { headers: as() }))).items).toEqual([]);

    h.storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType });
    expect((await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as() })).status).toBe(200);

    const list = await read(await h.app.request('/v1/receipts?filingStatus=TO_REVIEW', { headers: as() }));
    expect(list.items.map((r: Loose) => r.id)).toEqual([started.receipt.id]);
    expect(await read(await h.app.request('/v1/receipts/counts', { headers: as() }))).toEqual({ toReview: 1, filed: 0 });
    expect((await read(await h.app.request('/v1/receipts', { headers: as(other.id) }))).items).toEqual([]);
    expect((await h.app.request(`/v1/receipts/${started.receipt.id}`, { headers: as(other.id) })).status).toBe(404);
  });

  it('drops unknown suggestion fields and refuses a malformed known one', async () => {
    const { h, as } = await setup();
    const started = await read(await h.app.request('/v1/receipts/uploads', json({ ...FILE, suggested: { ...SUGGESTION, lineItems: [{ name: 'x' }], date: { ...SUGGESTION.date, extra: 1 } } }, { ...as(), ...idem() })));
    expect(started.receipt.suggested).toEqual(SUGGESTION);
    const bad = await h.app.request('/v1/receipts/uploads', json({ ...FILE, suggested: { ...SUGGESTION, totalMinor: { value: '15.00', source: 'ocr', confidence: 1.5 } } }, { ...as(), ...idem() }));
    expect(bad.status).toBe(422);
    // "0100" and "100" are the same amount; refusing the padded form keeps the edit-rate comparison exact.
    const padded = await h.app.request('/v1/receipts/uploads', json({ ...FILE, suggested: { ...SUGGESTION, totalMinor: { value: '0100', source: 'ocr', confidence: 1 } } }, { ...as(), ...idem() }));
    expect(padded.status).toBe(422);
  });

  it('pages newest first and filters by upload day and status', async () => {
    const { h, org, userId, as } = await setup();
    // An older receipt, received two days earlier (seeded: a real two-day wait would outlive the test session).
    const older = await h.store.expenseReceipts.create({ organizationId: org.id, expenseId: null, filename: 'old.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-10-21', uploadedByUserId: userId, requestId: null }, new Date('2026-10-21T08:00:00Z'));
    await h.store.expenseReceipts.complete(org.id, older.id, new Date('2026-10-21T08:00:00Z'));
    const first = await upload(h, as());
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const second = await upload(h, as());
    const page1 = await read(await h.app.request('/v1/receipts?limit=2', { headers: as() }));
    const page2 = await read(await h.app.request(`/v1/receipts?limit=2&cursor=${page1.nextCursor}`, { headers: as() }));
    expect([...page1.items, ...page2.items].map((r: Loose) => r.id)).toEqual([second.id, first.id, older.id]);
    expect(page2.nextCursor).toBeNull();
    expect((await read(await h.app.request('/v1/receipts?from=2026-10-21&to=2026-10-22', { headers: as() }))).items.map((r: Loose) => r.id)).toEqual([older.id]);
    expect((await read(await h.app.request('/v1/receipts?filingStatus=FILED', { headers: as() }))).items).toEqual([]);
    expect((await h.app.request('/v1/receipts?from=2026-10-25&to=2026-10-24', { headers: as() })).status).toBe(422);
    expect((await h.app.request('/v1/receipts?cursor=nonsense', { headers: as() })).status).toBe(422);
    expect((await read(await h.app.request('/v1/receipts?from=2026-13-01', { headers: as() }))).error.details.reason).toBe('DATE_INVALID');
  });

  it('MUT-1335: filters by invoice date (range or none) and upload day, sorts by invoice date with a cursor of its own, counts the first page', async () => {
    const { h, as } = await setup();
    const sep = await upload(h, as(), { ...FILE, suggested: { ...SUGGESTION, date: { value: '2026-09-14', source: 'ocr', confidence: 0.9 } } });
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const none = await upload(h, as(), { ...FILE, suggested: { readerVersion: 'phone-1.0' } });
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const oct = await upload(h, as(), { ...FILE, suggested: SUGGESTION });
    const ids = (body: Loose) => body.items.map((r: Loose) => r.id);
    const get = async (query: string) => read(await h.app.request(`/v1/receipts?${query}`, { headers: as() }));

    const all = await get('');
    expect(all.matchingCount).toBe(3);
    expect(all.items.find((r: Loose) => r.id === sep.id).invoiceOn).toBe('2026-09-14');
    expect(all.items.find((r: Loose) => r.id === none.id).invoiceOn).toBeNull();
    expect(ids(await get('invoiceFrom=2026-09-01&invoiceTo=2026-09-30'))).toEqual([sep.id]);
    expect(ids(await get('invoice=none'))).toEqual([none.id]);
    expect(ids(await get('uploadedFrom=2026-10-23&uploadedTo=2026-10-23&invoiceFrom=2026-10-01'))).toEqual([oct.id]);

    const page1 = await get('sort=invoice_asc&limit=2');
    expect(page1).toMatchObject({ matchingCount: 3 });
    const page2 = await get(`sort=invoice_asc&limit=2&cursor=${page1.nextCursor}`);
    expect([...ids(page1), ...ids(page2)]).toEqual([sep.id, oct.id, none.id]);
    expect(page2.matchingCount).toBeUndefined();
    expect(ids(await get('sort=invoice_desc'))).toEqual([oct.id, sep.id, none.id]);

    const refused = async (query: string) => {
      const res = await h.app.request(`/v1/receipts?${query}`, { headers: as() });
      expect(res.status).toBe(422);
      return (await read(res)).error.details;
    };
    expect(await refused(`sort=invoice_desc&cursor=${page1.nextCursor}`)).toMatchObject({ field: 'cursor', reason: 'CURSOR_SORT_MISMATCH' });
    expect(await refused(`cursor=${page1.nextCursor}`)).toMatchObject({ field: 'cursor' });
    expect(await refused('invoice=none&invoiceFrom=2026-09-01')).toMatchObject({ field: 'invoice' });
    expect(await refused('invoiceFrom=2026-10-02&invoiceTo=2026-10-01')).toMatchObject({ field: 'invoiceTo', reason: 'END_BEFORE_START' });
    expect(await refused('invoiceTo=2026-02-30')).toMatchObject({ field: 'invoiceTo', reason: 'DATE_INVALID' });
    expect(await refused('uploadedFrom=2026-10-20&from=2026-10-21')).toMatchObject({ field: 'from' });
    expect((await h.app.request('/v1/receipts?sort=amount_desc', { headers: as() })).status).toBe(422);
    expect((await h.app.request('/v1/receipts?invoice=some', { headers: as() })).status).toBe(422);
  });

  it('re-signs an unfinished upload, and refuses once READY', async () => {
    const { h, as } = await setup();
    const started = await read(await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...idem() })));
    h.clock.now = new Date(h.clock.now.getTime() + 60 * 60 * 1000);
    const fresh = await read(await h.app.request(`/v1/receipts/${started.receipt.id}/upload-url`, { method: 'POST', headers: as() }));
    expect(new Date(fresh.expiresAt).getTime()).toBeGreaterThan(new Date(started.upload.expiresAt).getTime());
    h.storage.put(keyOf(fresh.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType });
    await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as() });
    const again = await h.app.request(`/v1/receipts/${started.receipt.id}/upload-url`, { method: 'POST', headers: as() });
    expect(again.status).toBe(422);
    expect((await read(again)).error.details.reason).toBe('UPLOAD_ALREADY_COMPLETE');
  });
});

describe('GET /v1/receipts rows carry their expense (MUT-258)', () => {
  it('a filed row shows its expense\'s vendor, title and amount; a To-review one shows none', async () => {
    const { h, as } = await setup();
    const waiting = await upload(h, as());
    const filed = await upload(h, as());
    const approved = await read(await h.app.request(`/v1/receipts/${filed.id}/approve`, json({ ...approveBody, vendor: 'Yellow Cab', title: 'Taxi', amount: '45.50' }, { ...as(), ...idem() })));

    const page = await read(await h.app.request('/v1/receipts', { headers: as() }));

    const row = (id: string) => page.items.find((r: Loose) => r.id === id);
    expect(row(filed.id).expense).toEqual({ vendor: 'Yellow Cab', title: 'Taxi', amount: '45.50', currency: 'ILS', occurredOn: '2026-10-22', categoryId: null });
    expect(row(filed.id).expenseId).toBe(approved.expense.id);
    expect(row(waiting.id).expense).toBeNull();
  });
});

describe('POST /v1/receipts/{id}/approve: firstEmailApproval (MUT-1142)', () => {
  it('is true once per account: not for an upload, true for the first emailed receipt, false for the second, and a replay answers the first value', async () => {
    const { h, as } = await setup();
    const rows = (h.store as unknown as { expReceipts: Map<string, { source?: string }> }).expReceipts;
    const fresh = async (source: 'UPLOAD' | 'EMAIL') => {
      const r = await upload(h, as(), { ...FILE, suggested: SUGGESTION });
      if (source === 'EMAIL') rows.get(r.id)!.source = 'EMAIL';
      return r.id as string;
    };
    const approve = (id: string, key: Record<string, string> = idem()) => h.app.request(`/v1/receipts/${id}/approve`, json(approveBody, { ...as(), ...key }));
    const flag = async (res: Response) => {
      expect(res.status).toBe(201);
      return (await read(res)).firstEmailApproval;
    };

    expect(await flag(await approve(await fresh('UPLOAD')))).toBe(false);
    const firstEmail = await fresh('EMAIL');
    const key = idem();
    expect(await flag(await approve(firstEmail, key))).toBe(true);
    expect(await flag(await approve(await fresh('EMAIL')))).toBe(false);
    expect(await flag(await approve(firstEmail, key))).toBe(true);
    expect(await flag(await approve(await fresh('UPLOAD')))).toBe(false);
  });

  it('is per account: another person\'s first emailed approval is true again', async () => {
    const a = await setup();
    const b = await setup();
    const flagFor = async ({ h, as }: Awaited<ReturnType<typeof setup>>) => {
      const rows = (h.store as unknown as { expReceipts: Map<string, { source?: string }> }).expReceipts;
      const r = await upload(h, as(), { ...FILE, suggested: SUGGESTION });
      rows.get(r.id)!.source = 'EMAIL';
      return (await read(await h.app.request(`/v1/receipts/${r.id}/approve`, json(approveBody, { ...as(), ...idem() })))).firstEmailApproval;
    };
    expect(await flagFor(a)).toBe(true);
    expect(await flagFor(b)).toBe(true);
  });
});

describe('POST /v1/receipts/{id}/approve (AC2, AC3)', () => {
  it('creates exactly one expense and files the receipt; a replay creates no duplicate; a new key gets 409 RECEIPT_ALREADY_FILED', async () => {
    const { h, org, as } = await setup();
    const receipt = await upload(h, as(), { ...FILE, suggested: SUGGESTION });
    const key = idem();
    const approve = (headers: Record<string, string>) => h.app.request(`/v1/receipts/${receipt.id}/approve`, json(approveBody, { ...as(), ...headers }));

    const first = await approve(key);
    expect(first.status).toBe(201);
    const body = await read(first);
    expect(body.expense).toMatchObject({ amount: '15.00', currency: 'ILS', occurredOn: '2026-10-22', vendor: 'Cafe' });
    expect(body.receipt).toMatchObject({ expenseId: body.expense.id, filingStatus: 'FILED', suggested: SUGGESTION, approved: { occurredOn: '2026-10-22', amountMinor: '1500', currency: 'ILS', vendor: 'Cafe', categoryId: null } });

    const replay = await approve(key);
    expect(replay.status).toBe(201);
    expect((await read(replay)).expense.id).toBe(body.expense.id);
    const conflict = await approve(idem());
    expect(conflict.status).toBe(409);
    // It names where the receipt is filed, so a client whose first answer was lost can still open the expense.
    expect((await read(conflict)).error.details).toEqual({ reason: 'RECEIPT_ALREADY_FILED', expenseId: body.expense.id });

    expect((await read(await h.app.request('/v1/expenses', { headers: as() }))).items).toHaveLength(1);
    expect((await read(await h.app.request(`/v1/expenses/${body.expense.id}`, { headers: as() }))).receipts.map((r: Loose) => r.id)).toEqual([receipt.id]);
    expect(await read(await h.app.request('/v1/receipts/counts', { headers: as() }))).toEqual({ toReview: 0, filed: 1 });
    const audit = (await h.store.audit.list(org.id, { action: 'expense_receipt.filed' }, { limit: 10, cursor: null })).items;
    expect(audit.map((a) => a.entityId)).toEqual([receipt.id]);
  });

  it('MUT-302: approving with vat stores the split on the expense; the approved record keeps its own fields (D7)', async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as(), { ...FILE, suggested: SUGGESTION });
    const res = await h.app.request(`/v1/receipts/${receipt.id}/approve`, json({ ...approveBody, amount: '117.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 } }, { ...as(), ...idem() }));
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body.expense.vat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '100.00', vat: '17.00', gross: '117.00' });
    expect(body.receipt.approved).not.toHaveProperty('vat');
  });

  it('MUT-557: approving with an allocation number stores it on the expense; a bad one is refused before filing', async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as(), { ...FILE, suggested: SUGGESTION });
    const bad = await h.app.request(`/v1/receipts/${receipt.id}/approve`, json({ ...approveBody, allocationNumber: '1234' }, { ...as(), ...idem() }));
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details).toMatchObject({ reason: 'ALLOCATION_NUMBER_INVALID' });
    const res = await h.app.request(`/v1/receipts/${receipt.id}/approve`, json({ ...approveBody, allocationNumber: '304 512 876' }, { ...as(), ...idem() }));
    expect(res.status).toBe(201);
    expect((await read(res)).expense).toMatchObject({ allocationNumber: '304512876', allocationNumberMissing: false });
  });

  it('refuses where POST /v1/expenses refuses, before anything is filed', async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as());
    const tooOld = await h.app.request(`/v1/receipts/${receipt.id}/approve`, json({ ...approveBody, occurredOn: '2010-01-01' }, { ...as(), ...idem() }));
    expect(tooOld.status).toBe(422);
    const badCategory = await h.app.request(`/v1/receipts/${receipt.id}/approve`, json({ ...approveBody, categoryId: '00000000-0000-4000-8000-0000000000ca' }, { ...as(), ...idem() }));
    expect((await read(badCategory)).error.details.reason).toBe('CATEGORY_NOT_FOUND');
    expect((await read(await h.app.request(`/v1/receipts/${receipt.id}`, { headers: as() }))).filingStatus).toBe('TO_REVIEW');
    expect((await read(await h.app.request('/v1/expenses', { headers: as() }))).items).toEqual([]);
  });

  it('answers 422 ATTACHMENT_NOT_READY before the upload completes, and 404 for another profile', async () => {
    const { h, other, as } = await setup();
    const started = await read(await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...idem() })));
    const early = await h.app.request(`/v1/receipts/${started.receipt.id}/approve`, json(approveBody, { ...as(), ...idem() }));
    expect((await read(early)).error.details.reason).toBe('ATTACHMENT_NOT_READY');
    expect((await h.app.request(`/v1/receipts/${started.receipt.id}/approve`, json(approveBody, { ...as(other.id), ...idem() }))).status).toBe(404);
  });

  it('stores the suggestion sent with the approval; the operator edit rate counts it, numbers only', async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as());
    await h.app.request(`/v1/receipts/${receipt.id}/approve`, json({ ...approveBody, amount: '16.00', suggested: SUGGESTION }, { ...as(), ...idem() }));
    const rates = await read(await h.app.request('/admin/v1/receipts/edit-rates?from=2026-10-22&to=2026-10-22', { headers: admin }));
    expect(rates).toEqual({
      from: '2026-10-22',
      to: '2026-10-22',
      approved: 1,
      fields: { date: { suggested: 1, edited: 0 }, amount: { suggested: 1, edited: 1 }, currency: { suggested: 1, edited: 0 }, vendor: { suggested: 0, edited: 0 } },
      amountAndDate: { suggested: 1, unedited: 0 },
      // MUT-1009: the same rates by the source of each field, and no AI re-check here.
      bySource: {
        qr: { date: { suggested: 0, edited: 0 }, amount: { suggested: 0, edited: 0 }, currency: { suggested: 1, edited: 0 }, vendor: { suggested: 0, edited: 0 } },
        'pdf-text': { date: { suggested: 0, edited: 0 }, amount: { suggested: 0, edited: 0 }, currency: { suggested: 0, edited: 0 }, vendor: { suggested: 0, edited: 0 } },
        ocr: { date: { suggested: 1, edited: 0 }, amount: { suggested: 1, edited: 1 }, currency: { suggested: 0, edited: 0 }, vendor: { suggested: 0, edited: 0 } },
        vendor: { date: { suggested: 0, edited: 0 }, amount: { suggested: 0, edited: 0 }, currency: { suggested: 0, edited: 0 }, vendor: { suggested: 0, edited: 0 } },
        ai: { date: { suggested: 0, edited: 0 }, amount: { suggested: 0, edited: 0 }, currency: { suggested: 0, edited: 0 }, vendor: { suggested: 0, edited: 0 } },
        fingerprint: { date: { suggested: 0, edited: 0 }, amount: { suggested: 0, edited: 0 }, currency: { suggested: 0, edited: 0 }, vendor: { suggested: 0, edited: 0 } },
        rules: { date: { suggested: 0, edited: 0 }, amount: { suggested: 0, edited: 0 }, currency: { suggested: 0, edited: 0 }, vendor: { suggested: 0, edited: 0 } },
      },
      recheck: { replaced: { suggested: 0, edited: 0 }, agreed: { suggested: 0, edited: 0 }, aiEmpty: 0 },
    });
    expect((await h.app.request('/admin/v1/receipts/edit-rates?from=2026-10-22&to=2026-10-22', { headers: as() })).status).toBe(401);
    expect((await h.app.request('/admin/v1/receipts/edit-rates?from=2026-13-01&to=2026-13-02', { headers: admin })).status).toBe(422);
    const tooLong = await h.app.request('/admin/v1/receipts/edit-rates?from=2024-01-01&to=2026-10-22', { headers: admin });
    expect((await read(tooLong)).error.details.reason).toBe('RANGE_TOO_LONG');
  });
});

describe('MUT-2410: approving a receipt paid by cheque records its cheque', () => {
  const chequeBody = { number: '000123', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2026-11-15' };
  const paid = (over: Record<string, unknown> = {}) => ({ ...approveBody, paidWith: 'CHEQUE', cheque: chequeBody, ...over });

  it('files the receipt with one ISSUED cheque of the expense’s amount, listed to clear; a replay adds none', async () => {
    const { h, org, as } = await setup();
    const receipt = await upload(h, as());
    const key = idem();
    const approve = () => h.app.request(`/v1/receipts/${receipt.id}/approve`, json(paid(), { ...as(), ...key }));
    const first = await approve();
    expect(first.status).toBe(201);
    const body = await read(first);
    expect(body.expense).toMatchObject({ paidWith: 'CHEQUE', cheque: { direction: 'ISSUED', expenseId: body.expense.id, amount: '15.00', currency: 'ILS', number: '000123', state: 'ISSUED', toClear: true } });
    const replay = await approve();
    expect(replay.status).toBe(201);
    expect(await read(replay)).toEqual(body);
    const toClear = await read(await h.app.request('/v1/cheques?toClear=true&direction=ISSUED', { headers: as() }));
    expect(toClear.items.map((c: Loose) => c.id)).toEqual([body.expense.cheque.id]);
    expect((await h.store.expenses.list(org.id, {}, { limit: 10, cursor: null })).items).toHaveLength(1);
    expect((await h.store.audit.list(org.id, { action: 'cheque.recorded' }, { limit: 10, cursor: null })).items.map((a) => a.entityId)).toEqual([body.expense.cheque.id]);
  });

  it.each([
    ['another method', { paidWith: 'CASH' }, 'CHEQUE_METHOD_MISMATCH'],
    ['a maturity too far off', { cheque: { ...chequeBody, maturityOn: '2030-12-08' } }, 'MATURITY_INVALID'],
    ['an unknown photo', { cheque: { ...chequeBody, imageFileId: '00000000-0000-4000-8000-000000000001' } }, 'CHEQUE_IMAGE_NOT_FOUND'],
  ])('a cheque refused for %s: 422, the receipt stays To review and nothing is saved', async (_name, over, reason) => {
    const { h, org, as } = await setup();
    const receipt = await upload(h, as());
    const res = await h.app.request(`/v1/receipts/${receipt.id}/approve`, json(paid(over), { ...as(), ...idem() }));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe(reason);
    expect(await read(await h.app.request('/v1/receipts/counts', { headers: as() }))).toEqual({ toReview: 1, filed: 0 });
    expect((await h.store.expenses.list(org.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
    expect(await h.store.vendors.search(org.id, '', 10)).toEqual([]);
    expect((await h.store.cheques.list(org.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
  });

  it('without a cheque the answer carries none', async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as());
    const res = await h.app.request(`/v1/receipts/${receipt.id}/approve`, json(paid({ cheque: undefined }), { ...as(), ...idem() }));
    expect(res.status).toBe(201);
    expect((await read(res)).expense).not.toHaveProperty('cheque');
  });
});

describe('POST /v1/receipts/{id}/file (MUT-389): onto an expense that already exists', () => {
  const typed = async (h: Harness, headers: Record<string, string>) => read(await h.app.request('/v1/expenses', json(approveBody, { ...headers, ...idem() })));
  const fileOnto = (h: Harness, receiptId: string, body: object, headers: Record<string, string>) => h.app.request(`/v1/receipts/${receiptId}/file`, json(body, headers));
  /** A READY receipt attached through the MUT-44 route. */
  async function attach(h: Harness, headers: Record<string, string>, expenseId: string) {
    const started = await read(await h.app.request(`/v1/expenses/${expenseId}/receipts`, json(FILE, headers)));
    h.storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType });
    expect((await h.app.request(`/v1/expenses/${expenseId}/receipts/${started.receipt.id}/complete`, { method: 'POST', headers })).status).toBe(200);
  }

  it('files the receipt onto the expense with no new expense, answering the expense with its receipts; a replay answers the same; a new key gets 409 (AC1, AC2, AC4)', async () => {
    const { h, org, as } = await setup();
    const expense = await typed(h, as());
    const receipt = await upload(h, as(), { ...FILE, suggested: SUGGESTION });
    const key = idem();

    const first = await fileOnto(h, receipt.id, { expenseId: expense.id }, { ...as(), ...key });
    expect(first.status).toBe(200);
    const body = await read(first);
    expect(body.expense).toMatchObject({ id: expense.id, amount: '15.00', version: expense.version });
    expect(body.expense.receipts.map((r: Loose) => r.id)).toEqual([receipt.id]);
    expect(body.receipt).toMatchObject({ id: receipt.id, expenseId: expense.id, filingStatus: 'FILED', suggested: SUGGESTION, approved: null, approvedAt: null });

    const replay = await fileOnto(h, receipt.id, { expenseId: expense.id }, { ...as(), ...key });
    expect(replay.status).toBe(200);
    expect(await read(replay)).toEqual(body);
    const conflict = await fileOnto(h, receipt.id, { expenseId: expense.id }, { ...as(), ...idem() });
    expect(conflict.status).toBe(409);
    expect((await read(conflict)).error.details).toEqual({ reason: 'RECEIPT_ALREADY_FILED', expenseId: expense.id });

    expect((await read(await h.app.request('/v1/expenses', { headers: as() }))).items).toHaveLength(1);
    expect((await read(await h.app.request(`/v1/expenses/${expense.id}`, { headers: as() }))).receipts.map((r: Loose) => r.id)).toEqual([receipt.id]);
    expect(await read(await h.app.request('/v1/receipts/counts', { headers: as() }))).toEqual({ toReview: 0, filed: 1 });
    const filed = (await h.store.audit.list(org.id, { action: 'expense_receipt.filed' }, { limit: 10, cursor: null })).items;
    expect(filed.map((a) => [a.entityId, a.metadata])).toEqual([[receipt.id, { expenseId: expense.id, mode: 'existing' }]]);
    expect((await h.store.audit.list(org.id, { action: 'expense.created' }, { limit: 10, cursor: null })).items).toHaveLength(1);
    // Nothing was approved, so the operator's edit rate has nothing to count.
    expect((await read(await h.app.request('/admin/v1/receipts/edit-rates?from=2026-10-22&to=2026-10-23', { headers: admin }))).approved).toBe(0);
  });

  it('fills the stored suggestion with one read at review time (absent fields only, MUT-441 R7)', async () => {
    const { h, as } = await setup();
    const expense = await typed(h, as());
    const receipt = await upload(h, as());
    const res = await fileOnto(h, receipt.id, { expenseId: expense.id, suggested: SUGGESTION }, { ...as(), ...idem() });
    expect((await read(res)).receipt.suggested).toEqual(SUGGESTION);
  });

  it("answers 404 for another profile's receipt or expense and for a deleted expense, 422 before the upload completes; the receipt stays To review (AC2)", async () => {
    const { h, other, as } = await setup();
    const expense = await typed(h, as());
    const elsewhere = await typed(h, as(other.id));
    const gone = await typed(h, as());
    expect((await h.app.request(`/v1/expenses/${gone.id}`, { method: 'DELETE', headers: as() })).status).toBe(204);
    const receipt = await upload(h, as());

    const notOurReceipt = await fileOnto(h, receipt.id, { expenseId: expense.id }, { ...as(other.id), ...idem() });
    expect(notOurReceipt.status).toBe(404);
    expect((await read(notOurReceipt)).error.details).toEqual({ reason: 'RECEIPT_NOT_FOUND' });
    const notOurs = await fileOnto(h, receipt.id, { expenseId: elsewhere.id }, { ...as(), ...idem() });
    expect(notOurs.status).toBe(404);
    expect((await read(notOurs)).error).toMatchObject({ message: 'No such expense', details: { reason: 'EXPENSE_NOT_FOUND' } });
    const deleted = await fileOnto(h, receipt.id, { expenseId: gone.id }, { ...as(), ...idem() });
    expect(deleted.status).toBe(404);
    expect((await read(deleted)).error.details).toEqual({ reason: 'EXPENSE_NOT_FOUND' });
    expect((await fileOnto(h, receipt.id, { expenseId: expense.id, amount: '1.00' }, { ...as(), ...idem() })).status).toBe(422);

    const started = await read(await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...idem() })));
    const early = await fileOnto(h, started.receipt.id, { expenseId: expense.id }, { ...as(), ...idem() });
    expect((await read(early)).error.details.reason).toBe('ATTACHMENT_NOT_READY');
    expect((await read(await h.app.request(`/v1/receipts/${receipt.id}`, { headers: as() }))).filingStatus).toBe('TO_REVIEW');
  });

  it('refuses an expense already holding 10 receipts with 422 TOO_MANY_RECEIPTS, the same answer as the MUT-44 route (AC3)', async () => {
    const { h, as } = await setup();
    const expense = await typed(h, as());
    for (let i = 0; i < MAX_RECEIPTS_PER_EXPENSE; i += 1) await attach(h, as(), expense.id);
    const receipt = await upload(h, as());
    const full = await fileOnto(h, receipt.id, { expenseId: expense.id }, { ...as(), ...idem() });
    expect(full.status).toBe(422);
    const viaLibrary = (await read(full)).error;
    const viaExpense = (await read(await h.app.request(`/v1/expenses/${expense.id}/receipts`, json(FILE, as())))).error;
    expect(viaLibrary).toMatchObject({ code: viaExpense.code, message: viaExpense.message, details: { reason: 'TOO_MANY_RECEIPTS' } });
    expect(viaExpense.details.reason).toBe('TOO_MANY_RECEIPTS');
  });
});

describe('MUT-557: GET /v1/receipts/{id} says when the review needs an allocation number (D4)', () => {
  const field = <T>(value: T) => ({ value, source: 'ocr', confidence: 0.9 });
  /** ₪6,000 + ₪1,080 VAT on 2026-10-22: above the ₪5,000 threshold. */
  const big = { readerVersion: 'phone-1.0', date: field('2026-10-22'), totalMinor: field('708000'), currency: field('ILS'), vatMinor: field('108000') };
  const detail = async (h: Harness, headers: Record<string, string>, id: string) => read(await h.app.request(`/v1/receipts/${id}`, { headers }));

  const firmSetup = async () => {
    const s = await setup();
    await s.h.store.organizations.setTeam(s.org.id, { enabled: true, ownerUserIds: [s.userId] }, s.h.clock.now, { actorId: null, requestId: null });
    return s;
  };

  it('a big ILS invoice with VAT and no number read, on a firm: expected', async () => {
    const { h, as } = await firmSetup();
    const receipt = await upload(h, as(), { ...FILE, suggested: big });
    expect((await detail(h, as(), receipt.id)).allocationNumberExpected).toBe(true);
  });

  it.each([
    ['the number was read', { ...big, allocationNumber: field('304512876') }],
    ['under the threshold', { ...big, totalMinor: field('59000'), vatMinor: field('9000') }],
    ['no VAT read', { ...big, vatMinor: undefined }],
    ['nothing read', undefined],
  ])('not expected: %s', async (_label, suggested) => {
    const { h, as } = await firmSetup();
    const receipt = await upload(h, as(), suggested ? { ...FILE, suggested } : FILE);
    expect((await detail(h, as(), receipt.id)).allocationNumberExpected).toBe(false);
  });

  it('on any Business profile, team or not, and never on a personal one (MUT-960: books-grade fields follow the type)', async () => {
    const { h, as, personalProfileId } = await setup();
    const receipt = await upload(h, as(), { ...FILE, suggested: big });
    expect((await detail(h, as(), receipt.id)).allocationNumberExpected).toBe(true);
    const personal = await upload(h, as(personalProfileId), { ...FILE, suggested: big });
    expect((await detail(h, as(personalProfileId), personal.id)).allocationNumberExpected).toBe(false);
  });

  it('never on a Personal profile', async () => {
    const { h, as, personalProfileId } = await firmSetup();
    const receipt = await upload(h, as(personalProfileId), { ...FILE, suggested: big });
    expect((await detail(h, as(personalProfileId), receipt.id)).allocationNumberExpected).toBe(false);
  });
});

describe('PATCH /v1/receipts/{id}/suggestion', () => {
  it('sets a To-review suggestion with If-Match (fill-absent, MUT-441 R7); a stale version is 409, a filed receipt is 409 RECEIPT_ALREADY_FILED', async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as());
    const patch = (version: number) => h.app.request(`/v1/receipts/${receipt.id}/suggestion`, json(SUGGESTION, { ...as(), 'if-match': String(version) }, 'PATCH'));
    const ok = await patch(1);
    expect(ok.status).toBe(200);
    expect(await read(ok)).toMatchObject({ suggested: SUGGESTION, version: 2 });
    expect((await patch(1)).status).toBe(409);
    await h.app.request(`/v1/receipts/${receipt.id}/approve`, json(approveBody, { ...as(), ...idem() }));
    expect((await read(await patch(3))).error.details.reason).toBe('RECEIPT_ALREADY_FILED');
  });
});

describe('POST /v1/receipts/draft-fill (MUT-970)', () => {
  it('fills each receipt at its version, reports the refused ones, and approval is still per receipt', async () => {
    const { h, as } = await setup();
    const category = await read(await h.app.request('/v1/expense-categories', json({ name: 'Fuel' }, { ...as(), ...idem() })));
    const a = await upload(h, as());
    const b = await upload(h, as());
    const missing = '00000000-0000-4000-8000-000000000000';
    const res = await h.app.request('/v1/receipts/draft-fill', json({ items: [{ id: a.id, version: a.version }, { id: b.id, version: b.version + 4 }, { id: missing, version: 1 }], categoryId: category.id }, as()));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({
      updated: 1,
      results: [
        { id: a.id, status: 'updated', reason: null, version: a.version + 1 },
        { id: b.id, status: 'refused', reason: 'VERSION_CONFLICT', version: b.version },
        { id: missing, status: 'refused', reason: 'NOT_FOUND', version: null },
      ],
    });
    expect(await read(await h.app.request(`/v1/receipts/${a.id}`, { headers: as() }))).toMatchObject({ filingStatus: 'TO_REVIEW', draft: { categoryId: category.id }, expenseId: null });
    await h.app.request(`/v1/receipts/${a.id}/approve`, json(approveBody, { ...as(), ...idem() }));
    const after = await read(await h.app.request('/v1/receipts/draft-fill', json({ items: [{ id: a.id, version: a.version + 2 }], categoryId: category.id }, as())));
    expect(after.results[0]).toMatchObject({ status: 'refused', reason: 'FILED' });
  });

  it('refuses an unknown category or customer, or nothing to fill, before any change', async () => {
    const { h, as } = await setup();
    const a = await upload(h, as());
    const items = [{ id: a.id, version: a.version }];
    const nothing = '00000000-0000-4000-8000-000000000000';
    for (const body of [{ items }, { items, categoryId: nothing }, { items, customerId: nothing }]) {
      expect((await h.app.request('/v1/receipts/draft-fill', json(body, as()))).status).toBe(422);
    }
    expect((await read(await h.app.request(`/v1/receipts/${a.id}`, { headers: as() }))).draft).toBeNull();
  });
});

describe('limits (decision P3)', () => {
  it(`refuses the ${MAX_PENDING_LIBRARY_UPLOADS + 1}th unfinished upload of the day; an older one doesn't count`, async () => {
    const { h, org, userId, as } = await setup();
    // An unfinished upload from 25 hours ago (seeded, as above) is outside the window.
    await h.store.expenseReceipts.create({ organizationId: org.id, expenseId: null, filename: 'old.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-10-21', uploadedByUserId: userId, requestId: null }, new Date(h.clock.now.getTime() - 25 * 60 * 60 * 1000));
    for (let i = 0; i < MAX_PENDING_LIBRARY_UPLOADS; i++) expect((await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...idem() }))).status).toBe(201);
    const key = idem();
    const refused = await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...key }));
    expect(refused.status).toBe(429);
    expect((await read(refused)).error.details.reason).toBe('TOO_MANY_PENDING_UPLOADS');
    // Nothing was done, so the key is free: once there is room, the same request with the same key goes through.
    const oldest = [...(h.store.snapshot().maps.expReceipts.values())].find((r) => r.status === 'PENDING_UPLOAD' && !r.deletedAt && r.filename === 'cafe.jpg');
    expect((await h.app.request(`/v1/receipts/${oldest!.id}`, { method: 'DELETE', headers: as() })).status).toBe(204);
    expect((await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...key }))).status).toBe(201);
  });

  it('rate-limits upload starts per person, with Retry-After', async () => {
    const { h, as } = await setup({ uploadsPerMinute: 2 });
    for (let i = 0; i < 2; i++) expect((await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...idem() }))).status).toBe(201);
    const key = idem();
    const limited = await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...key }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    // A 429 is "not done, try later": after the window, the same key goes through instead of replaying the 429.
    h.clock.now = new Date(h.clock.now.getTime() + 61_000);
    const retried = await h.app.request('/v1/receipts/uploads', json(FILE, { ...as(), ...key }));
    expect(retried.status).toBe(201);
    expect(retried.headers.get('idempotent-replayed')).toBeNull();
    expect(RECEIPT_UPLOAD_POLICY.perMinute).toBe(30);
  });
});

describe('access and configuration', () => {
  it('answers 503 ATTACHMENTS_NOT_CONFIGURED on every route with no bucket (AC5)', async () => {
    const { h, as } = await setup({ bucket: false });
    const id = '00000000-0000-4000-8000-0000000000aa';
    const calls: Array<[string, RequestInit]> = [
      ['/v1/receipts/uploads', json(FILE, { ...as(), ...idem() })],
      [`/v1/receipts/${id}/upload-url`, { method: 'POST', headers: as() }],
      [`/v1/receipts/${id}/complete`, { method: 'POST', headers: as() }],
      ['/v1/receipts', { headers: as() }],
      ['/v1/receipts/counts', { headers: as() }],
      [`/v1/receipts/${id}`, { headers: as() }],
      [`/v1/receipts/${id}/download`, { headers: as() }],
      [`/v1/receipts/${id}/suggestion`, json(SUGGESTION, { ...as(), 'if-match': '1' }, 'PATCH')],
      [`/v1/receipts/${id}/approve`, json(approveBody, { ...as(), ...idem() })],
      [`/v1/receipts/${id}/file`, json({ expenseId: id }, { ...as(), ...idem() })],
      [`/v1/receipts/${id}`, { method: 'DELETE', headers: as() }],
    ];
    for (const [path, init] of calls) {
      const res = await h.app.request(path, init);
      expect(res.status, `${init.method ?? 'GET'} ${path}`).toBe(503);
      expect((await read(res)).error.code).toBe('ATTACHMENTS_NOT_CONFIGURED');
    }
  });

  it('mounts none of the library while RECEIPTS_LIBRARY is off (MUT-389, the production default until MUT-260/258)', async () => {
    const { h, as } = await setup({ receiptsLibrary: false });
    // A real receipt and expense: were the library mounted, these would answer 200/201, not the framework's 404.
    const expense = await read(await h.app.request('/v1/expenses', json(approveBody, { ...as(), ...idem() })));
    const started = await read(await h.app.request(`/v1/expenses/${expense.id}/receipts`, json(FILE, as())));
    h.storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType });
    expect((await h.app.request(`/v1/expenses/${expense.id}/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as() })).status).toBe(200);
    const id = started.receipt.id as string;
    const calls: Array<[string, RequestInit]> = [
      ['/v1/receipts/uploads', json(FILE, { ...as(), ...idem() })],
      ['/v1/receipts', { headers: as() }],
      ['/v1/receipts/counts', { headers: as() }],
      [`/v1/receipts/${id}`, { headers: as() }],
      [`/v1/receipts/${id}/download`, { headers: as() }],
      [`/v1/receipts/${id}/upload-url`, { method: 'POST', headers: as() }],
      [`/v1/receipts/${id}/complete`, { method: 'POST', headers: as() }],
      [`/v1/receipts/${id}/suggestion`, json(SUGGESTION, { ...as(), 'if-match': '1' }, 'PATCH')],
      [`/v1/receipts/${id}/approve`, json(approveBody, { ...as(), ...idem() })],
      [`/v1/receipts/${id}/file`, json({ expenseId: expense.id }, { ...as(), ...idem() })],
      [`/v1/receipts/${id}`, { method: 'DELETE', headers: as() }],
    ];
    for (const [path, init] of calls) {
      const res = await h.app.request(path, init);
      expect(res.status, `${init.method ?? 'GET'} ${path}`).toBe(404);
      // Not a route's own "No such receipt": the library isn't there at all.
      expect(await res.text(), `${init.method ?? 'GET'} ${path}`).not.toContain('No such receipt');
    }
    const doc = await read(await h.app.request('/openapi.json'));
    expect(Object.keys(doc.paths).filter((p) => p.startsWith('/v1/receipts'))).toEqual([]);
    // The MUT-44 receipt is untouched by all of that.
    expect((await read(await h.app.request(`/v1/expenses/${expense.id}`, { headers: as() }))).receipts.map((r: Loose) => r.id)).toEqual([id]);
  });

  it("refuses Malafat's API key", async () => {
    const { h, apiKey } = await setup();
    expect((await h.app.request('/v1/receipts', { headers: apiKey })).status).toBe(403);
  });

  it('downloads a READY receipt and deletes one, idempotently, removing its object', async () => {
    const { h, org, as } = await setup();
    const receipt = await upload(h, as());
    await scanAll(h.store, h.storage);
    const dl = await read(await h.app.request(`/v1/receipts/${receipt.id}/download`, { headers: as() }));
    expect(dl).toMatchObject({ filename: 'cafe.jpg', mimeType: 'image/jpeg' });
    const del = () => h.app.request(`/v1/receipts/${receipt.id}`, { method: 'DELETE', headers: as() });
    expect((await del()).status).toBe(204);
    expect(h.storage.removed).toEqual([`org/${org.id}/expense-receipts/${receipt.id}`]);
    expect((await del()).status).toBe(204);
    expect((await h.app.request('/v1/receipts/00000000-0000-4000-8000-0000000000dd', { method: 'DELETE', headers: as() })).status).toBe(404);
  });

  it('signs an inline URL only when asked (MUT-260 D3), and refuses an unknown disposition', async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as());
    await scanAll(h.store, h.storage);
    const plain = await read(await h.app.request(`/v1/receipts/${receipt.id}/download`, { headers: as() }));
    expect(plain.url).not.toContain('disposition=inline');
    const attachment = await read(await h.app.request(`/v1/receipts/${receipt.id}/download?disposition=attachment`, { headers: as() }));
    expect(attachment.url).not.toContain('disposition=inline');
    const inline = await read(await h.app.request(`/v1/receipts/${receipt.id}/download?disposition=inline`, { headers: as() }));
    expect(inline).toMatchObject({ filename: 'cafe.jpg', mimeType: 'image/jpeg' });
    expect(inline.url).toContain('disposition=inline');
    expect((await h.app.request(`/v1/receipts/${receipt.id}/download?disposition=frame`, { headers: as() })).status).toBe(422);
  });

  it('keeps the MUT-44 flow: a receipt attached to an existing expense is FILED from the start (AC4)', async () => {
    const { h, as } = await setup();
    const expense = await read(await h.app.request('/v1/expenses', json(approveBody, { ...as(), ...idem() })));
    const started = await read(await h.app.request(`/v1/expenses/${expense.id}/receipts`, json(FILE, as())));
    expect(started.receipt).toMatchObject({ expenseId: expense.id, filingStatus: 'FILED' });
    h.storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType });
    // Its own expense's route completes it (that one checks the expense's room); the library's refuses to.
    expect((await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as() })).status).toBe(404);
    expect((await h.app.request(`/v1/expenses/${expense.id}/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as() })).status).toBe(200);
    expect(await read(await h.app.request('/v1/receipts/counts', { headers: as() }))).toEqual({ toReview: 0, filed: 1 });
  });
});

describe('MUT-441: how a receipt was captured, and whether the server is reading it', () => {
  it("keeps capture 'scanned' as the receipt's capture hint; absent is a photo; reading is null until the server reads", async () => {
    const { h, org, as } = await setup();
    const scanned = await read(await h.app.request('/v1/receipts/uploads', json({ ...FILE, capture: 'scanned' }, { ...as(), ...idem() })));
    expect(scanned.receipt).toMatchObject({ reading: null });
    expect((await h.store.expenseReceipts.getById(org.id, scanned.receipt.id))?.captureHint).toBe('SCANNED');
    const photo = await upload(h, as());
    expect(photo).toMatchObject({ reading: null });
    expect((await h.store.expenseReceipts.getById(org.id, photo.id))?.captureHint ?? 'PHOTO').toBe('PHOTO');
    const listed = await read(await h.app.request('/v1/receipts', { headers: as() }));
    expect(listed.items[0]).toMatchObject({ reading: null });
  });

  it("takes 'photo' and refuses any other capture value", async () => {
    const { h, as } = await setup();
    expect((await h.app.request('/v1/receipts/uploads', json({ ...FILE, capture: 'photo' }, { ...as(), ...idem() }))).status).toBe(201);
    expect((await h.app.request('/v1/receipts/uploads', json({ ...FILE, capture: 'fax' }, { ...as(), ...idem() }))).status).toBe(422);
  });
});

describe('MUT-441 R7: a client suggestion fills only what the server has not read', () => {
  const serverRead = {
    readerVersion: 'server-ocr-test-1',
    date: { value: '2026-10-21', source: 'ocr', confidence: 0.9 },
    totalMinor: { value: '1500', source: 'ocr', confidence: 0.88 },
  };
  const phoneRead = {
    readerVersion: 'phone-2.0',
    totalMinor: { value: '9900', source: 'ocr', confidence: 0.99 },
    currency: { value: 'ILS', source: 'qr', confidence: 1 },
    vendorName: { value: 'Cafe', source: 'vendor', confidence: 0.95 },
  };
  // The server's total has no currency (two decimals assumed), so the phone's money group, ILS included, is not taken
  // (MUT-441 review: currency and amounts merge as one group); the vendor still fills.
  const merged = { ...serverRead, readerVersion: 'phone-2.0', vendorName: phoneRead.vendorName };

  it("approve: the server's fields survive the phone's suggestion; absent ones are added", async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as(), { ...FILE, suggested: serverRead });
    const res = await h.app.request(`/v1/receipts/${receipt.id}/approve`, json({ ...approveBody, suggested: phoneRead }, { ...as(), ...idem() }));
    expect(res.status).toBe(201);
    expect((await read(res)).receipt.suggested).toEqual(merged);
  });

  it('approve: a server read in JOD takes the phone VAT only when the phone read the same currency', async () => {
    const { h, as } = await setup();
    const jodRead = { readerVersion: 'server-ocr-test-1', currency: { value: 'JOD', source: 'ocr', confidence: 0.9 }, totalMinor: { value: '15000', source: 'ocr', confidence: 0.9 } };
    const vat = { value: '2000', source: 'ocr', confidence: 0.9 };
    const other = await upload(h, as(), { ...FILE, suggested: jodRead });
    const otherRes = await h.app.request(`/v1/receipts/${other.id}/approve`, json({ ...approveBody, suggested: { readerVersion: 'phone-2.0', currency: { value: 'ILS', source: 'qr', confidence: 1 }, vatMinor: vat } }, { ...as(), ...idem() }));
    expect((await read(otherRes)).receipt.suggested).toEqual(jodRead);
    const same = await upload(h, as(), { ...FILE, suggested: jodRead });
    const sameRes = await h.app.request(`/v1/receipts/${same.id}/approve`, json({ ...approveBody, suggested: { readerVersion: 'phone-2.0', currency: { value: 'JOD', source: 'qr', confidence: 1 }, vatMinor: vat } }, { ...as(), ...idem() }));
    expect((await read(sameRes)).receipt.suggested).toEqual({ ...jodRead, readerVersion: 'phone-2.0', vatMinor: vat });
  });

  it('file onto an expense: the same', async () => {
    const { h, as } = await setup();
    const expense = await read(await h.app.request('/v1/expenses', json(approveBody, { ...as(), ...idem() })));
    const receipt = await upload(h, as(), { ...FILE, suggested: serverRead });
    const res = await h.app.request(`/v1/receipts/${receipt.id}/file`, json({ expenseId: expense.id, suggested: phoneRead }, { ...as(), ...idem() }));
    expect(res.status).toBe(200);
    expect((await read(res)).receipt.suggested).toEqual(merged);
  });

  it('PATCH …/suggestion: the same', async () => {
    const { h, as } = await setup();
    const receipt = await upload(h, as(), { ...FILE, suggested: serverRead });
    const res = await h.app.request(`/v1/receipts/${receipt.id}/suggestion`, json(phoneRead, { ...as(), 'if-match': String(receipt.version) }, 'PATCH'));
    expect(res.status).toBe(200);
    expect((await read(res)).suggested).toEqual(merged);
  });
});
