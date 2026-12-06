import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { ErrorReporter } from '../observability/reporter.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { HttpOcrClient, OcrReadError, type OcrClient, type OcrReadInput, type OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher, type ReadDispatcher, type ReadPhase } from '../receipts/reading/dispatcher.js';
import { googleOidcVerifier } from '../receipts/reading/oidc.js';
import { MAX_READ_ATTEMPTS, READ_GIVE_UP_MS, READ_LEASE_MS } from '../receipts/reading/reader.js';
import { receipt, REG_VALID_COMPANY } from '../receipts/extract/__tests__/fixtures.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { ReceiptSuggestion } from '../repositories/ports.js';
import { provisionUser } from './helpers/provision.js';

/** MUT-441: the server reads receipts — the complete trigger, the OIDC-only read job, its sweep, and the grant backlog. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const JOB_TOKEN = 'job-token-with-at-least-32-characters-long';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const JOB_PATH = '/jobs/v1/receipts/read';
const AUDIENCE = 'https://api.example.test';
const READ_SA = 'receipt-reads@proj.iam.gserviceaccount.com';
const SWEEP_SA = 'receipt-sweep@proj.iam.gserviceaccount.com';

/** A stand-in for Google's verifier: the token is `aud|email|verified`; a wrong audience throws, as verifyIdToken does. */
const fakeGoogle = {
  verifyIdToken: async ({ idToken, audience }: { idToken: string; audience: string }) => {
    const [aud, email, verified] = idToken.split('|');
    if (aud !== audience) throw new Error('Wrong recipient');
    return { getPayload: () => ({ aud, email, email_verified: verified === 'yes' }) };
  },
};
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const asQueue = bearer(`${AUDIENCE}|${READ_SA}|yes`);
const asScheduler = bearer(`${AUDIENCE}|${SWEEP_SA}|yes`);

/** The words a receipt says; no log line or report may carry any of them (AC5). */
const SECRET_WORDS = ['ZZTOPSECRETVENDOR', 'שופרסל'];
const SUPERMARKET = receipt([`${SECRET_WORDS[0]} שופרסל בע"מ`, `ח.פ ${REG_VALID_COMPANY}`, 'תאריך: 28/10/2026 14:32', 'לחם 8.90', 'חלב 6.50', 'סה"כ ₪15.40', 'מזומן 20.00', 'עודף 4.60']);

class FakeOcr implements OcrClient {
  readonly calls: Array<{ contentType: string; hint: string }> = [];
  next: () => Promise<OcrResult> = async () => ({ engine: 'test', lines: SUPERMARKET, pages: 1 });
  async read(input: OcrReadInput): Promise<OcrResult> {
    this.calls.push({ contentType: input.contentType, hint: input.hint });
    return this.next();
  }
}

class RecordingDispatcher implements ReadDispatcher {
  readonly asked: string[] = [];
  fail = false;
  /** MUT-1092: the hash-only job's asks, kept apart so `asked` stays the OCR reads. */
  readonly hashed: string[] = [];
  async enqueue(receiptId: string, attempt: number, phase?: ReadPhase): Promise<void> {
    if (this.fail) throw new Error('Cloud Tasks unavailable');
    if (phase === 'hash') this.hashed.push(receiptId);
    else this.asked.push(`${receiptId}-${attempt}`);
  }
}

function capture() {
  const lines: string[] = [];
  const logger = pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) });
  const reports: unknown[] = [];
  const reporter: ErrorReporter = {
    enabled: true,
    captureException: (err, tags) => void reports.push({ err: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack, cause: (err as { cause?: unknown }).cause } : err, tags }),
    captureMessage: (level, message, tags) => void reports.push({ level, message, tags }),
    flush: async () => true,
  };
  return { lines, logger, reports, reporter };
}

interface Options {
  reading?: boolean;
  dispatcher?: 'inline' | 'recording';
  verifier?: boolean;
  ocr?: OcrClient;
}

function harness(opts: Options = {}) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-10-28T09:00:00Z') };
  const ocr = opts.ocr ?? new FakeOcr();
  const dispatcher = opts.dispatcher === 'recording' ? new RecordingDispatcher() : new InlineDispatcher();
  const logs = capture();
  const app = createApp({
    store,
    logger: logs.logger,
    reporter: logs.reporter,
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    jobToken: JOB_TOKEN,
    receiptReading: opts.reading === false ? null : { ocr, dispatcher },
    receiptReadVerifier: opts.verifier === false ? null : googleOidcVerifier({ audience: AUDIENCE, allowedEmails: [READ_SA, SWEEP_SA], client: fakeGoogle }),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, storage, clock, ocr, dispatcher, logs };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
const FILE = { filename: 'receipt.jpg', mimeType: 'image/jpeg', sizeBytes: 2048 };
const grantRetired = (h: Harness, userId: string) => h.app.request(`/admin/v1/users/${userId}/features/receipt_reading`, { method: 'PUT', headers: admin });

async function setup(opts: Options = {}) {
  const h = harness(opts);
  const org = await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
  const email = `reader${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Nour Haddad', organizationId: org.id, locale: 'en' });
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': org.id, ...SAME_ORIGIN };
  return { h, orgId: org.id as string, userId: created.user.id as string, as };
}

/** Start and put a library receipt; complete it unless told not to. */
async function upload(h: Harness, as: Record<string, string>, body: object = FILE, complete = true): Promise<Loose> {
  const started = await read(await h.app.request('/v1/receipts/uploads', json(body, { ...as, ...idem() })));
  h.storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
  if (!complete) return started.receipt;
  const done = await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as });
  expect(done.status).toBe(200);
  return read(done);
}

const stored = async (h: Harness, orgId: string, id: string) => (await h.store.expenseReceipts.getById(orgId, id))!;
const job = (h: Harness, body: unknown, headers: Record<string, string> = asQueue) =>
  h.app.request(JOB_PATH, body === undefined ? { method: 'POST', headers } : json(body, headers));
const idle = (h: Harness) => (h.dispatcher instanceof InlineDispatcher ? h.dispatcher.idle() : Promise.resolve());

describe('complete asks the server to read (D3, F5, R10 #5)', () => {
  it('flag on, any uploader (MUT-659: no grant), no suggestion: PENDING in the complete, then read in this process (inline)', async () => {
    const { h, orgId, as } = await setup();
    const done = await upload(h, as, { ...FILE, capture: 'scanned' });
    expect(done.reading).toBe('pending');
    const pending = await stored(h, orgId, done.id);
    expect(pending).toMatchObject({ readStatus: 'PENDING', readRequestedAt: h.clock.now });
    await idle(h);
    const after = await stored(h, orgId, done.id);
    expect(after).toMatchObject({ readStatus: 'DONE', readAttempts: 1, readLeaseUntil: null, version: pending.version + 1 });
    expect(after.suggested).toMatchObject({ readerVersion: 'server-ocr-test-5', totalMinor: { value: '1540', source: 'ocr' }, date: { value: '2026-10-28' }, currency: { value: 'ILS' } });
    expect((h.ocr as FakeOcr).calls).toEqual([{ contentType: 'image/jpeg', hint: 'scanned' }]);
    expect((await read(await h.app.request(`/v1/receipts/${done.id}`, { headers: as }))).reading).toBe('done');
  });

  it('flag off: NONE, nothing queued', async () => {
    const { h, orgId, as } = await setup({ reading: false });
    const done = await upload(h, as);
    expect(done.reading).toBeNull();
    expect((await stored(h, orgId, done.id)).readStatus ?? 'NONE').toBe('NONE');
  });

  it('MUT-659: an uploader with no feature grant at all is read: PENDING and asked once', async () => {
    const { h, orgId, userId, as } = await setup({ dispatcher: 'recording' });
    expect(await h.store.features.activeFor(userId)).toEqual([]);
    const done = await upload(h, as);
    expect((await stored(h, orgId, done.id)).readStatus).toBe('PENDING');
    expect((h.dispatcher as RecordingDispatcher).asked).toEqual([`${done.id}-0`]);
  });

  it('F5: an uploader who is gone is SKIPPED, never read', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const started = await upload(h, as, FILE, false);
    const raw = (h.store as unknown as { expReceipts: Map<string, { uploadedByUserId: string | null }> }).expReceipts.get(started.id)!;
    raw.uploadedByUserId = null;
    await h.app.request(`/v1/receipts/${started.id}/complete`, { method: 'POST', headers: as });
    expect((await stored(h, orgId, started.id)).readStatus).toBe('SKIPPED');
    expect((h.dispatcher as RecordingDispatcher).asked).toEqual([]);
  });

  it('a suggestion that already has every field is SKIPPED', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const f = (value: string) => ({ value, source: 'ocr', confidence: 0.9 });
    const full = { readerVersion: 'phone-1', date: f('2026-10-28'), totalMinor: f('100'), currency: f('ILS'), vatMinor: f('15'), vatRateBasisPoints: { value: 1800, source: 'ocr', confidence: 0.9 }, vendorName: f('Cafe'), registrationNo: f(REG_VALID_COMPANY), phone: f('03-1234567'), email: f('a@b.co') };
    const done = await upload(h, as, { ...FILE, suggested: full });
    expect((await stored(h, orgId, done.id)).readStatus).toBe('SKIPPED');
  });

  it('a failed enqueue still answers 200 with the receipt PENDING, and the sweep asks again', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const dispatcher = h.dispatcher as RecordingDispatcher;
    dispatcher.fail = true;
    const done = await upload(h, as);
    expect(done.reading).toBe('pending');
    expect(h.logs.lines.some((l) => l.includes('read_enqueue_failed'))).toBe(true);
    dispatcher.fail = false;
    const swept = await job(h, undefined, asScheduler);
    expect(swept.status).toBe(200);
    expect(await read(swept)).toEqual({ status: 'swept', enqueued: 1, failed: 0, enqueueErrors: 0 });
    expect(dispatcher.asked).toEqual([`${done.id}-0`]);
    expect((await job(h, { receiptId: done.id })).status).toBe(200);
    expect((await stored(h, orgId, done.id)).readStatus).toBe('DONE');
  });

  it('a retried complete re-asks for a receipt still waiting, and never for one already read', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const dispatcher = h.dispatcher as RecordingDispatcher;
    const done = await upload(h, as);
    expect((await h.app.request(`/v1/receipts/${done.id}/complete`, { method: 'POST', headers: as })).status).toBe(200);
    expect(dispatcher.asked).toEqual([`${done.id}-0`, `${done.id}-0`]);
    await job(h, { receiptId: done.id });
    expect((await stored(h, orgId, done.id)).readStatus).toBe('DONE');
    await h.app.request(`/v1/receipts/${done.id}/complete`, { method: 'POST', headers: as });
    expect(dispatcher.asked).toHaveLength(2);
  });
});

describe('POST /jobs/v1/receipts/read: Google OIDC only (R8)', () => {
  it('refuses a missing token, a wrong audience, an unverified or unknown email, and the shared job token', async () => {
    const { h, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    for (const headers of [{}, bearer(`https://other.test|${READ_SA}|yes`), bearer(`${AUDIENCE}|${READ_SA}|no`), bearer(`${AUDIENCE}|someone@evil.test|yes`), { 'x-job-token': JOB_TOKEN }]) {
      const res = await job(h, { receiptId: done.id }, headers);
      expect(res.status).toBe(401);
      expect((await read(res)).error.code).toBe('JOB_UNAUTHORIZED');
    }
    // The shared token still opens the other jobs.
    expect((await h.app.request('/jobs/v1/oauth/cleanup', { method: 'POST', headers: { 'x-job-token': JOB_TOKEN } })).status).not.toBe(401);
  });

  it('answers 503 JOBS_NOT_CONFIGURED with no verifier, and 200 off with the flag off', async () => {
    const unconfigured = await setup({ verifier: false });
    expect((await job(unconfigured.h, undefined)).status).toBe(503);
    const off = await setup({ reading: false });
    const res = await job(off.h, undefined);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ status: 'off' });
  });

  it('MUT-1332: a thumb task with no thumbnailer configured answers 200 off, whatever SERVER_OCR is', async () => {
    for (const reading of [true, false]) {
      const { h } = await setup({ reading, dispatcher: 'recording' });
      const res = await job(h, { receiptId: '0b6f3a52-1c1e-4a4e-9a52-5d1b8c0e2f11', phase: 'thumb' });
      expect(res.status).toBe(200);
      expect(await read(res)).toEqual({ status: 'off' });
    }
  });

  it('refuses a body that is not {receiptId}', async () => {
    const { h } = await setup({ dispatcher: 'recording' });
    expect((await job(h, { receiptId: 'nope' })).status).toBe(422);
  });
});

describe('the read (claim, lease, end states)', () => {
  it('R10 #10: a retry during a live lease is a 200 no-op; an unknown receipt is none', async () => {
    const { h, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    const claimed = await h.store.expenseReceipts.claimRead(done.id, h.clock.now, READ_LEASE_MS);
    expect(claimed.kind).toBe('claimed');
    const busy = await job(h, { receiptId: done.id });
    expect(busy.status).toBe(200);
    expect(await read(busy)).toEqual({ status: 'busy' });
    expect((h.ocr as FakeOcr).calls).toHaveLength(0);
    expect(await read(await job(h, { receiptId: '00000000-0000-4000-8000-000000000000' }))).toEqual({ status: 'none' });
  });

  it('a deleted receipt is SKIPPED and given nothing', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    expect((await h.app.request(`/v1/receipts/${done.id}`, { method: 'DELETE', headers: as })).status).toBe(204);
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'skipped' });
    const raw = (h.store as unknown as { expReceipts: Map<string, Loose> }).expReceipts.get(done.id);
    expect(raw).toMatchObject({ readStatus: 'SKIPPED', suggested: null });
    expect((h.ocr as FakeOcr).calls).toHaveLength(0);
    void orgId;
  });

  it('F8: approved while the read was pending, the late read writes nothing', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    const approve = await h.app.request(`/v1/receipts/${done.id}/approve`, json({ occurredOn: '2026-10-28', amount: '15.40', currency: 'ILS', vendor: 'Shop' }, { ...as, ...idem() }));
    expect(approve.status).toBe(201);
    const filed = await stored(h, orgId, done.id);
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'skipped' });
    const after = await stored(h, orgId, done.id);
    expect(after).toMatchObject({ readStatus: 'SKIPPED', suggested: filed.suggested, version: filed.version });
  });

  it('F8: filed during the OCR call, the read lands on a FILED receipt and writes nothing', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    const ocr = h.ocr as FakeOcr;
    ocr.next = async () => {
      await h.app.request(`/v1/receipts/${done.id}/approve`, json({ occurredOn: '2026-10-28', amount: '15.40', currency: 'ILS', vendor: 'Shop' }, { ...as, ...idem() }));
      return { engine: 'test', lines: SUPERMARKET, pages: 1 };
    };
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'skipped' });
    expect((await stored(h, orgId, done.id)).suggested).toBeNull();
  });

  it('a person editing during the read: the read merges again onto their suggestion, theirs kept (AC3)', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    const ocr = h.ocr as FakeOcr;
    const theirs: ReceiptSuggestion = { readerVersion: 'phone-1', totalMinor: { value: '9999', source: 'ocr', confidence: 0.9 } };
    ocr.next = async () => {
      const r = await stored(h, orgId, done.id);
      await h.store.expenseReceipts.setSuggested(orgId, done.id, r.version, theirs);
      return { engine: 'test', lines: SUPERMARKET, pages: 1 };
    };
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'done' });
    const after = await stored(h, orgId, done.id);
    expect(after.suggested?.totalMinor?.value).toBe('9999');
    expect(after.suggested?.date?.value).toBe('2026-10-28');
  });

  it('MUT-254: a registration no. that names a saved vendor fills the vendor name from it', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    await h.store.vendors.resolve({ organizationId: orgId, name: 'Shufersal Ltd', registrationNo: REG_VALID_COMPANY }, h.clock.now);
    const done = await upload(h, as);
    await job(h, { receiptId: done.id });
    expect((await stored(h, orgId, done.id)).suggested?.vendorName).toEqual({ value: 'Shufersal Ltd', source: 'vendor', confidence: 1 });
  });

  describe('MUT-775: a known vendor’s registration no. fills the vendor and its last category', () => {
    /** A vendor saved the way a person saves one: an expense naming it, its registration no. and a category. */
    async function savedVendor(h: Harness, as: Record<string, string>, name: string) {
      const travel = await read(await h.app.request('/v1/expense-categories', json({ name: 'Travel' }, { ...as, ...idem() })));
      const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-20', amount: '12.00', currency: 'ILS', vendor: name, vendorDetails: { registrationNo: REG_VALID_COMPANY }, categoryId: travel.id }, { ...as, ...idem() }));
      expect(res.status).toBe(201);
      return travel.id as string;
    }
    const review = async (h: Harness, as: Record<string, string>, id: string) => read(await h.app.request(`/v1/receipts/${id}`, { headers: as }));

    it('AC1: the review opens with the vendor’s name, confident, and its last category', async () => {
      const { h, as } = await setup({ dispatcher: 'recording' });
      const travel = await savedVendor(h, as, 'Shufersal Ltd');
      const done = await upload(h, as);
      expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'done' });
      const got = await review(h, as, done.id);
      expect(got.suggested.vendorName).toEqual({ value: 'Shufersal Ltd', source: 'vendor', confidence: 1 });
      expect(got.vendorDefaults).toMatchObject({ vendorId: expect.any(String), categoryId: travel });
    });

    it('AC2: no saved vendor has the number: the vendor stays as read and there are no defaults', async () => {
      const { h, as } = await setup({ dispatcher: 'recording' });
      const done = await upload(h, as);
      await job(h, { receiptId: done.id });
      const got = await review(h, as, done.id);
      expect(got.suggested.vendorName.source).toBe('ocr');
      expect(got.vendorDefaults).toBeNull();
    });

    it('D4: a vendor name already on the receipt is never overwritten; the category is still offered as a default', async () => {
      const { h, orgId, as } = await setup({ dispatcher: 'recording' });
      const travel = await savedVendor(h, as, 'Shufersal Ltd');
      const done = await upload(h, as);
      const theirs: ReceiptSuggestion = { readerVersion: 'phone-1', vendorName: { value: 'My corner shop', source: 'ocr', confidence: 0.9 } };
      const r = await stored(h, orgId, done.id);
      await h.store.expenseReceipts.setSuggested(orgId, done.id, r.version, theirs);
      await job(h, { receiptId: done.id });
      const got = await review(h, as, done.id);
      expect(got.suggested.vendorName).toEqual(theirs.vendorName);
      expect(got.vendorDefaults).toMatchObject({ categoryId: travel });
    });

    it('AC3: a vendor saved on another profile never fills a receipt on this one', async () => {
      const { h, as, userId } = await setup({ dispatcher: 'recording' });
      const b = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Studio ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))).id as string;
      await h.app.request(`/admin/v1/users/${userId}/memberships`, json({ organizationId: b }, admin));
      await savedVendor(h, as, 'Shufersal Ltd');
      const done = await upload(h, as);
      expect((await h.app.request(`/v1/receipts/${done.id}/move`, json({ profileId: b }, { ...as, ...idem() }))).status).toBe(200);
      expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'done' });
      const got = await review(h, { ...as, 'x-mutaba3a-profile': b }, done.id);
      expect(got.suggested.vendorName.source).toBe('ocr');
      expect(got.vendorDefaults).toBeNull();
    });
  });

  it('OCR unreadable: FAILED with its reason, 200, no retry', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    (h.ocr as FakeOcr).next = async () => {
      throw new OcrReadError('unreadable');
    };
    const res = await job(h, { receiptId: done.id });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ status: 'failed' });
    expect(await stored(h, orgId, done.id)).toMatchObject({ readStatus: 'FAILED', readFailReason: 'unreadable', readLeaseUntil: null });
    expect((await read(await h.app.request(`/v1/receipts/${done.id}`, { headers: as }))).reading).toBe('failed');
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'none' });
  });

  it('OCR timeout: 503 so Cloud Tasks retries, attempts counted, lease given back; a fourth claim gives up', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    (h.ocr as FakeOcr).next = async () => {
      throw new OcrReadError('timeout');
    };
    for (let attempt = 1; attempt <= MAX_READ_ATTEMPTS; attempt += 1) {
      const res = await job(h, { receiptId: done.id });
      expect(res.status).toBe(503);
      expect(await read(res)).toEqual({ status: 'retry' });
      expect(await stored(h, orgId, done.id)).toMatchObject({ readStatus: 'PENDING', readAttempts: attempt, readLeaseUntil: null });
    }
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'failed' });
    expect(await stored(h, orgId, done.id)).toMatchObject({ readStatus: 'FAILED', readFailReason: 'exhausted' });
    expect((h.ocr as FakeOcr).calls).toHaveLength(MAX_READ_ATTEMPTS);
  });

  it('the sweep gives up on 3 attempts or 30 minutes, and asks again for the rest by attempt-named task', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const tried = await upload(h, as);
    const old = await upload(h, as);
    const fresh = await upload(h, as);
    const raw = (h.store as unknown as { expReceipts: Map<string, Loose> }).expReceipts;
    raw.get(tried.id).readAttempts = MAX_READ_ATTEMPTS;
    // The 30 minutes run from the first claim, once there has been one (MUT-441 review).
    raw.get(old.id).readAttempts = 1;
    raw.get(old.id).readFirstClaimedAt = new Date(h.clock.now.getTime() - READ_GIVE_UP_MS - 1);
    raw.get(fresh.id).readAttempts = 1;
    const dispatcher = h.dispatcher as RecordingDispatcher;
    dispatcher.asked.length = 0;
    expect(await read(await job(h, undefined, asScheduler))).toEqual({ status: 'swept', enqueued: 1, failed: 2, enqueueErrors: 0 });
    expect(dispatcher.asked).toEqual([`${fresh.id}-1`]);
    for (const id of [tried.id, old.id]) expect(await stored(h, orgId, id)).toMatchObject({ readStatus: 'FAILED', readFailReason: 'exhausted' });
    // A receipt under a live lease is left to its reader.
    await h.store.expenseReceipts.claimRead(fresh.id, h.clock.now, READ_LEASE_MS);
    expect(await read(await job(h, undefined, asScheduler))).toMatchObject({ enqueued: 0, failed: 0 });
  });

  it('a backlog receipt asked for 2 h ago and never claimed is still read, not given up on (MUT-441 review)', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const waiting = await upload(h, as);
    const raw = (h.store as unknown as { expReceipts: Map<string, Loose> }).expReceipts;
    raw.get(waiting.id).readRequestedAt = new Date(h.clock.now.getTime() - 2 * 60 * 60_000);
    const dispatcher = h.dispatcher as RecordingDispatcher;
    dispatcher.asked.length = 0;
    expect(await read(await job(h, undefined, asScheduler))).toEqual({ status: 'swept', enqueued: 1, failed: 0, enqueueErrors: 0 });
    expect(dispatcher.asked).toEqual([`${waiting.id}-0`]);
    expect(await read(await job(h, { receiptId: waiting.id }))).toEqual({ status: 'done' });
    expect(await stored(h, orgId, waiting.id)).toMatchObject({ readStatus: 'DONE' });
    expect((h.ocr as FakeOcr).calls).toHaveLength(1);
  });

  it('a read past 30 minutes since its first claim is given up on at the next claim', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const slow = await upload(h, as);
    (h.ocr as FakeOcr).next = async () => {
      throw new OcrReadError('timeout');
    };
    expect(await read(await job(h, { receiptId: slow.id }))).toEqual({ status: 'retry' });
    h.clock.now = new Date(h.clock.now.getTime() + READ_GIVE_UP_MS + 1);
    expect(await read(await job(h, { receiptId: slow.id }))).toEqual({ status: 'failed' });
    expect(await stored(h, orgId, slow.id)).toMatchObject({ readStatus: 'FAILED', readFailReason: 'exhausted' });
    expect((h.ocr as FakeOcr).calls).toHaveLength(1);
  });

  it('a read that found nothing new on an incomplete suggestion is DONE, unchanged', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    (h.ocr as FakeOcr).next = async () => ({ engine: 'test', lines: [], pages: 1 });
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'done' });
    expect(await stored(h, orgId, done.id)).toMatchObject({ readStatus: 'DONE', suggested: null, version: done.version });
  });
});

/**
 * MUT-527 (flake fix): blanks what holds digits by chance — UUIDs (request and receipt ids) and pino's `time`, `pid`
 * and `durationMs` — so a search for a receipt number such as 1540 meets only receipt text, never a random id.
 */
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const NOISY_NUMBERS = /(\\?"(?:time|pid|durationMs)\\?"\s*:\s*)-?\d+(?:\.\d+)?/g;
const scrubIds = (text: string) => text.replace(UUID_PATTERN, '<id>').replace(NOISY_NUMBERS, '$10');

describe('AC5 / R10 #3: no receipt text reaches a log line or Sentry', () => {
  const sidecar = (body: string, status = 200) => new HttpOcrClient({ baseUrl: 'http://localhost:8790', fetch: async () => new Response(body, { status, headers: { 'content-type': 'application/json' } }) });
  const leak = `{"engine":"x","lines":[{"text":"${SECRET_WORDS[0]} ${SECRET_WORDS[1]}","conf":2,"box":[0,0,1,1]}],"pages":1}`;

  for (const [name, body] of [
    ['malformed (a field out of range)', leak],
    ['truncated', leak.slice(0, 60)],
    ['not JSON at all', `<html>${SECRET_WORDS[0]}</html>`],
  ] as const) {
    it(`a ${name} sidecar body: retry, and nothing it said is logged or reported`, async () => {
      const { h, orgId, as } = await setup({ dispatcher: 'recording', ocr: sidecar(body) });
      const done = await upload(h, as);
      const res = await job(h, { receiptId: done.id });
      expect(res.status).toBe(503);
      expect(await stored(h, orgId, done.id)).toMatchObject({ readStatus: 'PENDING', readAttempts: 1 });
      const seen = JSON.stringify([h.logs.lines, h.logs.reports]);
      for (const word of SECRET_WORDS) expect(seen).not.toContain(word);
      expect(h.logs.lines.some((l) => l.includes('"code":"malformed"'))).toBe(true);
    });
  }

  // Part B: a store call on the read path that throws with the suggestion in its message (a Prisma validation error
  // echoes the data it was given) is retried under the fixed `store_failed` code, and its message goes nowhere.
  const echo = () => new Error(`Invalid value for vendorName: "${SECRET_WORDS[0]} ${SECRET_WORDS[1]}", totalMinor 1540`);
  for (const [name, breakStore] of [
    ['saving the suggestion (finishRead)', (h: Harness) => { h.store.expenseReceipts.finishRead = async () => { throw echo(); }; }],
    ['the vendor lookup', (h: Harness) => { h.store.vendors.findByRegistration = async () => { throw echo(); }; }],
  ] as const) {
    it(`a store error in ${name} carrying receipt text: retry, logged as store_failed, the text nowhere`, async () => {
      const { h, orgId, as } = await setup({ dispatcher: 'recording' });
      const done = await upload(h, as);
      breakStore(h);
      const res = await job(h, { receiptId: done.id });
      expect(res.status).toBe(503);
      expect(await stored(h, orgId, done.id)).toMatchObject({ readStatus: 'PENDING', readAttempts: 1, readLeaseUntil: null });
      const seen = scrubIds(JSON.stringify([h.logs.lines, h.logs.reports]));
      for (const word of [...SECRET_WORDS, '1540']) expect(seen).not.toContain(word);
      expect(h.logs.lines.some((l) => l.includes('"code":"store_failed"'))).toBe(true);
    });
  }

  it('a store error that escapes the read (the claim) reaches the error handler as a fixed message with no cause', async () => {
    const { h, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    h.store.expenseReceipts.claimRead = async () => { throw echo(); };
    const res = await job(h, { receiptId: done.id });
    expect(res.status).toBe(500);
    const seen = scrubIds(JSON.stringify([h.logs.lines, h.logs.reports, await res.text()]));
    for (const word of [...SECRET_WORDS, '1540']) expect(seen).not.toContain(word);
    expect(h.logs.reports).toEqual(expect.arrayContaining([expect.objectContaining({ err: expect.objectContaining({ name: 'OcrReadError', message: 'Saving the reading failed', cause: undefined }) })]));
  });

  it('a successful read logs counts only', async () => {
    const { h, as } = await setup({ dispatcher: 'recording' });
    const done = await upload(h, as);
    await job(h, { receiptId: done.id });
    const seen = scrubIds(JSON.stringify([h.logs.lines, h.logs.reports]));
    for (const word of [...SECRET_WORDS, '15.40', REG_VALID_COMPANY]) expect(seen).not.toContain(word);
    expect(h.logs.lines.some((l) => l.includes('"status":"done"') && l.includes('"lines":8'))).toBe(true);
  });
});

describe('MUT-659: receipt_reading is no longer a feature', () => {
  it('granting it is refused and changes nothing about reading', async () => {
    const { h, orgId, userId, as } = await setup({ dispatcher: 'recording' });
    expect((await grantRetired(h, userId)).status).toBe(422);
    expect(await h.store.features.activeFor(userId)).toEqual([]);
    const done = await upload(h, as);
    expect((await stored(h, orgId, done.id)).readStatus).toBe('PENDING');
  });
});

describe('MUT-503 (D6): a receipt moved to another profile while it is being read', () => {
  async function withSecondProfile(opts: Options = {}) {
    const s = await setup({ dispatcher: 'recording', ...opts });
    const b = (await read(await s.h.app.request('/admin/v1/organizations', json({ name: `Studio ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))).id as string;
    await s.h.app.request(`/admin/v1/users/${s.userId}/memberships`, json({ organizationId: b }, admin));
    const moveTo = (receiptId: string) => s.h.app.request(`/v1/receipts/${receiptId}/move`, json({ profileId: b }, { ...s.as, ...idem() }));
    return { ...s, b, moveTo };
  }

  /** Moves the receipt the first time the reader asks storage for its bytes, before they are read. */
  function moveOnFirstRead(h: Harness, move: () => Response | Promise<Response>) {
    const realRead = h.storage.read.bind(h.storage);
    let once = true;
    h.storage.read = async (key: string) => {
      if (once) {
        once = false;
        expect((await move()).status).toBe(200);
      }
      return realRead(key);
    };
  }

  it('moved before its bytes were read: the old file is gone, so the read is retried (503), not FAILED, and the try is not counted', async () => {
    const { h, b, as, moveTo } = await withSecondProfile();
    const done = await upload(h, as);
    moveOnFirstRead(h, () => moveTo(done.id));
    const res = await job(h, { receiptId: done.id });
    expect(res.status).toBe(503);
    expect(await read(res)).toEqual({ status: 'retry' });
    const retried = await stored(h, b, done.id);
    expect(retried).toMatchObject({ readStatus: 'PENDING', readAttempts: 0, readLeaseUntil: null });
    expect(retried.readFailReason ?? null).toBeNull();

    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'done' });
    const after = await stored(h, b, done.id);
    expect(after).toMatchObject({ readStatus: 'DONE', readAttempts: 1 });
    expect(after.suggested?.totalMinor?.value).toBe('1540');
  });

  it('moved during its third try: the retry is not given up on', async () => {
    const { h, orgId, b, as, moveTo } = await withSecondProfile();
    const done = await upload(h, as);
    (h.ocr as FakeOcr).next = async () => {
      throw new OcrReadError('timeout');
    };
    await job(h, { receiptId: done.id });
    await job(h, { receiptId: done.id });
    expect((await stored(h, orgId, done.id)).readAttempts).toBe(2);
    (h.ocr as FakeOcr).next = async () => ({ engine: 'test', lines: SUPERMARKET, pages: 1 });
    moveOnFirstRead(h, () => moveTo(done.id));
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'retry' });
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'done' });
    expect((await stored(h, b, done.id)).readStatus).toBe('DONE');
  });

  it('moved during the OCR call: the reading lands on the moved receipt, with the vendor saved on its new profile', async () => {
    const { h, b, as, moveTo } = await withSecondProfile();
    await h.store.vendors.resolve({ organizationId: b, name: 'Shufersal Ltd', registrationNo: REG_VALID_COMPANY }, h.clock.now);
    const done = await upload(h, as);
    (h.ocr as FakeOcr).next = async () => {
      expect((await moveTo(done.id)).status).toBe(200);
      return { engine: 'test', lines: SUPERMARKET, pages: 1 };
    };
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'done' });
    const after = await stored(h, b, done.id);
    expect(after.readStatus).toBe('DONE');
    expect(after.suggested?.totalMinor?.value).toBe('1540');
    expect(after.suggested?.vendorName).toEqual({ value: 'Shufersal Ltd', source: 'vendor', confidence: 1 });
  });

  it('a file missing for any other reason is still FAILED missing', async () => {
    const { h, orgId, as } = await withSecondProfile();
    const done = await upload(h, as);
    h.storage.objects.delete((await stored(h, orgId, done.id)).storageKey);
    expect(await read(await job(h, { receiptId: done.id }))).toEqual({ status: 'failed' });
    expect(await stored(h, orgId, done.id)).toMatchObject({ readStatus: 'FAILED', readFailReason: 'missing' });
  });
});

/** MUT-1092 (epic MUT-1055): the content hash and the upload batch id. The uploaded bytes are [1, 2, 3] (see `upload`). */
describe('MUT-1092: content hash and upload batch id', () => {
  const SHA = createHash('sha256').update(new Uint8Array([1, 2, 3])).digest('hex');
  const BATCH = '5d0c1a52-1f6e-4a5e-9a52-0b0c2f7f6a11';

  it('the read stores the SHA-256 of the stored bytes, once; a re-read leaves it', async () => {
    const { h, orgId, as } = await setup();
    const done = await upload(h, as);
    await idle(h);
    const after = await stored(h, orgId, done.id);
    expect(after.contentSha256).toBe(SHA);
    expect(await h.store.expenseReceipts.setContentHash(done.id, 'f'.repeat(64))).toBe(false);
    expect((await stored(h, orgId, done.id)).contentSha256).toBe(SHA);
    // never on a log line, never on the wire
    expect(h.logs.lines.some((l) => l.includes(SHA))).toBe(false);
    expect(JSON.stringify(await read(await h.app.request(`/v1/receipts/${done.id}`, { headers: as })))).not.toContain(SHA);
  });

  it('a receipt no OCR read is coming for (a complete suggestion: SKIPPED) is hashed by the hash phase', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const f = (value: string) => ({ value, source: 'ocr', confidence: 0.9 });
    const full = { readerVersion: 'phone-1', date: f('2026-10-28'), totalMinor: f('100'), currency: f('ILS'), vatMinor: f('15'), vatRateBasisPoints: { value: 1800, source: 'ocr', confidence: 0.9 }, vendorName: f('Cafe'), registrationNo: f(REG_VALID_COMPANY), phone: f('03-1234567'), email: f('a@b.co') };
    const done = await upload(h, as, { ...FILE, suggested: full });
    expect((await stored(h, orgId, done.id)).readStatus).toBe('SKIPPED');
    const dispatcher = h.dispatcher as RecordingDispatcher;
    expect(dispatcher.asked).toEqual([]);
    expect(dispatcher.hashed).toEqual([done.id]);
    expect(await read(await job(h, { receiptId: done.id, phase: 'hash' }))).toEqual({ status: 'done' });
    expect((await stored(h, orgId, done.id)).contentSha256).toBe(SHA);
    // idempotent: a second run finds it hashed
    expect(await read(await job(h, { receiptId: done.id, phase: 'hash' }))).toEqual({ status: 'none' });
  });

  it('the hash phase answers none for a deleted or missing receipt, and needs the job token like every phase', async () => {
    const { h } = await setup({ dispatcher: 'recording' });
    expect(await read(await job(h, { receiptId: '00000000-0000-4000-8000-000000000000', phase: 'hash' }))).toEqual({ status: 'none' });
    expect((await job(h, { receiptId: '00000000-0000-4000-8000-000000000000', phase: 'hash' }, {})).status).toBe(401);
  });

  it('listUnhashed pages live READY receipts without a hash (the backfill)', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const a = await upload(h, as);
    const b = await upload(h, as);
    await h.store.expenseReceipts.setContentHash(a.id, SHA);
    const rest = await h.store.expenseReceipts.listUnhashed(10);
    expect(rest.map((r) => r.id)).toEqual([b.id]);
    expect(await h.store.expenseReceipts.listUnhashed(10, b.id)).toEqual([]);
    void orgId;
  });

  it('POST /v1/receipts/uploads keeps the batchId, and the receipt says it', async () => {
    const { h, orgId, as } = await setup({ dispatcher: 'recording' });
    const withBatch = await upload(h, as, { ...FILE, batchId: BATCH });
    expect(withBatch.uploadBatchId).toBe(BATCH);
    expect((await stored(h, orgId, withBatch.id)).uploadBatchId).toBe(BATCH);
    const library = await read(await h.app.request('/v1/receipts', { headers: as }));
    expect(library.items.find((i: Loose) => i.id === withBatch.id).uploadBatchId).toBe(BATCH);
  });

  it('without a batchId the receipt has none; a batchId that is not a uuid is a 422', async () => {
    const { h, as } = await setup({ dispatcher: 'recording' });
    expect((await upload(h, as)).uploadBatchId).toBeNull();
    const bad = await h.app.request('/v1/receipts/uploads', json({ ...FILE, batchId: 'not-a-uuid' }, { ...as, ...idem() }));
    expect(bad.status).toBe(422);
  });
});
