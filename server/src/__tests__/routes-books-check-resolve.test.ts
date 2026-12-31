import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2819: choose what to keep, side by side. A finding carries what the comparison shows; one call applies every choice
 * together or not at all; one Undo takes the whole step back.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const VENDOR = 'Olive Restaurant';

function harness() {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-12-03T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    booksCheck: { fx: null },
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, storage, clock };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

async function person(h: Harness) {
  const email = `rana${++seq}@shop.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Rana', locale: 'en', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const userId = created.user.id as string;
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId, tier: 'SOLO', reason: 'MUT-2819 test' }, admin))).status).toBe(201);
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const profileId = created.personalProfile.id as string;
  const as = (extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profileId, ...SAME_ORIGIN, ...extra });
  return { userId, profileId, as };
}
type Person = Awaited<ReturnType<typeof person>>;

async function expense(h: Harness, p: Person, body: Record<string, unknown> = {}) {
  const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-10', amount: '200.00', currency: 'ILS', vendor: VENDOR, ...body }, p.as(idem())));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

async function receipt(h: Harness, p: Person, fields: { total?: string; date?: string; vendor?: string; vat?: string; documentNumber?: string; filename?: string } = {}, onExpense?: string) {
  const field = (value: string) => ({ value, source: 'ocr', confidence: 0.9 });
  const suggested = {
    readerVersion: 'phone-1.0',
    date: field(fields.date ?? '2026-11-11'),
    totalMinor: field(fields.total ?? '79800'),
    currency: { value: 'ILS', source: 'ocr', confidence: 1 },
    vendorName: field(fields.vendor ?? VENDOR),
    ...(fields.vat ? { vatMinor: field(fields.vat), vatRateBasisPoints: { value: 1800, source: 'ocr', confidence: 0.9 } } : {}),
    ...(fields.documentNumber ? { documentNumber: field(fields.documentNumber) } : {}),
  };
  const started = await read(await h.app.request('/v1/receipts/uploads', json({ filename: fields.filename ?? 'r.pdf', mimeType: 'application/pdf', sizeBytes: 1000, suggested }, p.as(idem()))));
  h.storage.put(keyOf(started.upload.url), { sizeBytes: 1000, contentType: 'application/pdf' });
  const id = started.receipt.id as string;
  expect((await h.app.request(`/v1/receipts/${id}/complete`, { method: 'POST', headers: p.as() })).status).toBe(200);
  if (onExpense) expect((await h.app.request(`/v1/receipts/${id}/file`, json({ expenseId: onExpense }, p.as(idem())))).status).toBe(200);
  return id;
}

async function check(h: Harness, p: Person) {
  expect((await h.app.request('/v1/books-check/runs', { method: 'POST', headers: p.as() })).status).toBe(201);
  return read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
}
const find = (latest: Loose, rule: string): Loose => latest.findings.find((f: Loose) => f.rule === rule && f.compare);
const resolve = (h: Harness, p: Person, findingId: string, body: unknown, headers = idem()) => h.app.request(`/v1/books-check/findings/${findingId}/resolve`, json(body, p.as(headers)));
const undo = (h: Harness, p: Person, findingId: string) => h.app.request(`/v1/books-check/findings/${findingId}/undo`, { method: 'POST', headers: p.as(idem()) });
const getExpense = async (h: Harness, p: Person, id: string) => h.app.request(`/v1/expenses/${id}`, { headers: p.as() });
const getReceipt = async (h: Harness, p: Person, id: string) => h.app.request(`/v1/receipts/${id}`, { headers: p.as() });
async function note(h: Harness, p: Person, id: string, notes: string) {
  const { version } = await read(await getExpense(h, p, id));
  expect((await h.app.request(`/v1/expenses/${id}`, json({ notes }, p.as({ 'if-match': String(version) }), 'PATCH'))).status).toBe(200);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rows = (h: Harness) => (h.store as any).exps as Map<string, Loose>;

describe('MUT-2819 what a finding carries', () => {
  it('sends the stable subjectKey and both records: amount, date, supplier, note, VAT, pictures, locks', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p, { notes: 'lunch', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 } });
    const r = await receipt(h, p, {}, e);
    const f = find(await check(h, p), 'R7');
    expect(f.subjectKey).toBe(`R7:amount:e:${e}`);
    expect(f.compare).toEqual({
      expenseId: e,
      sides: [
        { id: e, role: 'expense', amountMinor: '20000', currency: 'ILS', date: '2026-11-10', supplier: VENDOR, note: 'lunch', vatMinor: '3051', pictureIds: [] },
        { id: r, role: 'receipt', amountMinor: '79800', currency: 'ILS', date: '2026-11-11', supplier: VENDOR, note: null, vatMinor: null, pictureIds: [r] },
      ],
      pictures: [{ id: r, mimeType: 'application/pdf', hasPreview: true }],
      locks: { amount: null, date: null, supplier: null },
      blocked: null,
    });
  });
});

describe('MUT-2819 an expense that differs from its receipt', () => {
  it('applies amount and date together, recalculates VAT at the same rate, and one Undo takes both back', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p, { vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 } });
    const r = await receipt(h, p, {}, e);
    const f = find(await check(h, p), 'R7');
    const res = await resolve(h, p, f.id, { amountFrom: r, dateFrom: r });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ finding: { status: 'APPLIED' }, expenseId: e });
    expect(await read(await getExpense(h, p, e))).toMatchObject({ amount: '798.00', occurredOn: '2026-11-11', vat: { vat: '121.73' } });
    expect(await read(await undo(h, p, f.id))).toEqual({ undone: true });
    expect(await read(await getExpense(h, p, e))).toMatchObject({ amount: '200.00', occurredOn: '2026-11-10', vat: { vat: '30.51' } });
  });

  it('keeping the amount and taking the date is remembered: the next check does not ask again; Undo forgets it', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p);
    const r = await receipt(h, p, {}, e);
    const f = find(await check(h, p), 'R7');
    expect((await resolve(h, p, f.id, { dateFrom: r })).status).toBe(200);
    expect(find(await check(h, p), 'R7')).toBeUndefined();
    expect(await read(await undo(h, p, f.id))).toEqual({ undone: true });
    expect(find(await check(h, p), 'R7')).toBeDefined();
  });

  it('the only picture always stays; an empty choice changes nothing', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p);
    const r = await receipt(h, p, {}, e);
    const f = find(await check(h, p), 'R7');
    const none = await resolve(h, p, f.id, { amountFrom: r, removeReceiptIds: [r] });
    expect(none.status).toBe(422);
    expect((await read(none)).error.details.reason).toBe('KEEP_ONE_PICTURE');
    expect((await resolve(h, p, f.id, {})).status).toBe(422);
    expect(await read(await getExpense(h, p, e))).toMatchObject({ amount: '200.00' });
  });

  it('matched to a statement: the amount is locked and says why; date and supplier stay open', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p);
    const r = await receipt(h, p, {}, e);
    rows(h).get(e).statementLinkConfirmId = '00000000-0000-4000-8000-000000000001';
    const f = find(await check(h, p), 'R7');
    expect(f.compare.locks).toEqual({ amount: 'MATCHED_TO_STATEMENT', date: null, supplier: null });
    const refused = await resolve(h, p, f.id, { amountFrom: r, dateFrom: r });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.details.reason).toBe('MATCHED_TO_STATEMENT');
    expect(await read(await getExpense(h, p, e))).toMatchObject({ occurredOn: '2026-11-10' });
    // The old one-button fix is held to the same lock.
    const old = await h.app.request(`/v1/books-check/findings/${f.id}/apply`, { method: 'POST', headers: p.as(idem()) });
    expect(old.status).toBe(409);
    expect((await resolve(h, p, f.id, { dateFrom: r })).status).toBe(200);
  });

  it('a closed month refuses every change and says why', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p);
    const r = await receipt(h, p, {}, e);
    const latest = await check(h, p);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (h.store as any).orgs.get(p.profileId).closedThroughMonth = '2026-11';
    const f = find(await read(await h.app.request('/v1/books-check/latest', { headers: p.as() })), 'R7') ?? find(latest, 'R7');
    expect(f.compare.locks).toEqual({ amount: 'PERIOD_CLOSED', date: 'PERIOD_CLOSED', supplier: 'PERIOD_CLOSED' });
    expect((await resolve(h, p, f.id, { amountFrom: r })).status).toBe(409);
    expect(await read(await getExpense(h, p, e))).toMatchObject({ amount: '200.00' });
  });

  it('a record changed since the check is never overwritten; a retry with one key answers once', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p);
    const r = await receipt(h, p, {}, e);
    const f = find(await check(h, p), 'R7');
    await note(h, p, e, 'someone else');
    const stale = await resolve(h, p, f.id, { amountFrom: r });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.code).toBe('BOOKS_CHECK_STALE');
    const again = find(await check(h, p), 'R7');
    const key = idem();
    const first = await read(await resolve(h, p, again.id, { amountFrom: r }, key));
    expect(await read(await resolve(h, p, again.id, { amountFrom: r }, key))).toEqual(first);
    const second = await resolve(h, p, again.id, { amountFrom: r });
    expect(second.status).toBe(409);
  });

  it('Undo stops as a whole when a record moved since', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p);
    const r = await receipt(h, p, {}, e);
    const f = find(await check(h, p), 'R7');
    expect((await resolve(h, p, f.id, { amountFrom: r })).status).toBe(200);
    await note(h, p, e, 'later');
    expect(await read(await undo(h, p, f.id))).toEqual({ undone: false, reason: 'CHANGED' });
    expect(await read(await getExpense(h, p, e))).toMatchObject({ amount: '798.00' });
  });

  it('no other profile can read or change it', async () => {
    const h = harness();
    const p = await person(h);
    const other = await person(h);
    const e = await expense(h, p);
    const r = await receipt(h, p, {}, e);
    const f = find(await check(h, p), 'R7');
    expect((await resolve(h, other, f.id, { amountFrom: r })).status).toBe(404);
    const foreign = await expense(h, other);
    expect((await resolve(h, p, f.id, { amountFrom: foreign })).status).toBe(422);
    expect((await resolve(h, p, f.id, { removeReceiptIds: [await receipt(h, other)] })).status).toBe(422);
  });

  it('nothing is raised when the note names the receipt total, nor for a different date or supplier alone', async () => {
    const h = harness();
    const p = await person(h);
    const noted = await expense(h, p, { notes: 'my share of ₪798' });
    await receipt(h, p, {}, noted);
    const dated = await expense(h, p, { amount: '50.00', occurredOn: '2026-11-01', vendor: 'Alpha' });
    await receipt(h, p, { total: '5000', date: '2026-11-20', vendor: 'Beta Stores' }, dated);
    const latest = await check(h, p);
    expect(latest.findings.filter((f: Loose) => f.rule === 'R7' && f.subjectKey.startsWith('R7:amount'))).toEqual([]);
    expect(latest.findings.filter((f: Loose) => [noted, dated].includes(f.expenseIds[0]) && f.compare)).toEqual([]);
  });
});

describe('MUT-2819 two expenses that look the same', () => {
  async function twins(h: Harness, p: Person) {
    const first = await expense(h, p, { amount: '126.00', occurredOn: '2026-11-03' });
    // The older one is kept: two created at one instant would be told apart by their random ids.
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const second = await expense(h, p, { amount: '126.00', occurredOn: '2026-11-04', notes: 'from the card', paidWith: 'CASH' });
    const a = await receipt(h, p, { total: '12600', date: '2026-11-03' }, first);
    const b = await receipt(h, p, { total: '12600', date: '2026-11-04' }, second);
    return { first, second, a, b };
  }

  it('is raised as Possible with both pictures; one call makes one expense; one Undo brings both back', async () => {
    const h = harness();
    const p = await person(h);
    const t = await twins(h, p);
    const f = find(await check(h, p), 'R6');
    expect(f).toMatchObject({ confidence: 'SUGGESTED', action: 'DELETE_EXTRA', actionArgs: { keepExpenseId: t.first, deleteExpenseId: t.second } });
    expect(f.compare.sides.map((s: Loose) => [s.role, s.id, s.pictureIds])).toEqual([['original', t.first, [t.a]], ['copy', t.second, [t.b]]]);
    expect((await resolve(h, p, f.id, { dateFrom: t.second })).status).toBe(200);
    expect(await read(await getExpense(h, p, t.first))).toMatchObject({ occurredOn: '2026-11-04', notes: 'from the card', paidWith: 'CASH' });
    expect((await getExpense(h, p, t.second)).status).toBe(404);
    expect((await read(await getReceipt(h, p, t.b))).expenseId).toBe(t.first);
    expect(await read(await undo(h, p, f.id))).toEqual({ undone: true });
    const back = await read(await getExpense(h, p, t.first));
    expect([back.occurredOn, back.notes ?? null, back.paidWith ?? null]).toEqual(['2026-11-03', null, null]);
    expect((await read(await getReceipt(h, p, t.b))).expenseId).toBe(t.second);
  });

  it('an unticked picture is deleted and Undo brings it back; one must stay', async () => {
    const h = harness();
    const p = await person(h);
    const t = await twins(h, p);
    const f = find(await check(h, p), 'R6');
    expect((await resolve(h, p, f.id, { removeReceiptIds: [t.a, t.b] })).status).toBe(422);
    expect((await resolve(h, p, f.id, { removeReceiptIds: [t.a] })).status).toBe(200);
    expect((await getReceipt(h, p, t.a)).status).toBe(404);
    expect((await read(await getReceipt(h, p, t.b))).expenseId).toBe(t.first);
    expect(await read(await undo(h, p, f.id))).toEqual({ undone: true });
    expect((await read(await getReceipt(h, p, t.a))).expenseId).toBe(t.first);
  });

  it('a second copy matched to a statement cannot be folded away', async () => {
    const h = harness();
    const p = await person(h);
    const t = await twins(h, p);
    rows(h).get(t.first).statementLinkConfirmId = '00000000-0000-4000-8000-000000000001';
    rows(h).get(t.second).statementLinkConfirmId = '00000000-0000-4000-8000-000000000002';
    const f = find(await check(h, p), 'R6');
    expect(f.compare.blocked).toBe('MATCHED_TO_STATEMENT');
    expect((await resolve(h, p, f.id, {})).status).toBe(409);
    expect((await getExpense(h, p, t.second)).status).toBe(200);
  });
});

describe('MUT-2819 two documents of one payment', () => {
  const documents = async (h: Harness, p: Person, onExpense?: string) => ({
    invoice: await receipt(h, p, { total: '59000', date: '2026-11-16', vendor: 'Noor Print', vat: '9000', filename: 'invoice.pdf' }),
    paid: await receipt(h, p, { total: '59000', date: '2026-11-16', vendor: 'Noor Print', vat: '9000', filename: 'receipt.pdf' }, onExpense),
  });

  it('with no expense yet: one call records one expense with both pictures; Undo removes it', async () => {
    const h = harness();
    const p = await person(h);
    const d = await documents(h, p);
    const f = find(await check(h, p), 'R2');
    expect(f.compare).toMatchObject({ expenseId: null, sides: [{ id: d.invoice, role: 'invoice' }, { id: d.paid, role: 'receipt' }] });
    const res = await resolve(h, p, f.id, {});
    expect(res.status).toBe(200);
    const id = (await read(res)).expenseId as string;
    expect(await read(await getExpense(h, p, id))).toMatchObject({ amount: '590.00', occurredOn: '2026-11-16', vendor: 'Noor Print' });
    expect((await read(await getReceipt(h, p, d.invoice))).expenseId).toBe(id);
    expect((await read(await getReceipt(h, p, d.paid))).expenseId).toBe(id);
    expect(await read(await undo(h, p, f.id))).toEqual({ undone: true });
    expect((await getExpense(h, p, id)).status).toBe(404);
    expect(await read(await getReceipt(h, p, d.paid))).toMatchObject({ filingStatus: 'TO_REVIEW' });
  });

  it('with an expense: files both onto it, with the chosen supplier', async () => {
    const h = harness();
    const p = await person(h);
    const e = await expense(h, p, { amount: '590.00', occurredOn: '2026-11-16', vendor: 'Noor' });
    const d = await documents(h, p, e);
    const f = find(await check(h, p), 'R2');
    expect(f.compare.expenseId).toBe(e);
    expect((await resolve(h, p, f.id, { supplierFrom: d.invoice })).status).toBe(200);
    expect(await read(await getExpense(h, p, e))).toMatchObject({ vendor: 'Noor Print' });
    expect((await read(await getReceipt(h, p, d.invoice))).expenseId).toBe(e);
    expect(await read(await undo(h, p, f.id))).toEqual({ undone: true });
    expect(await read(await getExpense(h, p, e))).toMatchObject({ vendor: 'Noor' });
    expect(await read(await getReceipt(h, p, d.invoice))).toMatchObject({ filingStatus: 'TO_REVIEW' });
  });
});
