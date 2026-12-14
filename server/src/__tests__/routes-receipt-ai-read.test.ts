import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { ErrorReporter } from '../observability/reporter.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { RECEIPT_AI_CONSENT_VERSION } from '../receipts/ai/consent.js';
import { meterAiRead } from '../receipts/ai/meter.js';
import { AiReadError, aiReaderVersion, type AiReadInput, type AiTier, type ReceiptAiModel } from '../receipts/ai/model.js';
import type { AiRead } from '../receipts/ai/schema.js';
import type { ReceiptAiReadEvent } from '../receipts/ai/telemetry.js';
import type { OcrClient, OcrReadInput, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { googleOidcVerifier } from '../receipts/reading/oidc.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { ReceiptSuggestion, SuggestionSource } from '../repositories/ports.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1009 (epic MUT-1006): the AI fallback's phase of the read job, end to end on the memory store with a fake model
 * (no network): who it reads for, what it fills, the totals re-check, the escalation, failures, the sweep, the job's
 * phase, the opt-in's `readFirst`, and that no receipt text reaches a log line, a report or the event.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const COOKIE = 'mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const JOB_PATH = '/jobs/v1/receipts/read';
const AUDIENCE = 'https://api.example.test';
const READ_SA = 'receipt-reads@proj.iam.gserviceaccount.com';
const fakeGoogle = {
  verifyIdToken: async ({ idToken, audience }: { idToken: string; audience: string }) => {
    const [aud, email, verified] = idToken.split('|');
    if (aud !== audience) throw new Error('Wrong recipient');
    return { getPayload: () => ({ aud, email, email_verified: verified === 'yes' }) };
  },
};
const asQueue = { authorization: `Bearer ${AUDIENCE}|${READ_SA}|yes` };

/** What a receipt says; none of it may reach a log line, a report or the event. */
const SECRET = 'ZZAISECRETVENDOR';

const f = <T>(value: T, confidence = 0.9, source: SuggestionSource = 'ocr') => ({ value, source, confidence });
const ai = <T>(value: T, confidence = 0.92) => f(value, confidence, 'ai');

class FakeOcr implements OcrClient {
  readonly calls: Array<{ aiImage: string | undefined }> = [];
  async read(input: OcrReadInput): Promise<OcrResult> {
    this.calls.push({ aiImage: input.aiImage });
    if (input.aiImage === 'only') return { engine: 'ai-image', lines: [], pages: 1, aiImage: { mime: 'image/jpeg', base64: 'AAAA' } };
    // The OCR read finds nothing: what was uploaded stays as it was, so each test sets the starting suggestion.
    return { engine: 'test', lines: [], pages: 1 };
  }
}

type Answer = (input: AiReadInput) => Promise<AiRead | null>;

class FakeModel implements ReceiptAiModel {
  readonly calls: AiReadInput[] = [];
  answers: Partial<Record<AiTier, Answer>> = {};
  describe(tier: AiTier) {
    const model = tier === 'primary' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5';
    return { model, readerVersion: aiReaderVersion(model) };
  }
  async read(input: AiReadInput): Promise<AiRead | null> {
    this.calls.push(input);
    const answer = this.answers[input.tier];
    return answer ? answer(input) : null;
  }
  async pickCategory() {
    return null;
  }
  tiers() {
    return this.calls.map((c) => c.tier);
  }
}

const answer = (tier: AiTier, fields: Omit<ReceiptSuggestion, 'readerVersion'>): Answer => async () => ({ suggestion: { readerVersion: aiReaderVersion(tier === 'primary' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5'), ...fields } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function harness(options: { receiptAi?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-12-01T09:00:00Z') };
  const ocr = new FakeOcr();
  const model = new FakeModel();
  const dispatcher = new InlineDispatcher();
  const lines: string[] = [];
  const reports: unknown[] = [];
  const events: ReceiptAiReadEvent[] = [];
  const reporter: ErrorReporter = {
    enabled: true,
    captureException: (err, tags) => void reports.push({ err: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : err, tags }),
    captureMessage: (level, message, tags) => void reports.push({ level, message, tags }),
    flush: async () => true,
  };
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) }),
    reporter,
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN['x-admin-token'],
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    receiptReading: { ocr, dispatcher },
    receiptReadVerifier: googleOidcVerifier({ audience: AUDIENCE, allowedEmails: [READ_SA], client: fakeGoogle }),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: false, trustedProxyHops: 1 },
    receiptAi: options.receiptAi ?? true,
    receiptAiModel: model,
    receiptAiEvents: { receiptAiRead: (event) => void events.push(event) },
  });
  return { app, store, storage, clock, ocr, model, dispatcher, lines, reports, events };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
const FILE = { filename: 'receipt.jpg', mimeType: 'image/jpeg', sizeBytes: 2048 };

/** A person on Solo (or `tier`), signed in, opted in to AI reading unless told not to, and their personal profile. */
async function setup(options: { receiptAi?: boolean; tier?: 'SOLO' | null; optIn?: boolean; daysLater?: number } = {}) {
  const h = harness(options);
  const email = `ai${++seq}@studio.example`;
  const created = await provisionUser(h.app, { email, displayName: 'Nour Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const userId = created.user.id as string;
  if (options.tier !== null) expect((await h.app.request('/admin/v1/billing/grants', json({ userId, tier: options.tier ?? 'SOLO', reason: 'MUT-1009 test' }, ADMIN))).status).toBe(201);
  // Past a new account's trial, when asked (Starter).
  if (options.daysLater) h.clock.now = new Date(h.clock.now.getTime() + options.daysLater * 24 * 60 * 60 * 1000);
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const [membership] = await h.store.memberships.listByUser(userId);
  const orgId = membership!.organizationId;
  const session = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  const as = { ...session, 'x-mutaba3a-profile': orgId };
  if (options.optIn !== false && options.receiptAi !== false) await h.store.users.setReceiptAi(userId, { version: RECEIPT_AI_CONSENT_VERSION }, h.clock.now, []);
  return { h, orgId, userId, as, session };
}

async function upload(h: Harness, as: Record<string, string>, suggested?: ReceiptSuggestion): Promise<Loose> {
  const started = await read(await h.app.request('/v1/receipts/uploads', json({ ...FILE, ...(suggested ? { suggested } : {}) }, { ...as, ...idem() })));
  h.storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
  const done = await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as });
  expect(done.status).toBe(200);
  return read(done);
}

const stored = async (h: Harness, orgId: string, id: string) => (await h.store.expenseReceipts.getById(orgId, id))!;
const wire = async (h: Harness, as: Record<string, string>, id: string): Promise<Loose> => read(await h.app.request(`/v1/receipts/${id}`, { headers: as }));
const job = (h: Harness, body?: unknown) => h.app.request(JOB_PATH, body === undefined ? { method: 'POST', headers: asQueue } : json(body, asQueue));
async function until(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setImmediate(r));
  expect(check()).toBe(true);
}

/** OCR read the total, confidently, and nothing else. */
const TOTAL_ONLY: ReceiptSuggestion = { readerVersion: 'phone-1', totalMinor: f('4200', 0.95), currency: f('ILS') };

describe('MUT-1009 the AI fills what OCR left empty', () => {
  it('opted in on Solo: date and vendor filled from the AI, the read pending until then, one AI read counted', async () => {
    const { h, orgId, as, session } = await setup();
    const food = await h.store.expenseCategories.create(orgId, { name: 'Food', color: null }, h.clock.now);
    const archived = await h.store.expenseCategories.create(orgId, { name: 'Old', color: null }, h.clock.now);
    await h.store.expenseCategories.update(orgId, archived.id, archived.version, { archived: true }, h.clock.now);
    const gate = deferred<void>();
    h.model.answers.primary = async (input) => (await gate.promise, answer('primary', { date: ai(input.receivedOn), vendorName: ai('Cafe Yafa') })(input));
    const done = await upload(h, as, TOTAL_ONLY);
    await until(() => h.model.calls.length === 1);
    // The OCR read is DONE, but the AI phase is still reading: clients keep polling.
    expect(await stored(h, orgId, done.id)).toMatchObject({ readStatus: 'DONE', aiReadStatus: 'PENDING' });
    expect((await wire(h, as, done.id)).reading).toBe('pending');
    gate.resolve();
    await h.dispatcher.idle();

    const after = await stored(h, orgId, done.id);
    expect(after).toMatchObject({ aiReadStatus: 'DONE', aiReadAttempts: 1, aiReadLeaseUntil: null, aiReadFailReason: null });
    expect(after.aiRecheck ?? null).toBeNull();
    expect(after.suggested).toEqual({ readerVersion: 'ai-haiku55-1', totalMinor: f('4200', 0.95), currency: f('ILS'), date: ai('2026-12-01'), vendorName: ai('Cafe Yafa') });
    const body = await wire(h, as, done.id);
    expect(body.reading).toBe('done');
    expect(body.suggested.vendorName.source).toBe('ai');
    // The image came from the OCR service (no image decoding in the API); the model saw it and the profile's categories.
    expect(h.ocr.calls).toEqual([{ aiImage: undefined }, { aiImage: 'only' }]);
    expect(h.model.calls[0]!.content).toEqual({ kind: 'image', image: { mime: 'image/jpeg', base64: 'AAAA' } });
    // The profile's live categories go to the model for MUT-1010; an archived one does not.
    expect(h.model.calls[0]!.categories).toContainEqual({ id: food.id, name: 'Food' });
    expect(h.model.calls[0]!.categories.map((c) => c.id)).not.toContain(archived.id);
    expect(h.model.tiers()).toEqual(['primary']);
    expect((await read(await h.app.request('/v1/me', { headers: session }))).receiptAi.cap.used).toBe(1);
    expect(h.events).toEqual([{ outcome: 'done', reason: null, model: 'claude-haiku-5-5', filled_count: 2, recheck: null }]);
  });

  it('Sonnet only for a field Haiku left empty, and only that field', async () => {
    const { h, orgId, as } = await setup();
    h.model.answers.primary = answer('primary', { date: ai('2026-11-30') });
    h.model.answers.escalation = answer('escalation', { date: ai('2026-11-29'), vendorName: ai('Cafe Yafa') });
    const done = await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(h.model.tiers()).toEqual(['primary', 'escalation']);
    expect((await stored(h, orgId, done.id)).suggested).toMatchObject({ readerVersion: 'ai-sonnet55-1', date: ai('2026-11-30'), vendorName: ai('Cafe Yafa') });
    expect(h.events[0]).toMatchObject({ outcome: 'done', model: 'claude-sonnet-5-5', filled_count: 2 });
  });

  it('no Sonnet when Haiku filled every fill field', async () => {
    const { h, as } = await setup();
    h.model.answers.primary = answer('primary', { date: ai('2026-11-30'), vendorName: ai('Cafe Yafa') });
    await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(h.model.tiers()).toEqual(['primary']);
  });

  it('a complete read with a confident total never reaches the AI', async () => {
    const { h, orgId, as } = await setup();
    const done = await upload(h, as, { ...TOTAL_ONLY, date: f('2026-11-30'), vendorName: f('Cafe') });
    await h.dispatcher.idle();
    expect(h.model.calls).toEqual([]);
    expect((await stored(h, orgId, done.id)).aiReadStatus ?? 'NONE').toBe('NONE');
  });
});

describe('MUT-1009 nothing is sent without the gate', () => {
  it('not opted in: no AI read is asked for, nothing sent', async () => {
    const { h, orgId, as } = await setup({ optIn: false });
    const done = await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(h.model.calls).toEqual([]);
    expect(h.ocr.calls).toEqual([{ aiImage: undefined }]);
    expect((await stored(h, orgId, done.id)).aiReadStatus ?? 'NONE').toBe('NONE');
  });

  it('opted in on Starter (no paid plan): nothing sent', async () => {
    const { h, orgId, as } = await setup({ tier: null, daysLater: 40 });
    const done = await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(h.model.calls).toEqual([]);
    expect((await stored(h, orgId, done.id)).aiReadStatus ?? 'NONE').toBe('NONE');
  });

  it('RECEIPT_AI off on this server: nothing sent', async () => {
    const { h, as } = await setup({ receiptAi: false });
    await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(h.model.calls).toEqual([]);
  });

  it('at the cap when the OCR read ends: not asked for; the receipt is marked skipped for the limit (MUT-1647 R1)', async () => {
    const { h, orgId, as } = await setup();
    const organization = (await h.store.organizations.getById(orgId))!;
    for (let i = 0; i < 100; i += 1) expect(await meterAiRead(h.store, { organization, receiptId: `other-${i}`, detail: 'FILL' }, h.clock.now)).toBe('counted');
    const done = await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(h.model.calls).toEqual([]);
    expect(await stored(h, orgId, done.id)).toMatchObject({ aiReadStatus: 'SKIPPED', aiReadFailReason: 'cap' });
    expect((await wire(h, as, done.id)).aiSkipped).toBe('limit');
  });

  it('MUT-1647 R2/R3: with room left, or for a person who never opted in, aiSkipped is null', async () => {
    const { h, orgId, as } = await setup();
    h.model.answers.primary = async (input) => answer('primary', { date: ai(input.receivedOn), vendorName: ai('Cafe Yafa') })(input);
    const done = await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(await stored(h, orgId, done.id)).toMatchObject({ aiReadStatus: 'DONE' });
    expect((await wire(h, as, done.id)).aiSkipped).toBeNull();
    const off = await setup({ optIn: false });
    const unasked = await upload(off.h, off.as, TOTAL_ONLY);
    await off.h.dispatcher.idle();
    expect((await wire(off.h, off.as, unasked.id)).aiSkipped).toBeNull();
  });

  it('the cap reached between the ask and the read: SKIPPED `cap`, nothing sent', async () => {
    const { h, orgId, userId } = await setup();
    const id = await waiting(h, orgId, userId);
    const organization = (await h.store.organizations.getById(orgId))!;
    for (let i = 0; i < 100; i += 1) await meterAiRead(h.store, { organization, receiptId: `other-${i}`, detail: 'FILL' }, h.clock.now);
    expect(await read(await job(h, { receiptId: id, phase: 'ai' }))).toEqual({ status: 'skipped' });
    expect(await stored(h, orgId, id)).toMatchObject({ aiReadStatus: 'SKIPPED', aiReadFailReason: 'cap' });
    expect(h.model.calls).toEqual([]);
    expect(h.events).toEqual([{ outcome: 'skipped', reason: 'cap', model: null, filled_count: 0, recheck: null }]);
  });

  it('consent withdrawn before the read runs: SKIPPED `not_opted_in`, nothing sent', async () => {
    const { h, orgId, userId, session } = await setup();
    const id = await waiting(h, orgId, userId);
    expect((await h.app.request('/v1/me/receipt-ai', json({ on: false }, session, 'PUT'))).status).toBe(200);
    expect(await read(await job(h, { receiptId: id, phase: 'ai' }))).toEqual({ status: 'skipped' });
    expect(await stored(h, orgId, id)).toMatchObject({ aiReadStatus: 'SKIPPED', aiReadFailReason: 'not_opted_in' });
    expect(h.model.calls).toEqual([]);
    expect(h.ocr.calls).toEqual([]);
  });
});

/** A READY To-review receipt missing its vendor, asked for an AI read but not yet read. */
async function waiting(h: Harness, orgId: string, userId: string, suggested: ReceiptSuggestion = TOTAL_ONLY): Promise<string> {
  const created = await h.store.expenseReceipts.create({ organizationId: orgId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 3, receivedOn: '2026-12-01', suggested, uploadedByUserId: userId, requestId: null }, h.clock.now);
  await h.store.expenseReceipts.setKey(orgId, created.id, `org/${orgId}/expense-receipts/${created.id}`);
  h.storage.put(`org/${orgId}/expense-receipts/${created.id}`, { sizeBytes: 3, contentType: 'image/jpeg' }, new Uint8Array([1, 2, 3]));
  await h.store.expenseReceipts.complete(orgId, created.id, h.clock.now);
  expect(await h.store.expenseReceipts.markAiPending(created.id, h.clock.now)).not.toBeNull();
  return created.id;
}

describe('MUT-1009 the totals re-check', () => {
  const NET_TOTAL: ReceiptSuggestion = { readerVersion: 'server-ocr-rapid-tess-5', date: f('2026-11-30'), vendorName: f('Cafe Yafa'), totalMinor: f('15670', 0.7), currency: f('ILS', 0.8), vatRateBasisPoints: f(1800, 0.65) };

  it('the prod case: OCR picked "Net Total" at 0.7; the AI\'s larger grand total replaces the money group', async () => {
    const { h, orgId, as } = await setup();
    h.model.answers.primary = answer('primary', { totalMinor: ai('18490', 0.95), currency: ai('ILS'), vatMinor: ai('2820'), vatRateBasisPoints: ai(1800) });
    const done = await upload(h, as, NET_TOTAL);
    await h.dispatcher.idle();
    const after = await stored(h, orgId, done.id);
    expect(after.suggested).toEqual({ readerVersion: 'ai-haiku55-1', date: f('2026-11-30'), vendorName: f('Cafe Yafa'), totalMinor: ai('18490', 0.95), currency: ai('ILS'), vatMinor: ai('2820'), vatRateBasisPoints: ai(1800) });
    expect(after.aiRecheck).toEqual({ ocrTotalMinor: '15670', ocrConfidence: 0.7, aiTotalMinor: '18490', outcome: 'replaced' });
    expect(h.events[0]).toMatchObject({ outcome: 'done', recheck: 'replaced', filled_count: 4 });
    // Only a re-check, so no escalation: date, total and vendor were all there.
    expect(h.model.tiers()).toEqual(['primary']);
  });

  it('a phone read with every field and an unsure total (nothing for OCR to read) still goes to the AI for the re-check', async () => {
    const { h, orgId, as } = await setup();
    const full: ReceiptSuggestion = {
      ...NET_TOTAL,
      readerVersion: 'phone-1',
      vatMinor: f('2390'),
      registrationNo: f('520022732'),
      phone: f('03-1234567'),
      email: f('a@b.co'),
    };
    h.model.answers.primary = answer('primary', { totalMinor: ai('18490', 0.95), currency: ai('ILS') });
    const done = await upload(h, as, full);
    await h.dispatcher.idle();
    const after = await stored(h, orgId, done.id);
    expect(after.readStatus).toBe('SKIPPED');
    expect(after.aiRecheck?.outcome).toBe('replaced');
    expect(after.suggested?.totalMinor).toEqual(ai('18490', 0.95));
    expect(h.ocr.calls).toEqual([{ aiImage: 'only' }]);
  });

  it('an agreeing total keeps OCR\'s, with the higher confidence', async () => {
    const { h, orgId, as } = await setup();
    h.model.answers.primary = answer('primary', { totalMinor: ai('15670', 0.94), currency: ai('ILS') });
    const done = await upload(h, as, NET_TOTAL);
    await h.dispatcher.idle();
    const after = await stored(h, orgId, done.id);
    expect(after.suggested?.totalMinor).toEqual(f('15670', 0.94));
    expect(after.suggested?.readerVersion).toBe('server-ocr-rapid-tess-5');
    expect(after.aiRecheck?.outcome).toBe('agreed');
  });

  it('approved while the AI read: nothing changes after approval', async () => {
    const { h, orgId, as } = await setup();
    const gate = deferred<void>();
    h.model.answers.primary = async (input) => (await gate.promise, answer('primary', { totalMinor: ai('18490'), currency: ai('ILS') })(input));
    const done = await upload(h, as, NET_TOTAL);
    await until(() => h.model.calls.length === 1);
    const approve = await h.app.request(`/v1/receipts/${done.id}/approve`, json({ occurredOn: '2026-11-30', amount: '156.70', currency: 'ILS', vendor: 'Cafe Yafa' }, { ...as, ...idem() }));
    expect(approve.status).toBe(201);
    const before = await stored(h, orgId, done.id);
    gate.resolve();
    await h.dispatcher.idle();
    const after = await stored(h, orgId, done.id);
    expect(after.suggested).toEqual(before.suggested);
    expect(after.suggested?.totalMinor).toEqual(f('15670', 0.7));
    expect(after).toMatchObject({ aiReadStatus: 'SKIPPED', version: before.version });
    expect(after.aiRecheck ?? null).toBeNull();
  });

  it('a filed receipt\'s waiting AI read writes nothing', async () => {
    const { h, orgId, userId, as } = await setup();
    const id = await waiting(h, orgId, userId, NET_TOTAL);
    expect((await h.app.request(`/v1/receipts/${id}/approve`, json({ occurredOn: '2026-11-30', amount: '156.70', currency: 'ILS', vendor: 'Cafe Yafa' }, { ...as, ...idem() }))).status).toBe(201);
    h.model.answers.primary = answer('primary', { totalMinor: ai('18490'), currency: ai('ILS') });
    expect(await read(await job(h, { receiptId: id, phase: 'ai' }))).toEqual({ status: 'skipped' });
    expect((await stored(h, orgId, id)).suggested?.totalMinor).toEqual(f('15670', 0.7));
    expect(h.model.calls).toEqual([]);
  });
});

describe('MUT-1009 failures leave the OCR read standing', () => {
  it('a timeout is tried once more (by the sweep), then FAILED `timeout`; one AI read counted; reading `done`', async () => {
    const { h, orgId, as, session } = await setup();
    h.model.answers.primary = async () => {
      throw new AiReadError('timeout');
    };
    const done = await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(await stored(h, orgId, done.id)).toMatchObject({ aiReadStatus: 'PENDING', aiReadAttempts: 1, aiReadLeaseUntil: null });
    expect(await read(await job(h))).toMatchObject({ status: 'swept', enqueued: 1 });
    await h.dispatcher.idle();
    const after = await stored(h, orgId, done.id);
    expect(after).toMatchObject({ aiReadStatus: 'FAILED', aiReadAttempts: 2, aiReadFailReason: 'timeout', suggested: TOTAL_ONLY });
    expect((await wire(h, as, done.id)).reading).toBe('done');
    expect((await read(await h.app.request('/v1/me', { headers: session }))).receiptAi.cap.used).toBe(1);
    expect(h.events.map((e) => [e.outcome, e.reason])).toEqual([
      ['retry', 'timeout'],
      ['failed', 'timeout'],
    ]);
    // The sweep gives up on nothing more: the read ended.
    expect(await read(await job(h))).toMatchObject({ status: 'swept', enqueued: 0 });
  });

  it('a refusal from both models fails `model` at once; invalid tool output fails `invalid`', async () => {
    const { h, orgId, as } = await setup();
    const refused = await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(await stored(h, orgId, refused.id)).toMatchObject({ aiReadStatus: 'FAILED', aiReadFailReason: 'model', suggested: TOTAL_ONLY });
    expect(h.model.tiers()).toEqual(['primary', 'escalation']);

    h.model.answers.primary = async () => {
      throw new AiReadError('invalid');
    };
    const invalid = await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(await stored(h, orgId, invalid.id)).toMatchObject({ aiReadStatus: 'FAILED', aiReadAttempts: 1, aiReadFailReason: 'invalid' });
  });

  it('no receipt text reaches a log line, an error report or the event, even from a model error that quotes it', async () => {
    const { h, as } = await setup();
    h.model.answers.primary = answer('primary', { vendorName: ai(SECRET), date: ai('2026-11-30') });
    await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    h.model.answers.primary = async () => {
      throw new Error(`upstream said ${SECRET}`);
    };
    await upload(h, as, TOTAL_ONLY);
    await h.dispatcher.idle();
    expect(h.events).toHaveLength(2);
    expect(h.events[1]).toMatchObject({ outcome: 'failed', reason: 'model' });
    const everything = JSON.stringify([h.lines, h.reports, h.events]);
    expect(everything).not.toContain(SECRET);
    expect(h.lines.some((l) => l.includes('"phase":"ai"'))).toBe(true);
  });
});

describe('MUT-1009 the job\'s phase', () => {
  it('an unknown phase is 422; `ai` for a receipt with no AI read waiting is `none`', async () => {
    const { h, orgId, as } = await setup();
    const done = await upload(h, as, { ...TOTAL_ONLY, date: f('2026-11-30'), vendorName: f('Cafe') });
    await h.dispatcher.idle();
    expect((await job(h, { receiptId: done.id, phase: 'nope' })).status).toBe(422);
    expect(await read(await job(h, { receiptId: done.id, phase: 'ai' }))).toEqual({ status: 'none' });
    expect((await stored(h, orgId, done.id)).aiReadStatus ?? 'NONE').toBe('NONE');
  });

  it('a leftover AI task where the fallback is off answers `none`', async () => {
    const { h, orgId, userId } = await setup({ receiptAi: false });
    const id = await waiting(h, orgId, userId);
    expect(await read(await job(h, { receiptId: id, phase: 'ai' }))).toEqual({ status: 'none' });
  });
});

describe('MUT-1009 the opt-in\'s requester (MUT-1013 readFirst and backfill)', () => {
  it('turning AI reading on from the review offer reads that receipt, and the backfill the others still missing a field', async () => {
    const { h, orgId, userId, session } = await setup({ optIn: false });
    const make = async (suggested: ReceiptSuggestion) => {
      const created = await h.store.expenseReceipts.create({ organizationId: orgId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 3, receivedOn: '2026-12-01', suggested, uploadedByUserId: userId, requestId: null }, h.clock.now);
      await h.store.expenseReceipts.setKey(orgId, created.id, `org/${orgId}/expense-receipts/${created.id}`);
      h.storage.put(`org/${orgId}/expense-receipts/${created.id}`, { sizeBytes: 3, contentType: 'image/jpeg' }, new Uint8Array([1, 2, 3]));
      await h.store.expenseReceipts.complete(orgId, created.id, h.clock.now);
      return created.id;
    };
    const offered = await make(TOTAL_ONLY);
    const older = await make({ ...TOTAL_ONLY, totalMinor: undefined, currency: undefined, date: f('2026-11-30'), vendorName: f('Cafe') });
    h.model.answers.primary = answer('primary', { date: ai('2026-11-30'), vendorName: ai('Cafe Yafa'), totalMinor: ai('990'), currency: ai('ILS') });
    // MUT-1253: the AI reading agreement comes first.
    expect((await h.app.request('/v1/me/consents/receipt_ai', json({ version: 2, choice: 'yes', source: 'prompt', surface: 'portal' }, session, 'PUT'))).status).toBe(200);
    const res = await h.app.request('/v1/me/receipt-ai', json({ on: true, readFirst: offered }, session, 'PUT'));
    expect(res.status).toBe(200);
    await h.dispatcher.idle();
    expect((await stored(h, orgId, offered)).suggested).toMatchObject({ vendorName: ai('Cafe Yafa'), date: ai('2026-11-30') });
    expect((await stored(h, orgId, older)).suggested).toMatchObject({ totalMinor: ai('990'), vendorName: f('Cafe') });
    expect(h.model.calls).toHaveLength(2);
  });
});
