import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { RECEIPT_AI_CONSENT_VERSION } from '../receipts/ai/consent.js';
import { meterAiRead } from '../receipts/ai/meter.js';
import { AiReadError, aiReaderVersion, type AiCategoryInput, type AiReadInput, type AiTier, type ReceiptAiModel } from '../receipts/ai/model.js';
import type { AiRead } from '../receipts/ai/schema.js';
import type { OcrClient, OcrReadInput, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { googleOidcVerifier } from '../receipts/reading/oidc.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { ReceiptSuggestion, SuggestedField, SuggestionSource } from '../repositories/ports.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1010 (epic MUT-1006): the AI's suggested category, end to end on the memory store with a fake model (no network).
 * A saved vendor's category (MUT-775, by registration no.) comes first; otherwise the AI picks one of the profile's
 * live categories, from the same call as a fill read, or text only from OCR's text when OCR read the receipt completely.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const COOKIE = 'mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const AUDIENCE = 'https://api.example.test';
const READ_SA = 'receipt-reads@proj.iam.gserviceaccount.com';
const fakeGoogle = {
  verifyIdToken: async ({ idToken, audience }: { idToken: string; audience: string }) => {
    const [aud, email, verified] = idToken.split('|');
    if (aud !== audience) throw new Error('Wrong recipient');
    return { getPayload: () => ({ aud, email, email_verified: verified === 'yes' }) };
  },
};

/** What a receipt says; none of it may reach a log line. */
const SECRET = 'ZZCATEGORYSECRETTEXT';

const f = <T>(value: T, confidence = 0.9, source: SuggestionSource = 'ocr') => ({ value, source, confidence });
const ai = <T>(value: T, confidence = 0.92) => f(value, confidence, 'ai');

class FakeOcr implements OcrClient {
  /** What the OCR read finds on the page; none where a test needs OCR to leave the vendor empty. */
  lines = [{ text: `${SECRET} CAFE YAFA`, conf: 0.9, box: [0, 0, 100, 10] as [number, number, number, number] }];
  readonly calls: Array<{ aiImage: string | undefined }> = [];
  async read(input: OcrReadInput): Promise<OcrResult> {
    this.calls.push({ aiImage: input.aiImage });
    if (input.aiImage === 'only') return { engine: 'ai-image', lines: [], pages: 1, aiImage: { mime: 'image/jpeg', base64: 'AAAA' } };
    return { engine: 'test', lines: this.lines, pages: 1 };
  }
}

class FakeModel implements ReceiptAiModel {
  readonly calls: AiReadInput[] = [];
  readonly picks: AiCategoryInput[] = [];
  /** The phase-2 read's answer; the pick's answer. */
  readAnswer: ((input: AiReadInput) => AiRead | null) | null = null;
  pickAnswer: ((input: AiCategoryInput) => SuggestedField<string> | null | Error) | null = null;
  describe(tier: AiTier) {
    const model = tier === 'primary' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5';
    return { model, readerVersion: aiReaderVersion(model) };
  }
  async read(input: AiReadInput): Promise<AiRead | null> {
    this.calls.push(input);
    return this.readAnswer ? this.readAnswer(input) : null;
  }
  async pickCategory(input: AiCategoryInput): Promise<SuggestedField<string> | null> {
    this.picks.push(input);
    const answer = this.pickAnswer ? this.pickAnswer(input) : null;
    if (answer instanceof Error) throw answer;
    return answer;
  }
}

function harness() {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-12-01T09:00:00Z') };
  const ocr = new FakeOcr();
  const model = new FakeModel();
  const dispatcher = new InlineDispatcher();
  const lines: string[] = [];
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) }),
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
    receiptAi: true,
    receiptAiModel: model,
    receiptAiEvents: { receiptAiRead: () => undefined },
  });
  return { app, store, storage, clock, ocr, model, dispatcher, lines };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
const FILE = { filename: 'receipt.jpg', mimeType: 'image/jpeg', sizeBytes: 2048 };

async function setup(options: { optIn?: boolean } = {}) {
  const h = harness();
  const email = `cat${++seq}@studio.example`;
  const created = await provisionUser(h.app, { email, displayName: 'Nour Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const userId = created.user.id as string;
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId, tier: 'SOLO', reason: 'MUT-1010 test' }, ADMIN))).status).toBe(201);
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const [membership] = await h.store.memberships.listByUser(userId);
  const orgId = membership!.organizationId;
  const session = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  const as = { ...session, 'x-mutaba3a-profile': orgId };
  if (options.optIn !== false) await h.store.users.setReceiptAi(userId, { version: RECEIPT_AI_CONSENT_VERSION }, h.clock.now, []);
  const category = async (name: string) => (await h.store.expenseCategories.create(orgId, { name, color: null }, h.clock.now)).id;
  return { h, orgId, userId, as, session, category };
}

async function upload(h: Harness, as: Record<string, string>, suggested: ReceiptSuggestion): Promise<Loose> {
  const started = await read(await h.app.request('/v1/receipts/uploads', json({ ...FILE, suggested }, { ...as, ...idem() })));
  h.storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
  const done = await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as });
  expect(done.status).toBe(200);
  return read(done);
}

const stored = async (h: Harness, orgId: string, id: string) => (await h.store.expenseReceipts.getById(orgId, id))!;
const wire = async (h: Harness, as: Record<string, string>, id: string): Promise<Loose> => read(await h.app.request(`/v1/receipts/${id}`, { headers: as }));

/** OCR read date, vendor and a confident total: nothing for the AI to fill, so only the category is left to pick. */
const COMPLETE_ENOUGH: ReceiptSuggestion = { readerVersion: 'phone-1', date: f('2026-11-30'), vendorName: f('Cafe Yafa'), totalMinor: f('4200', 0.95), currency: f('ILS') };
/** Date and total only: the AI fills the vendor. */
const NO_VENDOR: ReceiptSuggestion = { readerVersion: 'phone-1', date: f('2026-11-30'), totalMinor: f('4200', 0.95), currency: f('ILS') };

const fill = (fields: Omit<ReceiptSuggestion, 'readerVersion'>, categoryId?: SuggestedField<string>) => (): AiRead => ({ suggestion: { readerVersion: 'ai-haiku55-1', ...fields }, ...(categoryId ? { categoryId } : {}) });

describe('MUT-1010 text-only pick for a receipt OCR read completely', () => {
  it('opted in on Solo: one category picked from OCR text alone (no image), stored as source ai, counted as no AI read', async () => {
    const { h, orgId, as, session, category } = await setup();
    const food = await category('Food');
    await category('Fuel');
    h.model.pickAnswer = () => ai(food, 0.9);
    const done = await upload(h, as, COMPLETE_ENOUGH);
    await h.dispatcher.idle();

    expect(h.model.calls).toEqual([]);
    expect(h.model.picks).toHaveLength(1);
    expect(h.model.picks[0]!.text).toContain('CAFE YAFA');
    expect(h.model.picks[0]!.categories.map((c) => c.name).sort()).toEqual(['Food', 'Fuel']);
    // OCR read once; no image was fetched for the model.
    expect(h.ocr.calls).toEqual([{ aiImage: undefined }]);
    const after = await stored(h, orgId, done.id);
    expect(after.suggested?.categoryId).toEqual(ai(food, 0.9));
    expect(after.suggested).toMatchObject({ date: f('2026-11-30'), vendorName: f('Cafe Yafa'), totalMinor: f('4200', 0.95) });
    expect(after.aiReadStatus ?? 'NONE').toBe('NONE');
    expect((await wire(h, as, done.id)).suggested.categoryId).toEqual(ai(food, 0.9));
    // Not an AI read: the cap's count stays where it was.
    expect((await read(await h.app.request('/v1/me', { headers: session }))).receiptAi.cap.used).toBe(0);
  });

  it('not opted in: nothing is sent', async () => {
    const { h, orgId, as, category } = await setup({ optIn: false });
    await category('Food');
    const done = await upload(h, as, COMPLETE_ENOUGH);
    await h.dispatcher.idle();
    expect(h.model.picks).toEqual([]);
    expect((await stored(h, orgId, done.id)).suggested?.categoryId).toBeUndefined();
  });

  it('no categories on the profile: nothing to pick from, nothing sent', async () => {
    const { h, as } = await setup();
    await upload(h, as, COMPLETE_ENOUGH);
    await h.dispatcher.idle();
    expect(h.model.picks).toEqual([]);
  });

  it('a saved vendor already gives the receipt a category (by registration no.): the AI is not asked', async () => {
    const { h, orgId, as, category } = await setup();
    const food = await category('Food');
    await category('Fuel');
    const expense = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-20', amount: '12.00', currency: 'ILS', vendor: 'Cafe Yafa', vendorDetails: { registrationNo: '516667276' }, categoryId: food }, { ...as, ...idem() }));
    expect(expense.status).toBe(201);
    h.model.pickAnswer = () => ai(food);
    const done = await upload(h, as, { ...COMPLETE_ENOUGH, registrationNo: f('516667276') });
    await h.dispatcher.idle();
    expect(h.model.picks).toEqual([]);
    expect((await stored(h, orgId, done.id)).suggested?.categoryId).toBeUndefined();
    // The vendor's category is what the review shows (MUT-775), live.
    expect((await wire(h, as, done.id)).vendorDefaults.categoryId).toBe(food);
  });

  it('a vendor matched by name only gives no category (MUT-775 D2): the AI picks', async () => {
    const { h, orgId, as, category } = await setup();
    const food = await category('Food');
    expect((await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-20', amount: '12.00', currency: 'ILS', vendor: 'Cafe Yafa', categoryId: food }, { ...as, ...idem() }))).status).toBe(201);
    h.model.pickAnswer = () => ai(food);
    const done = await upload(h, as, COMPLETE_ENOUGH);
    await h.dispatcher.idle();
    expect(h.model.picks).toHaveLength(1);
    expect((await stored(h, orgId, done.id)).suggested?.categoryId?.value).toBe(food);
  });

  it('an id that is not a live category of the profile is dropped: invented, archived, another profile\'s', async () => {
    const { h, orgId, as, category } = await setup();
    const archived = await category('Old');
    await category('Food');
    const entry = (await h.store.expenseCategories.getById(orgId, archived))!;
    await h.store.expenseCategories.update(orgId, archived, entry.version, { archived: true }, h.clock.now);
    for (const id of ['00000000-0000-4000-8000-000000000000', archived]) {
      h.model.pickAnswer = () => ai(id);
      const done = await upload(h, as, COMPLETE_ENOUGH);
      await h.dispatcher.idle();
      expect((await stored(h, orgId, done.id)).suggested?.categoryId).toBeUndefined();
    }
  });

  it('the model failing leaves the OCR read as it is, with no word of the receipt in a log line', async () => {
    const { h, orgId, as, category } = await setup();
    await category('Food');
    h.model.pickAnswer = () => new AiReadError('timeout');
    const done = await upload(h, as, COMPLETE_ENOUGH);
    await h.dispatcher.idle();
    const after = await stored(h, orgId, done.id);
    expect(after.readStatus).toBe('DONE');
    expect(after.suggested?.categoryId).toBeUndefined();
    expect(h.lines.join('\n')).not.toContain(SECRET);
    expect(h.lines.join('\n')).toContain('receipt category pick failed');
  });

  it('at the AI-read cap the pick still runs (it is never capped)', async () => {
    const { h, orgId, as, category } = await setup();
    const food = await category('Food');
    const organization = (await h.store.organizations.getById(orgId))!;
    for (let i = 0; i < 100; i += 1) expect(await meterAiRead(h.store, { organization, receiptId: `other-${i}`, detail: 'FILL' }, h.clock.now)).toBe('counted');
    h.model.pickAnswer = () => ai(food);
    const done = await upload(h, as, COMPLETE_ENOUGH);
    await h.dispatcher.idle();
    expect(h.model.picks).toHaveLength(1);
    expect((await stored(h, orgId, done.id)).suggested?.categoryId?.value).toBe(food);
  });

  it('a person\'s own category on the suggestion is never replaced', async () => {
    const { h, orgId, as, category } = await setup();
    const food = await category('Food');
    const fuel = await category('Fuel');
    h.model.pickAnswer = () => ai(fuel);
    const done = await upload(h, as, { ...COMPLETE_ENOUGH, categoryId: f(food, 1, 'vendor') });
    await h.dispatcher.idle();
    expect(h.model.picks).toEqual([]);
    expect((await stored(h, orgId, done.id)).suggested?.categoryId?.value).toBe(food);
  });
});

describe('MUT-1010 the category comes with the fill read', () => {
  it('the AI read that fills the vendor also returns a category, merged fill-absent', async () => {
    const { h, orgId, as, category } = await setup();
    h.ocr.lines = [];
    const food = await category('Food');
    h.model.readAnswer = fill({ vendorName: ai('Cafe Yafa') }, ai(food, 0.8));
    const done = await upload(h, as, NO_VENDOR);
    await h.dispatcher.idle();
    expect(h.model.picks).toEqual([]);
    const after = await stored(h, orgId, done.id);
    expect(after.suggested).toMatchObject({ vendorName: ai('Cafe Yafa'), categoryId: ai(food, 0.8) });
  });

  it('a category that is not live is dropped but the rest of the AI read still counts', async () => {
    const { h, orgId, as, category } = await setup();
    h.ocr.lines = [];
    await category('Food');
    h.model.readAnswer = fill({ vendorName: ai('Cafe Yafa') }, ai('00000000-0000-4000-8000-000000000000'));
    const done = await upload(h, as, NO_VENDOR);
    await h.dispatcher.idle();
    const after = await stored(h, orgId, done.id);
    expect(after.suggested?.vendorName).toEqual(ai('Cafe Yafa'));
    expect(after.suggested?.categoryId).toBeUndefined();
  });

  it('a saved vendor\'s category wins: the AI\'s is not kept', async () => {
    const { h, orgId, as, category } = await setup();
    h.ocr.lines = [];
    const food = await category('Food');
    const fuel = await category('Fuel');
    expect((await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-20', amount: '12.00', currency: 'ILS', vendor: 'Cafe Yafa', vendorDetails: { registrationNo: '516667276' }, categoryId: food }, { ...as, ...idem() }))).status).toBe(201);
    h.model.readAnswer = fill({ vendorName: ai('Cafe Yafa') }, ai(fuel));
    const done = await upload(h, as, { ...NO_VENDOR, registrationNo: f('516667276') });
    await h.dispatcher.idle();
    expect((await stored(h, orgId, done.id)).suggested?.categoryId).toBeUndefined();
  });
});

describe('MUT-1010 what a client sees', () => {
  it('an AI category archived since is left out of the receipt', async () => {
    const { h, orgId, as, category } = await setup();
    const food = await category('Food');
    h.model.pickAnswer = () => ai(food);
    const done = await upload(h, as, COMPLETE_ENOUGH);
    await h.dispatcher.idle();
    expect((await wire(h, as, done.id)).suggested.categoryId.value).toBe(food);
    const entry = (await h.store.expenseCategories.getById(orgId, food))!;
    await h.store.expenseCategories.update(orgId, food, entry.version, { archived: true }, h.clock.now);
    const body = await wire(h, as, done.id);
    expect(body.suggested.categoryId).toBeUndefined();
    expect(body.suggested.vendorName.value).toBe('Cafe Yafa');
  });

  it('a receipt moved to another profile never shows the old profile\'s category', async () => {
    const { h, userId, as, category } = await setup();
    const food = await category('Food');
    h.model.pickAnswer = () => ai(food);
    const done = await upload(h, as, COMPLETE_ENOUGH);
    await h.dispatcher.idle();
    const other = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Second ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
    expect((await h.app.request(`/admin/v1/users/${userId}/memberships`, json({ organizationId: other }, ADMIN))).status).toBeLessThan(300);
    const moved = await h.app.request(`/v1/receipts/${done.id}/move`, json({ profileId: other }, { ...as, ...idem() }));
    expect(moved.status).toBe(200);
    const body = await wire(h, { ...as, 'x-mutaba3a-profile': other }, done.id);
    expect(body.suggested.categoryId).toBeUndefined();
    expect((await stored(h, other, done.id)).suggested?.categoryId?.value).toBe(food);
  });
});
