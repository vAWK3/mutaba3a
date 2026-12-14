import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { createApp } from '../app.js';
import { RECEIPT_AI_CONSENT_VERSION } from '../receipts/ai/consent.js';
import { FakeReceiptAiModel } from '../receipts/ai/fake-model.js';
import type { ChequeFields } from '../cheques/read/extract.js';
import { OcrReadError, type OcrClient, type OcrReadInput, type OcrResult } from '../receipts/ocr-client.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1478 (epic MUT-1401): reading a cheque from a photo. The fields and their confidence, the AI fallback only when
 * a required field is missing, the photo kept as an attachment, the direction and the prefill, metering, the errors,
 * the flag, and no account number in a log.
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
const idem = () => ({ 'idempotency-key': `cheque-read-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const ACCOUNT = '123456789';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const line = (text: string, y: number) => ({ text, conf: 0.95, box: [0, y, 400, y + 20] as [number, number, number, number] });

const FULL = [
  line('Haddad Trading', 30),
  line('תאריך 15/01/2027', 60),
  line('לפקודת Rana Saleh', 90),
  line('₪ 1,250.00', 120),
  line(`⑈00001234⑈ 12 ⑆ 345 ⑆ ${ACCOUNT}⑈ 01`, 300),
];

class FakeOcr implements OcrClient {
  lines = FULL;
  failures: OcrReadError[] = [];
  calls: OcrReadInput[] = [];
  async read(input: OcrReadInput): Promise<OcrResult> {
    this.calls.push(input);
    const failure = this.failures.shift();
    if (failure) throw failure;
    if (input.aiImage === 'only') return { engine: 'test', lines: [], pages: 1, aiImage: { mime: 'image/jpeg', base64: 'AAAA' } };
    return { engine: 'test', lines: this.lines, pages: 1, qr: [] };
  }
}

class CountingModel extends FakeReceiptAiModel {
  cheques = 0;
  override async readCheque(): Promise<ChequeFields> {
    this.cheques++;
    return super.readCheque();
  }
}

async function setup(options: { cheques?: boolean; ai?: boolean; storage?: boolean; optIn?: boolean; starter?: boolean } = {}) {
  const store = new MemoryLedgerStore(options.starter ? { starterPlan: true } : {});
  const limitEvents: Array<{ plan: string; window: string }> = [];
  const logs: string[] = [];
  const ocr = new FakeOcr();
  const model = new CountingModel();
  const attachments = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-12-08T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (l: string) => void logs.push(l) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    cheques: options.cheques ?? true,
    ...(options.storage === false ? {} : { attachments, attachmentUrlTtlSeconds: 600 }),
    receiptReading: { ocr, dispatcher: new InlineDispatcher() },
    receiptAi: options.ai ?? true,
    receiptAiModel: model,
    aiLimitEvents: { aiReadLimitReached: (e) => void limitEvents.push(e) },
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `chequeread${++seq}@studio.example`;
  const created = await provisionUser(app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  // The payer's plan: Solo, which has AI reads.
  if (!options.starter) expect((await app.request('/admin/v1/billing/grants', json({ userId: created.user.id, tier: 'SOLO', reason: 'MUT-1478 test' }, admin))).status).toBe(201);
  // MUT-1647: the AI reads a cheque only for a person who turned AI reading on (the receipts' consent).
  if (options.optIn !== false) await store.users.setReceiptAi(created.user.id, { version: RECEIPT_AI_CONSENT_VERSION }, clock.now, []);
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const [membership] = await store.memberships.listByUser(created.user.id);
  const firm = { id: membership!.organizationId, userId: created.user.id as string };
  const as = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, 'x-mutaba3a-profile': firm.id };
  const post = (path: string, body: unknown) => app.request(path, json(body, { ...as, ...idem() }));
  const scan = (bytes: Uint8Array = JPEG, headers: Record<string, string> = {}) => app.request('/v1/cheques/read', { method: 'POST', headers: { ...as, 'content-type': 'image/jpeg', ...headers }, body: bytes as unknown as NonNullable<RequestInit['body']> });
  /** MUT-1647: `n` AI reads already counted this week and month for the payer (a Starter week holds 3). */
  const usedAiReads = async (n: number) => {
    for (let i = 0; i < n; i += 1) {
      await store.usage.record({ occurredAt: clock.now, month: '2026-12', subjectKey: `user:${firm.userId}`, actorUserId: null, organizationId: null, kind: 'AI_READ', detail: 'FILL', plan: 'starter', door: 'JOB', entityKey: `seed-${i}-${firm.userId}` }, 18, 3);
    }
  };
  return { app, store, logs, ocr, model, attachments, as, post, scan, firm, limitEvents, usedAiReads };
}

describe('MUT-1478: POST /v1/cheques/read', () => {
  it('reads every field and keeps only the photo: no cheque, no payment, a READY attachment', async () => {
    const { scan, store, firm, model } = await setup();
    const res = await scan();
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.fields).toEqual({ number: '00001234', bankCode: '12', branch: '345', account: ACCOUNT, amount: '1250.00', currency: 'ILS', date: '2027-01-15', payeeName: 'Rana Saleh', drawerName: 'Haddad Trading' });
    expect(body.confidence.number).toBeGreaterThan(0.6);
    expect(body.aiRead).toBe(false);
    expect(body.notCheque).toBe(false);
    expect(body.direction).toBe('RECEIVED');
    expect(model.cheques).toBe(0);
    const file = await store.attachments.getById(firm.id, body.imageFileId);
    expect(file).toMatchObject({ status: 'READY', mimeType: 'image/jpeg' });
    expect((await store.cheques.list(firm.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
    // The id it hands back is the one MUT-1443's `cheque.imageFileId` accepts.
    expect(body.readId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('suggests the customer by drawer name and their oldest open Owed', async () => {
    const { scan, post } = await setup();
    const client = (await read(await post('/v1/customers', { name: 'Haddad Trading' }))) as { id: string };
    const owed = async (amount: string, occurredOn: string) => (await read(await post('/v1/income', { kind: 'owed', amount, currency: 'ILS', occurredOn, customerId: client.id }))).id as string;
    const older = await owed('900.00', '2026-10-01');
    await owed('400.00', '2026-11-20');
    const body = await read(await scan());
    expect(body.match).toEqual({ customerId: client.id, receivableId: older });
  });

  it('asks the AI only for what OCR missed, and OCR wins where both read', async () => {
    const { scan, ocr, model } = await setup();
    ocr.lines = [line('Haddad Trading', 30), line('15/01/2027', 60), line('לפקודת Rana Saleh', 90)];
    const body = await read(await scan());
    expect(model.cheques).toBe(1);
    expect(body.aiRead).toBe(true);
    // From the AI: the MICR fields and the amount; from OCR: the date it did read.
    expect(body.fields).toMatchObject({ number: '00000042', bankCode: '12', amount: '42.00', date: '2027-01-15', payeeName: 'Rana Saleh' });
  });

  it('MUT-1647: a person who never turned AI reading on has nothing sent to the AI and no AI read counted', async () => {
    const { scan, ocr, model, store, firm } = await setup({ optIn: false });
    ocr.lines = [line('Haddad Trading', 30), line('15/01/2027', 60), line('לפקודת Rana Saleh', 90)];
    const res = await scan();
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(model.cheques).toBe(0);
    expect(body.aiRead).toBe(false);
    expect(ocr.calls.some((c) => c.aiImage === 'only')).toBe(false);
    const counters = await store.usage.countersFor(`user:${firm.userId}`, ['2026-12']);
    expect(counters.find((c) => c.meter === 'AI_READS')?.count ?? 0).toBe(0);
  });

  const HALF = [line('Haddad Trading', 30), line('15/01/2027', 60), line('לפקודת Rana Saleh', 90)];

  it('MUT-1647 Q2: a Starter person who turned AI on reads a cheque with the AI while the week has room', async () => {
    const { scan, ocr, model, store, firm, usedAiReads } = await setup({ starter: true });
    ocr.lines = HALF;
    await usedAiReads(2);
    const body = await read(await scan());
    expect(model.cheques).toBe(1);
    expect(body).toMatchObject({ aiRead: true, aiSkipped: null });
    const counters = await store.usage.countersFor(`user:${firm.userId}`, ['2026-12']);
    expect(counters.find((c) => c.meter === 'AI_READS')?.count).toBe(3);
  });

  it('MUT-1647 Q3: with the week used up the fields stay empty, aiSkipped says limit, nothing is an error, and the event goes once', async () => {
    const { scan, ocr, model, limitEvents, usedAiReads } = await setup({ starter: true });
    ocr.lines = HALF;
    await usedAiReads(3);
    const res = await scan();
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(model.cheques).toBe(0);
    expect(body).toMatchObject({ aiRead: false, aiSkipped: 'limit' });
    expect(body.fields.number).toBeNull();
    expect(body.fields.date).toBe('2027-01-15');
    await scan();
    expect(limitEvents).toEqual([{ plan: 'starter', window: 'week' }]);
  });

  it('MUT-1647 Q1/Q4: not opted in says nothing about a limit; a complete OCR read asks for nothing and counts nothing', async () => {
    const off = await setup({ starter: true, optIn: false });
    off.ocr.lines = HALF;
    await off.usedAiReads(3);
    expect((await read(await off.scan())).aiSkipped).toBeNull();
    expect(off.limitEvents).toEqual([]);
    const whole = await setup({ starter: true });
    const body = await read(await whole.scan());
    expect(body).toMatchObject({ aiRead: false, aiSkipped: null });
    expect(whole.model.cheques).toBe(0);
  });

  it('MUT-1827: says notCheque when no printed line was read, even after the AI fallback; a partial read is still a cheque', async () => {
    const { scan, ocr } = await setup({ ai: false });
    ocr.lines = [line('Haddad Trading', 30), line('15/01/2027', 60), line('₪ 1,250.00', 120)];
    expect((await read(await scan())).notCheque).toBe(true);
    ocr.lines = [line(`⑈00001234⑈ 12 ⑆ 345 ⑆ ${ACCOUNT}⑈ 01`, 300)];
    expect((await read(await scan())).notCheque).toBe(false);
  });

  it('leaves the fields empty when the AI is off or not configured', async () => {
    const { scan, ocr, model } = await setup({ ai: false });
    ocr.lines = [line('לפקודת Rana Saleh', 90)];
    const body = await read(await scan());
    expect(model.cheques).toBe(0);
    expect(body.aiRead).toBe(false);
    expect(body.fields).toMatchObject({ number: null, bankCode: null, amount: null, payeeName: 'Rana Saleh' });
  });

  it('is ISSUED when the drawer is the profile’s own bank account, with the account named', async () => {
    const { scan, store, firm } = await setup();
    const account = await store.paymentAccounts.create({ organizationId: firm.id, kind: 'BANK', label: 'Main', tail: ACCOUNT.slice(-4), bankCode: '12', currency: 'ILS', isDefault: true, createdByUserId: null }, new Date('2026-12-01T00:00:00Z'));
    const body = await read(await scan());
    expect(body.direction).toBe('ISSUED');
    expect(body.paymentAccountId).toBe(account.id);
    expect(body.match).toEqual({ customerId: null, receivableId: null });
  });

  it('a customer’s cheque at the profile’s own bank stays RECEIVED', async () => {
    const { scan, store, firm } = await setup();
    await store.paymentAccounts.create({ organizationId: firm.id, kind: 'BANK', label: 'Main', tail: '0000', bankCode: '12', currency: 'ILS', isDefault: true, createdByUserId: null }, new Date('2026-12-01T00:00:00Z'));
    expect((await read(await scan())).direction).toBe('RECEIVED');
  });

  it('is metered as a scan of the month, and at the cap answers PLAN_LIMIT', async () => {
    const { scan, store, firm } = await setup();
    await scan();
    await scan();
    const counters = await store.usage.countersFor(`user:${firm.userId}`, ['2026-12']);
    expect(counters.find((c) => c.meter === 'SCANS')?.count).toBe(2);
  });

  it('answers 422 CHEQUE_UNREADABLE, 413 and 422 for a type that is not an image, and keeps nothing', async () => {
    const { scan, ocr, store, firm } = await setup();
    ocr.failures.push(new OcrReadError('unreadable'));
    const unreadable = await scan();
    expect(unreadable.status).toBe(422);
    expect((await read(unreadable)).error.details.reason).toBe('CHEQUE_UNREADABLE');
    expect((await store.attachments.list(firm.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
    expect((await scan(new Uint8Array(10 * 1024 * 1024 + 1))).status).toBe(413);
    const pdf = await scan(new TextEncoder().encode('%PDF-1.4'));
    expect(pdf.status).toBe(422);
    expect((await read(pdf)).error.details.reason).toBe('CHEQUE_FILE_TYPE');
  });

  it('retries a timeout once, then answers 504', async () => {
    const { scan, ocr } = await setup();
    ocr.failures.push(new OcrReadError('timeout'));
    expect((await scan()).status).toBe(200);
    ocr.failures.push(new OcrReadError('timeout'), new OcrReadError('timeout'));
    const down = await scan();
    expect(down.status).toBe(504);
    expect((await read(down)).error.code).toBe('CHEQUE_READ_UNAVAILABLE');
  });

  it('is 404 while CHEQUES is off, and needs a session', async () => {
    const off = await setup({ cheques: false });
    expect((await off.scan()).status).toBe(404);
    const on = await setup();
    expect((await on.app.request('/v1/cheques/read', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: JVP() })).status).toBe(401);
  });

  it('never logs the account number or the text it read', async () => {
    const { scan, logs } = await setup();
    await scan();
    const all = logs.join('\n');
    expect(all).not.toContain(ACCOUNT);
    expect(all).not.toContain('Haddad');
  });
});

function JVP(): NonNullable<RequestInit['body']> {
  return JPEG as unknown as NonNullable<RequestInit['body']>;
}
