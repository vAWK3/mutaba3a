import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SCOPES } from '../auth/scopes.js';
import { GENERAL_PRESET, LAW_FIRM_PRESET, PERSONAL_PRESET } from '../expenses/presets.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { MAX_PENDING_LIBRARY_UPLOADS } from '../routes/receipts.js';
import { provisionUser } from './helpers/provision.js';
import { scanAll } from '../attachments/__tests__/scan-support.js';

/** MUT-42: expenses on hosted profiles — session-only routes, receipts, categories, summary. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const TTL = 600;

function harness(opts: { bucket?: boolean; receiptsLibrary?: boolean; uploadsPerMinute?: number } = {}) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-10-20T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: opts.bucket === false ? null : storage,
    attachmentUrlTtlSeconds: TTL,
    receiptsLibrary: opts.receiptsLibrary ?? true,
    ...(opts.uploadsPerMinute === undefined ? {} : { receiptUploadLimiter: new SlidingWindowRateLimiter(opts.uploadsPerMinute) }),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, storage, clock };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
let ik = 0;
const idem = () => ({ 'idempotency-key': `key-${++ik}-${Math.random().toString(36).slice(2, 8)}` });

async function firm(h: Harness, opts: { malafat: boolean }) {
  const org = await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
  const key = await read(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, admin)));
  const auth = { authorization: `Bearer ${key.secret}` };
  if (opts.malafat) {
    await h.store.integrations.connect({ organizationId: org.id, provider: 'MALAFAT', externalTenantId: `tenant-${seq}`, displayName: org.name, connectedByApiKeyId: key.apiKey.id, at: h.clock.now });
  }
  const customer = await read(await h.app.request('/v1/customers', json({ name: `Haddad ${seq}` }, { ...auth, ...idem() })));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Sale', currency: 'USD' }, { ...auth, ...idem() })));
  return { org: org as { id: string }, auth, customer, project };
}

async function partner(h: Harness, organizationIds: string[], locale: 'en' | 'ar' = 'en') {
  const [first, ...rest] = organizationIds;
  const email = `partner${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Nour Haddad', organizationId: first, locale });
  for (const organizationId of rest) await h.app.request(`/admin/v1/users/${created.user.id}/memberships`, json({ organizationId }, admin));
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = (profile: string, extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN, ...extra });
  // MUT-64: the same person's device-session bearer token, for the "a device session can write expenses too" check.
  const deviceRes = await read(await h.app.request('/v1/device-sessions', json({ email, password: created.password })));
  const asDevice = (profile: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${deviceRes.token}`, 'x-mutaba3a-profile': profile, ...extra });
  return { as, asDevice, userId: created.user.id as string, personalProfileId: created.personalProfile.id as string };
}

async function setup(opts: { bucket?: boolean; locale?: 'en' | 'ar'; receiptsLibrary?: boolean; uploadsPerMinute?: number } = {}) {
  const h = harness(opts);
  const a = await firm(h, { malafat: true });
  const b = await firm(h, { malafat: false });
  const p = await partner(h, [a.org.id, b.org.id], opts.locale ?? 'en');
  const create = async (body: Record<string, unknown>, profile = a.org.id) => h.app.request('/v1/expenses', json({ occurredOn: '2026-10-05', amount: '120.50', currency: 'ILS', ...body }, { ...p.as(profile), ...idem() }));
  return { h, a, b, p, create };
}

describe('MUT-42 carries MUT-39’s expense criteria', () => {
  it('a session writes an expense on a Malafat-fed profile', async () => {
    const { create } = await setup();
    expect((await create({})).status).toBe(201);
  });

  it('a device-session token can create, edit and delete an expense (MUT-64)', async () => {
    const { h, a, p } = await setup();
    const created = await read(
      await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-05', amount: '80.00', currency: 'ILS' }, { ...p.asDevice(a.org.id), ...idem() })),
    );
    expect(created.id).toBeTruthy();

    const updated = await h.app.request(`/v1/expenses/${created.id}`, json({ notes: 'from the app' }, { ...p.asDevice(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(updated.status).toBe(200);

    const deleted = await h.app.request(`/v1/expenses/${created.id}`, { method: 'DELETE', headers: p.asDevice(a.org.id) });
    expect(deleted.status).toBe(204);
  });

  it('Malafat’s key is refused on every expense operation', async () => {
    const { h, a } = await setup();
    const doc = (await read(await h.app.request('/openapi.json'))) as { paths: Record<string, Record<string, unknown>> };
    const ops = Object.entries(doc.paths)
      .filter(([path]) => /^\/v1\/(expenses|expense-categories|vendors|summaries\/expenses)/.test(path))
      .flatMap(([path, item]) => ['get', 'post', 'patch', 'delete'].filter((m) => item[m]).map((m) => [m.toUpperCase(), path] as const));
    // MUT-339 added GET /v1/expenses/streak, MUT-254 GET /v1/vendors, MUT-589 the move's preview and the move, MUT-307 the decision; MUT-1448 Needs receipt and its No receipt mark, mounted whatever BANK_STATEMENTS says; MUT-1468 make-bill; MUT-1472 a vendor's last payment. MUT-1651 the Without receipt read and Needs receipt's month waive and unwaive, and the rest of the document-first pages (26 operations).
    // MUT-574 added POST /v1/expenses/{expenseId}/allocation-check (checks a received allocation number with the Tax Authority).
    // MUT-1795 added the VAT at risk read and its Later mark and undo.
    // MUT-2177 added GET /v1/expenses/{expenseId}/link-matches.
    // MUT-2136 added the category offers, their apply and the categories review.
    // MUT-2251 added GET /v1/vendors/{vendorId} (the supplier page's details; session-only like GET /v1/vendors, so the key is refused).
    // MUT-2551 added POST /v1/vendors (a supplier added by hand; the key is refused).
    // MUT-2767 added POST /v1/expenses/needs-receipt/waive (several receipts marked as not needed; the key is refused).
    expect(ops).toHaveLength(37);
    // MUT-717: the reads Malafat's key makes on a connected firm are covered in income-routes.test.ts; this is every other operation.
    const keyReads = new Set(['GET /v1/expenses', 'GET /v1/expenses/{expenseId}', 'GET /v1/expenses/{expenseId}/receipts/{receiptId}/download', 'GET /v1/summaries/expenses']);
    for (const [method, path] of ops.filter(([m, p]) => !keyReads.has(`${m} ${p}`))) {
      const res = await h.app.request(path.replace(/\{[^}]+\}/g, '00000000-0000-4000-8000-0000000000aa'), { method, headers: { ...a.auth, 'content-type': 'application/json', ...idem(), 'if-match': '1' }, ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}' }) });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect((await read(res)).error.code, `${method} ${path}`).toBe('PRINCIPAL_NOT_ACCEPTED');
    }
  });
});

describe('POST /v1/expenses', () => {
  it('stores the original amount and currency and answers the full shape', async () => {
    const { a, p, create } = await setup();
    const res = await create({ title: 'Court fee', vendor: 'Magistrate court', notes: 'Stamp duty', projectId: a.project.id });
    expect(res.status).toBe(201);
    expect(await read(res)).toEqual({
      id: expect.any(String),
      occurredOn: '2026-10-05',
      occurredTime: null, // MUT-1059: none sent, none kept
      amount: '120.50',
      currency: 'ILS',
      title: 'Court fee',
      vendor: 'Magistrate court',
      vendorId: expect.any(String),
      categoryId: null,
      customerId: a.customer.id,
      projectId: a.project.id,
      notes: 'Stamp duty',
      createdByUserId: p.userId,
      madeIn: 'MTB3A', // MUT-964
      captureSource: null, // MUT-436 (ADR-201): none sent, none kept
      vat: null, // MUT-302: none sent, "No VAT recorded"
      allocationNumber: null, // MUT-557
      allocationNumberMissing: false,
      allocationCheck: null,
      postedBy: null, // MUT-308: not posted by a bill payment
      paidWith: null, // MUT-1468: not answered
      paymentAccountId: null, // MUT-1472: no card or bank account named
      paymentAccount: null,
      approval: 'APPROVED', // MUT-307: no approval on a profile that doesn't require it
      rejectionReason: null,
      decidedAt: null,
      version: 1,
      createdAt: '2026-10-20T09:00:00.000Z',
      updatedAt: '2026-10-20T09:00:00.000Z',
    });
  });

  it('MUT-65: captureSource lands on the expense.created audit row when present; absent when not given', async () => {
    const { h, a, p, create } = await setup();
    const withSource = await read(await create({ captureSource: 'quick_action' }));
    const withoutSource = await read(await create({ amount: '5.00' }));
    const events = (await h.store.audit.list(a.org.id, { action: 'expense.created' }, { limit: 10, cursor: null })).items;
    const withSourceEvent = events.find((e) => e.entityId === withSource.id)!;
    const withoutSourceEvent = events.find((e) => e.entityId === withoutSource.id)!;
    expect(withSourceEvent.metadata).toMatchObject({ captureSource: 'quick_action' });
    expect(withoutSourceEvent.metadata).not.toHaveProperty('captureSource');
    void p;
  });

  it('replays an Idempotency-Key and refuses it for a different body', async () => {
    const { h, a, p } = await setup();
    const key = { ...p.as(a.org.id), 'idempotency-key': 'expense-key-0001' };
    const first = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-05', amount: '10.00', currency: 'ILS' }, key));
    const again = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-05', amount: '10.00', currency: 'ILS' }, key));
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect(await read(again)).toEqual(await read(first));
    const other = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-05', amount: '11.00', currency: 'ILS' }, key));
    expect((await read(other)).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await read(await h.app.request('/v1/expenses', { headers: p.as(a.org.id) }))).items).toHaveLength(1);
  });

  it.each([
    ['a zero amount', { amount: '0.00' }, 'AMOUNT_INVALID'],
    ['a negative amount', { amount: '-5.00' }, 'AMOUNT_INVALID'],
    ['too many decimals', { amount: '1.234' }, 'AMOUNT_INVALID'],
    ['an impossible date', { occurredOn: '2026-02-30' }, 'DATE_INVALID'],
    ['an unknown customer', { customerId: '00000000-0000-4000-8000-0000000000c1' }, 'CUSTOMER_NOT_FOUND'],
    ['an unknown project', { projectId: '00000000-0000-4000-8000-0000000000c2' }, 'PROJECT_NOT_FOUND'],
    ['an unknown category', { categoryId: '00000000-0000-4000-8000-0000000000c3' }, 'CATEGORY_NOT_FOUND'],
  ])('refuses %s with 422 %s', async (_label, body, reason) => {
    const { create } = await setup();
    const res = await create(body);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe(reason);
  });

  it('answers 422 CATEGORY_NOT_FOUND, not a 500, when a type change deletes the category between the check and the write (MUT-182 R17)', async () => {
    const { h, a, p, create } = await setup();
    // The race made deterministic: the route's check still finds the category, the write's foreign key does not.
    const ghost = '00000000-0000-4000-8000-0000000000c4';
    const getById = h.store.expenseCategories.getById;
    h.store.expenseCategories.getById = async (organizationId, id) =>
      id === ghost ? { id: ghost, organizationId, name: 'Gone', color: null, archivedAt: null, groupKey: null, version: 1, createdAt: h.clock.now, updatedAt: h.clock.now } : getById(organizationId, id);
    const created = await create({ categoryId: ghost });
    expect(created.status).toBe(422);
    expect((await read(created)).error.details).toMatchObject({ reason: 'CATEGORY_NOT_FOUND', field: 'categoryId' });
    const plain = await read(await create({}));
    const patched = await h.app.request(`/v1/expenses/${plain.id}`, json({ categoryId: ghost }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(patched.status).toBe(422);
    expect((await read(patched)).error.details).toMatchObject({ reason: 'CATEGORY_NOT_FOUND', field: 'categoryId' });
  });

  it('records a JOD expense at 3 decimals and refuses a 4th', async () => {
    const { create } = await setup();
    const res = await create({ amount: '0.385', currency: 'JOD' });
    expect(res.status).toBe(201);
    expect(await read(res)).toMatchObject({ amount: '0.385', currency: 'JOD' });
    expect((await create({ amount: '0.3851', currency: 'JOD' })).status).toBe(422);
  });

  it('records each MUT-2421 currency at its own decimals, LBP in the billions', async () => {
    const { create } = await setup();
    for (const [amount, currency] of [['12.50', 'GBP'], ['300.00', 'EGP'], ['4500000000.00', 'LBP'], ['1.234', 'KWD']]) {
      const res = await create({ amount, currency });
      expect(res.status).toBe(201);
      expect(await read(res)).toMatchObject({ amount, currency });
    }
    expect((await create({ amount: '1.2345', currency: 'KWD' })).status).toBe(422);
    expect((await create({ amount: '1.234', currency: 'LBP' })).status).toBe(422);
  });

  it('refuses an OMR expense: MUT-388 removed the Gulf currencies', async () => {
    const { create } = await setup();
    expect((await create({ amount: '0.385', currency: 'OMR' })).status).toBe(422);
  });

  it('refuses an unsupported currency at the schema', async () => {
    const { create } = await setup();
    const res = await create({ currency: 'CHF' });
    expect(res.status).toBe(422);
    expect((await read(res)).error.code).toBe('VALIDATION_FAILED');
  });

  it('keeps an ILS expense on a USD matter in ILS, derives the client from the matter, and refuses a mismatch', async () => {
    const { h, a, create } = await setup();
    const onMatter = await read(await create({ projectId: a.project.id, currency: 'ILS', amount: '75.00' }));
    expect(onMatter).toMatchObject({ currency: 'ILS', amount: '75.00', customerId: a.customer.id, projectId: a.project.id });
    const other = await read(await h.app.request('/v1/customers', json({ name: 'Other client' }, { ...a.auth, ...idem() })));
    const res = await create({ projectId: a.project.id, customerId: other.id });
    expect((await read(res)).error.details.reason).toBe('PROJECT_CUSTOMER_MISMATCH');
  });

  it('does not reach another profile’s client, and says nothing about it', async () => {
    const { b, create } = await setup();
    const res = await create({ customerId: b.customer.id });
    expect(res.status).toBe(422);
    const body = await read(res);
    expect(body.error.details.reason).toBe('CUSTOMER_NOT_FOUND');
    expect(JSON.stringify(body)).not.toContain(b.org.id);
  });

  it('may link an archived client (an old expense on a closed relationship)', async () => {
    const { h, a, create } = await setup();
    const old = await read(await h.app.request('/v1/customers', json({ name: 'Former client' }, { ...a.auth, ...idem() })));
    expect((await h.app.request(`/v1/customers/${old.id}/archive`, { method: 'POST', headers: { ...a.auth, ...idem() } })).status).toBe(200);
    expect((await create({ customerId: old.id })).status).toBe(201);
  });
});

describe('PATCH /v1/expenses/{id}', () => {
  it('MUT-227: create and edit refuse a date more than ten years back (bound past); the floor day is accepted', async () => {
    // Today is 2026-10-20 in Jerusalem, so the floor is 2016-10-12.
    const { h, a, p, create } = await setup();
    for (const occurredOn of ['2016-10-11', '0001-01-01']) {
      const old = await create({ occurredOn });
      expect(old.status).toBe(422);
      expect((await read(old)).error.details).toEqual({ reason: 'DATE_INVALID', field: 'occurredOn', bound: 'past' });
    }
    const e = await read(await create({ occurredOn: '2016-10-12' }));
    expect(e.occurredOn).toBe('2016-10-12');
    const url = `/v1/expenses/${e.id}`;
    for (const occurredOn of ['2016-10-11', '0001-01-01']) {
      const moved = await h.app.request(url, json({ occurredOn }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
      expect(moved.status).toBe(422);
      expect((await read(moved)).error.details).toEqual({ reason: 'DATE_INVALID', field: 'occurredOn', bound: 'past' });
    }
    expect((await read(await h.app.request(url, { headers: p.as(a.org.id) }))).occurredOn).toBe('2016-10-12');
    const atFloor = await h.app.request(url, json({ occurredOn: '2016-10-12', notes: 'moved to the floor' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(atFloor.status).toBe(200);
  });

  it('MUT-392: create and edit refuse a date more than ten years ahead (bound future); the ceiling day is accepted', async () => {
    // Today is 2026-10-20 in Jerusalem, so the ceiling is 2036-10-27.
    const { h, a, p, create } = await setup();
    const tooFar = await create({ occurredOn: '2036-10-28' });
    expect(tooFar.status).toBe(422);
    expect((await read(tooFar)).error.details).toEqual({ reason: 'DATE_INVALID', field: 'occurredOn', bound: 'future' });
    const ahead = await read(await create({ occurredOn: '2026-10-23' }));
    expect(ahead.occurredOn).toBe('2026-10-23');
    const url = `/v1/expenses/${ahead.id}`;
    const moved = await h.app.request(url, json({ occurredOn: '2036-10-28' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(moved.status).toBe(422);
    expect((await read(moved)).error.details).toEqual({ reason: 'DATE_INVALID', field: 'occurredOn', bound: 'future' });
    const atCeiling = await h.app.request(url, json({ occurredOn: '2036-10-27' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(atCeiling.status).toBe(200);
  });

  it('MUT-227: a row already older than the floor stays readable, editable without its date, and inside old-date filters', async () => {
    const { h, a, p } = await setup();
    const old = await h.store.expenses.create(
      { organizationId: a.org.id, occurredOn: '2001-03-04', amountMinor: 5000n, currency: 'ILS', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: p.userId },
      h.clock.now,
    );
    const edited = await h.app.request(`/v1/expenses/${old.id}`, json({ notes: 'from the old ledger' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(edited.status).toBe(200);
    expect(await read(edited)).toMatchObject({ occurredOn: '2001-03-04', notes: 'from the old ledger' });
    // The portal's drawer resends the unchanged date on every save: that must not refuse the edit.
    const resent = await h.app.request(`/v1/expenses/${old.id}`, json({ occurredOn: '2001-03-04', title: 'Rent' }, { ...p.as(a.org.id), 'if-match': '2' }, 'PATCH'));
    expect(resent.status).toBe(200);
    expect(await read(resent)).toMatchObject({ occurredOn: '2001-03-04', title: 'Rent', version: 3 });
    const listed = await read(await h.app.request('/v1/expenses?from=2001-01-01&to=2001-12-31', { headers: p.as(a.org.id) }));
    expect(listed.items.map((x: Loose) => x.id)).toEqual([old.id]);
    const summary = await h.app.request('/v1/summaries/expenses?from=2001-01-01&to=2001-12-31', { headers: p.as(a.org.id) });
    expect(summary.status).toBe(200);
    expect((await read(summary)).currencies.map((c: Loose) => c.total)).toEqual(['50.00']);
  });

  it('MUT-388: a row still in a removed Gulf currency reads back with its real amount, in the list and on its own', async () => {
    const { h, a, p } = await setup();
    const old = await h.store.expenses.create(
      { organizationId: a.org.id, occurredOn: '2026-10-20', amountMinor: 12_345n, currency: 'BHD', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: p.userId },
      h.clock.now,
    );
    // A blank amount would fail every phone build's whole Recent page (MoneyCodec throws on ""), not just this row.
    expect(await read(await h.app.request(`/v1/expenses/${old.id}`, { headers: p.as(a.org.id) }))).toMatchObject({ amount: '12.345', currency: 'BHD' });
    const listed = await read(await h.app.request('/v1/expenses?from=2026-10-01&to=2026-10-31', { headers: p.as(a.org.id) }));
    expect(listed.items.find((x: Loose) => x.id === old.id)).toMatchObject({ amount: '12.345', currency: 'BHD' });
  });

  it('MUT-388: a row still in a removed Gulf currency refuses a new amount (422) instead of rescaling it, and moves to a supported one', async () => {
    const { h, a, p } = await setup();
    const old = await h.store.expenses.create(
      { organizationId: a.org.id, occurredOn: '2026-10-20', amountMinor: 12_345n, currency: 'BHD', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: p.userId },
      h.clock.now,
    );
    const url = `/v1/expenses/${old.id}`;
    const refused = await h.app.request(url, json({ amount: '12.345' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'AMOUNT_INVALID', field: 'amount' });
    expect(await h.store.expenses.getById(a.org.id, old.id)).toMatchObject({ amountMinor: 12_345n, currency: 'BHD', version: 1 });
    const moved = await h.app.request(url, json({ amount: '12.345', currency: 'JOD' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(moved.status).toBe(200);
    expect(await read(moved)).toMatchObject({ amount: '12.345', currency: 'JOD' });
  });

  it('needs If-Match, refuses a stale version, clears with null, re-parses the amount in the row’s currency', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({ currency: 'USD', vendor: 'Courier', notes: 'keep' }));
    const url = `/v1/expenses/${e.id}`;
    expect((await read(await h.app.request(url, json({ vendor: null }, p.as(a.org.id), 'PATCH')))).error.code).toBe('VALIDATION_FAILED');
    const updated = await read(await h.app.request(url, json({ vendor: null, amount: '1.5' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH')));
    expect(updated).toMatchObject({ vendor: null, notes: 'keep', amount: '1.50', currency: 'USD', version: 2 });
    const stale = await h.app.request(url, json({ notes: 'x' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details.reason).toBe('VERSION_MISMATCH');
  });

  it('MUT-272: a currency changes only together with its amount (422 AMOUNT_REQUIRED alone, even unchanged)', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const url = `/v1/expenses/${e.id}`;
    for (const currency of ['USD', 'ILS']) {
      const alone = await h.app.request(url, json({ currency }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
      expect(alone.status).toBe(422);
      expect((await read(alone)).error.details).toEqual({ reason: 'AMOUNT_REQUIRED', field: 'amount' });
    }
    const unchanged = await read(await h.app.request(url, { headers: p.as(a.org.id) }));
    expect(unchanged).toMatchObject({ currency: 'ILS', amount: '120.50', version: 1 });
  });

  it('MUT-272: moves an expense to another currency, reading the amount in that currency’s digits, and audits from/to', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({ notes: 'keep' }));
    const url = `/v1/expenses/${e.id}`;
    const tooPrecise = await h.app.request(url, json({ amount: '1.234', currency: 'USD' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(tooPrecise.status).toBe(422);
    expect((await read(tooPrecise)).error.details.field).toBe('amount');
    const toJod = await h.app.request(url, json({ amount: '1.234', currency: 'JOD' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(toJod.status).toBe(200);
    expect(await read(toJod)).toMatchObject({ amount: '1.234', currency: 'JOD', notes: 'keep', version: 2 });
    const stale = await h.app.request(url, json({ amount: '120.50', currency: 'USD' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(stale.status).toBe(409);
    const toUsd = await read(await h.app.request(url, json({ amount: '120.50', currency: 'USD' }, { ...p.as(a.org.id), 'if-match': '2' }, 'PATCH')));
    expect(toUsd).toMatchObject({ amount: '120.50', currency: 'USD', version: 3 });
    const updates = (await h.store.audit.list(a.org.id, { action: 'expense.updated' }, { limit: 10, cursor: null })).items;
    const byVersion = (v: number) => updates.find((u) => u.metadata?.version === v)!.metadata;
    expect(updates).toHaveLength(2);
    expect(byVersion(2)).toMatchObject({ currency: { from: 'ILS', to: 'JOD' }, amount: { from: '120.50', to: '1.234' } });
    expect(byVersion(3)).toMatchObject({ currency: { from: 'JOD', to: 'USD' }, amount: { from: '1.234', to: '120.50' } });
    // Amount-only edits record no currency move.
    await h.app.request(url, json({ amount: '99.00' }, { ...p.as(a.org.id), 'if-match': '3' }, 'PATCH'));
    const amountOnly = (await h.store.audit.list(a.org.id, { action: 'expense.updated' }, { limit: 10, cursor: null })).items.find((u) => u.metadata?.version === 4)!;
    expect(amountOnly.metadata).not.toHaveProperty('currency');
    expect(amountOnly.metadata).not.toHaveProperty('amount');
    // The month summary follows the move: the expense now counts under USD only.
    const summary = await read(await h.app.request('/v1/summaries/expenses?from=2026-10-01&to=2026-10-31', { headers: p.as(a.org.id) }));
    expect(summary.currencies.map((c: Loose) => [c.currency, c.total])).toEqual([['USD', '99.00']]);
  });

  it('MUT-272: resending the row’s own currency with an amount is an ordinary edit, with no currency move in the audit', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const res = await h.app.request(`/v1/expenses/${e.id}`, json({ amount: '99.00', currency: 'ILS' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ amount: '99.00', currency: 'ILS', version: 2 });
    const [update] = (await h.store.audit.list(a.org.id, { action: 'expense.updated' }, { limit: 10, cursor: null })).items;
    expect(update!.metadata).toMatchObject({ version: 2 });
    expect(update!.metadata).not.toHaveProperty('currency');
    expect(update!.metadata).not.toHaveProperty('amount');
  });

  it('MUT-272: a currency move on another profile’s expense is a 404 and changes nothing', async () => {
    const { h, a, b, p, create } = await setup();
    const theirs = await read(await create({}, b.org.id));
    const res = await h.app.request(`/v1/expenses/${theirs.id}`, json({ amount: '1.234', currency: 'JOD' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(res.status).toBe(404);
    expect(await read(await h.app.request(`/v1/expenses/${theirs.id}`, { headers: p.as(b.org.id) }))).toMatchObject({ amount: '120.50', currency: 'ILS', version: 1 });
  });

  it('MUT-272: a stale edit is a 409 before its amount is read, even after another device moved the currency to fewer digits', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({ amount: '12.345', currency: 'JOD' }));
    const url = `/v1/expenses/${e.id}`;
    expect((await h.app.request(url, json({ amount: '12.35', currency: 'USD' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'))).status).toBe(200);
    // This device still holds v1 (JOD) and edits only the amount, in JOD's three digits.
    const stale = await h.app.request(url, json({ amount: '13.456' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: 2 });
    expect(await read(await h.app.request(url, { headers: p.as(a.org.id) }))).toMatchObject({ amount: '12.35', currency: 'USD', version: 2 });
  });

  it('MUT-272: a write that lands between the read and the update is still a 409 from the store, and that write survives', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const real = h.store.expenses.update.bind(h.store.expenses);
    let raced = false;
    h.store.expenses.update = async (org, id, version, patch, at) => {
      if (!raced) {
        raced = true;
        await real(org, id, version, { notes: 'other device' }, at);
      }
      return real(org, id, version, patch, at);
    };
    const res = await h.app.request(`/v1/expenses/${e.id}`, json({ amount: '1.234', currency: 'JOD' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: 2 });
    expect(await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: p.as(a.org.id) }))).toMatchObject({ amount: '120.50', currency: 'ILS', notes: 'other device', version: 2 });
  });

  it('keeps an archived category already on the row but refuses choosing it anew', async () => {
    const { h, a, p, create } = await setup();
    const cats = (await read(await h.app.request('/v1/expense-categories', { headers: p.as(a.org.id) }))).items;
    const [first, second] = cats;
    const e = await read(await create({ categoryId: first.id }));
    const other = await read(await create({ categoryId: second.id }));
    await h.app.request(`/v1/expense-categories/${first.id}`, json({ archived: true }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    const kept = await h.app.request(`/v1/expenses/${e.id}`, json({ notes: 'still filed' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(kept.status).toBe(200);
    const moved = await h.app.request(`/v1/expenses/${other.id}`, json({ categoryId: first.id }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect((await read(moved)).error.details.reason).toBe('CATEGORY_ARCHIVED');
    expect((await read(await create({ categoryId: first.id }))).error.details.reason).toBe('CATEGORY_ARCHIVED');
  });
});

describe('MUT-964: category counts and madeIn', () => {
  it('lists each category with its live expense count, archived ones too, and keeps the count after archiving', async () => {
    const { h, a, p, create } = await setup();
    const [first, second] = (await read(await h.app.request('/v1/expense-categories', { headers: p.as(a.org.id) }))).items;
    expect(first.expenseCount).toBe(0);
    await create({ categoryId: first.id });
    const gone = await read(await create({ categoryId: first.id }));
    await create({ categoryId: second.id });
    await h.app.request(`/v1/expenses/${gone.id}`, { method: 'DELETE', headers: { ...p.as(a.org.id), 'if-match': '1' } });
    await h.app.request(`/v1/expense-categories/${first.id}`, json({ archived: true }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    const items = (await read(await h.app.request('/v1/expense-categories?includeArchived=true', { headers: p.as(a.org.id) }))).items;
    expect(items.find((c: Loose) => c.id === first.id)).toMatchObject({ archived: true, expenseCount: 1 });
    expect(items.find((c: Loose) => c.id === second.id)).toMatchObject({ archived: false, expenseCount: 1 });
  });

  it('an expense made in MTB3A says madeIn MTB3A', async () => {
    const { create } = await setup();
    expect(await read(await create({}))).toMatchObject({ madeIn: 'MTB3A' });
  });
});

describe('MUT-302: VAT on expenses (ADR-231)', () => {
  const STD17 = { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 };
  const patch = (h: Harness, as: Record<string, string>, id: string, version: number, body: Record<string, unknown>) =>
    h.app.request(`/v1/expenses/${id}`, json(body, { ...as, 'if-match': String(version) }, 'PATCH'));

  it('AC1: a rate stores net, VAT and gross that add up exactly, split out of the amount paid', async () => {
    const { create } = await setup();
    const res = await create({ amount: '117.00', vat: STD17 });
    expect(res.status).toBe(201);
    expect((await read(res)).vat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '100.00', vat: '17.00', gross: '117.00' });
    // Half-up, as receivables round: 0.01 at 17 % is 0.01 net and 0.00 VAT.
    expect((await read(await create({ amount: '0.01', vat: STD17 }))).vat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '0.01', vat: '0.00', gross: '0.01' });
  });

  it('formats a JOD split in its own three digits', async () => {
    const { create } = await setup();
    expect((await read(await create({ amount: '11.700', currency: 'JOD', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1600 } }))).vat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1600, net: '10.086', vat: '1.614', gross: '11.700' });
  });

  it('the other treatments store a 0 rate and 0 VAT, whatever rate was sent', async () => {
    const { create } = await setup();
    expect((await read(await create({ amount: '50.00', vat: { treatment: 'EXEMPT', rateBasisPoints: 1700 } }))).vat).toEqual({ treatment: 'EXEMPT', rateBasisPoints: 0, net: '50.00', vat: '0.00', gross: '50.00' });
  });

  it('a null vat records none', async () => {
    const { create } = await setup();
    expect((await read(await create({ vat: null }))).vat).toBeNull();
  });

  it.each([
    ['a 0 % standard rate', { treatment: 'STANDARD_RATED', rateBasisPoints: 0 }, 422, 'VAT_RATE_INVALID'],
    ['a rate over 100 %', { treatment: 'STANDARD_RATED', rateBasisPoints: 10001 }, 422, undefined],
    ['a fractional basis point', { treatment: 'STANDARD_RATED', rateBasisPoints: 17.5 }, 422, undefined],
    ['net or VAT sent by the client', { ...STD17, vatMinor: '17.00' }, 422, undefined],
  ])('refuses %s', async (_label, vat, status, reason) => {
    const { create } = await setup();
    const res = await create({ amount: '117.00', vat });
    expect(res.status).toBe(status);
    if (reason) expect((await read(res)).error.details).toMatchObject({ reason, field: 'vat.rateBasisPoints' });
  });

  it('AC2: an expense saved before VAT existed reads "No VAT recorded" in the list, on its own, and in the feed', async () => {
    const { h, a, p } = await setup();
    // Inserted the way a pre-MUT-302 row reads after the migration: all four columns null.
    const old = await h.store.expenses.create({ organizationId: a.org.id, occurredOn: '2026-10-01', amountMinor: 5000n, currency: 'ILS', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: p.userId, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, h.clock.now);
    expect((await read(await h.app.request(`/v1/expenses/${old.id}`, { headers: p.as(a.org.id) }))).vat).toBeNull();
    expect((await read(await h.app.request('/v1/expenses', { headers: p.as(a.org.id) }))).items[0].vat).toBeNull();
  });

  it('review finding 3: PATCHing the amount, then currency + amount, then the date of a no-VAT row answers 200 and keeps vat null', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const r1 = await patch(h, p.as(a.org.id), e.id, 1, { amount: '99.00' });
    expect(r1.status).toBe(200);
    expect((await read(r1)).vat).toBeNull();
    const r2 = await patch(h, p.as(a.org.id), e.id, 2, { amount: '9.990', currency: 'JOD' });
    expect(r2.status).toBe(200);
    expect((await read(r2)).vat).toBeNull();
    const r3 = await patch(h, p.as(a.org.id), e.id, 3, { occurredOn: '2026-10-06' });
    expect(r3.status).toBe(200);
    expect((await read(r3)).vat).toBeNull();
  });

  it('D4: PATCH without vat keeps the treatment and rate, and re-splits a new amount in the same write', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({ amount: '117.00', vat: STD17 }));
    const notes = await read(await patch(h, p.as(a.org.id), e.id, 1, { notes: 'kept' }));
    expect(notes.vat).toEqual(e.vat);
    const moved = await read(await patch(h, p.as(a.org.id), e.id, 2, { amount: '234.00' }));
    expect(moved.vat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '200.00', vat: '34.00', gross: '234.00' });
  });

  it('D4: PATCH vat null clears it', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({ amount: '117.00', vat: STD17 }));
    expect((await read(await patch(h, p.as(a.org.id), e.id, 1, { vat: null }))).vat).toBeNull();
  });

  it('OV10: PATCH vat alone splits the row’s amount; with amount + currency it splits the new amount in the new digits', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({ amount: '117.00' }));
    expect((await read(await patch(h, p.as(a.org.id), e.id, 1, { vat: STD17 }))).vat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '100.00', vat: '17.00', gross: '117.00' });
    const jod = await read(await patch(h, p.as(a.org.id), e.id, 2, { amount: '11.700', currency: 'JOD', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1600 } }));
    expect(jod.vat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1600, net: '10.086', vat: '1.614', gross: '11.700' });
    // And a currency move with no vat re-splits the kept rate in the new digits.
    const usd = await read(await patch(h, p.as(a.org.id), e.id, 3, { amount: '116.00', currency: 'USD' }));
    expect(usd.vat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1600, net: '100.00', vat: '16.00', gross: '116.00' });
  });

  it('D2: any profile may send vat (the UI is firm-only); a personal profile that never sends it sees no change', async () => {
    const { p, create } = await setup();
    const personal = await create({ amount: '117.00', vat: STD17 }, p.personalProfileId);
    expect(personal.status).toBe(201);
    expect((await read(personal)).vat?.vat).toBe('17.00');
    expect((await read(await create({}, p.personalProfileId))).vat).toBeNull();
  });

  it('AC4: the summary totals the gross per currency, VAT or not', async () => {
    const { h, a, p, create } = await setup();
    await create({ amount: '117.00', vat: STD17 });
    await create({ amount: '50.00' });
    const summary = await read(await h.app.request('/v1/summaries/expenses?from=2026-10-01&to=2026-10-31', { headers: p.as(a.org.id) }));
    expect(JSON.stringify(summary)).toContain('167.00');
  });
});

describe('MUT-557: the Israeli allocation number (ADR-246)', () => {
  const STD18 = { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 };
  const NUMBER = '304512876';
  const patch = (h: Harness, as: Record<string, string>, id: string, version: number, body: Record<string, unknown>) =>
    h.app.request(`/v1/expenses/${id}`, json(body, { ...as, 'if-match': String(version) }, 'PATCH'));
  /** Profile A with firm features, the profiles whose forms record VAT and the number; B stays without. */
  const firmSetup = async () => {
    const s = await setup();
    await s.h.store.organizations.setTeam(s.a.org.id, { enabled: true, ownerUserIds: [s.p.userId] }, s.h.clock.now, { actorId: null, requestId: null });
    return s;
  };

  it('stores the number, spaces and dashes dropped, and reads it back', async () => {
    const { create } = await firmSetup();
    const res = await create({ amount: '7080.00', vat: STD18, allocationNumber: '304-512 876' });
    expect(res.status).toBe(201);
    expect(await read(res)).toMatchObject({ allocationNumber: NUMBER, allocationNumberMissing: false });
  });

  it.each(['30451287', '3045128761', '30451287a'])('refuses %j with ALLOCATION_NUMBER_INVALID', async (allocationNumber) => {
    const { create } = await firmSetup();
    const res = await create({ allocationNumber });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALLOCATION_NUMBER_INVALID', field: 'allocationNumber' });
  });

  it('is flagged on any Business profile, team or not, and never on a personal one (MUT-960: books-grade fields follow the type)', async () => {
    const { b, p, create } = await firmSetup();
    expect((await read(await create({ amount: '9000.00', vat: STD18 }, b.org.id))).allocationNumberMissing).toBe(true);
    expect((await read(await create({ amount: '9000.00' }, p.personalProfileId))).allocationNumberMissing).toBe(false);
  });

  it('flags a firm\'s ILS expense with VAT at or above ₪5,000 net and no number; adding one clears the flag', async () => {
    const { h, a, p, create } = await firmSetup();
    const e = await read(await create({ amount: '5900.00', vat: STD18 }));
    expect(e).toMatchObject({ allocationNumber: null, allocationNumberMissing: true });
    const fixed = await read(await patch(h, p.as(a.org.id), e.id, 1, { allocationNumber: NUMBER }));
    expect(fixed).toMatchObject({ allocationNumber: NUMBER, allocationNumberMissing: false });
    const cleared = await read(await patch(h, p.as(a.org.id), e.id, 2, { allocationNumber: null }));
    expect(cleared).toMatchObject({ allocationNumber: null, allocationNumberMissing: true });
    // Absent keeps it.
    expect(await read(await patch(h, p.as(a.org.id), e.id, 3, { notes: 'x' }))).toMatchObject({ allocationNumber: null });
  });

  it.each([
    ['under the threshold', { amount: '5899.99', vat: STD18 }],
    ['no VAT recorded', { amount: '9000.00' }],
    ['another currency', { amount: '9000.00', currency: 'USD', vat: STD18 }],
  ])('no flag: %s', async (_label, body) => {
    const { create } = await firmSetup();
    expect((await read(await create(body))).allocationNumberMissing).toBe(false);
  });

  it('no flag before the first threshold (2024-05-05)', async () => {
    const { h, a, p } = await firmSetup();
    // Under MUT-227's floor for a new expense: written straight to the store, as an old row reads.
    const old = await h.store.expenses.create({ organizationId: a.org.id, occurredOn: '2024-05-04', amountMinor: 9_000_000n, currency: 'ILS', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: p.userId, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, netMinor: 7_627_119n, vatMinor: 1_372_881n, allocationNumber: null }, h.clock.now);
    expect((await read(await h.app.request(`/v1/expenses/${old.id}`, { headers: p.as(a.org.id) }))).allocationNumberMissing).toBe(false);
  });

  it('never on a Personal profile', async () => {
    const { p, create } = await firmSetup();
    expect((await read(await create({ amount: '9000.00' }, p.personalProfileId))).allocationNumberMissing).toBe(false);
  });

  it('the list, the expense and the entries feed carry the flag', async () => {
    const { h, a, p, create } = await firmSetup();
    const e = await read(await create({ amount: '9000.00', vat: STD18 }));
    await create({ amount: '9000.00', vat: STD18 }, p.personalProfileId);
    const list = await read(await h.app.request('/v1/expenses', { headers: p.as(a.org.id) }));
    expect(list.items.find((x: { id: string }) => x.id === e.id).allocationNumberMissing).toBe(true);
    expect((await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: p.as(a.org.id) }))).allocationNumberMissing).toBe(true);
    const feed = await read(await h.app.request('/v1/entries', { headers: p.as(a.org.id) }));
    const flags = feed.items.filter((i: { kind: string }) => i.kind === 'expense').map((i: { profileId: string; expense: { allocationNumberMissing: boolean } }) => [i.profileId === a.org.id, i.expense.allocationNumberMissing]);
    expect(flags).toEqual(expect.arrayContaining([[true, true], [false, false]]));
  });
});

describe('DELETE /v1/expenses/{id}', () => {
  it('soft-deletes once, keeps READY receipts in the library, removes unfinished uploads, answers 204 again and 404 for an unknown id', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const receipt = await uploadReceipt(h, p.as(a.org.id), e.id);
    const pending = await read(await h.app.request(`/v1/expenses/${e.id}/receipts`, json({ filename: 'half.pdf', mimeType: 'application/pdf', sizeBytes: 10 }, p.as(a.org.id))));
    const pendingKey = new URL(pending.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
    const del = () => h.app.request(`/v1/expenses/${e.id}`, { method: 'DELETE', headers: p.as(a.org.id) });
    expect((await del()).status).toBe(204);
    expect((await h.app.request(`/v1/expenses/${e.id}`, { headers: p.as(a.org.id) })).status).toBe(404);
    expect((await read(await h.app.request('/v1/expenses', { headers: p.as(a.org.id) }))).items).toEqual([]);
    // MUT-255: the READY receipt and its file stay, back under To review; the unfinished upload goes.
    expect(h.storage.objects.has(receipt.storageKey)).toBe(true);
    expect(h.storage.removed).toEqual([pendingKey]);
    const kept = await h.store.expenseReceipts.getById(a.org.id, receipt.id);
    expect(kept).toMatchObject({ expenseId: null, filingStatus: 'TO_REVIEW', status: 'READY' });
    expect(await h.store.expenseReceipts.getById(a.org.id, pending.receipt.id)).toBeNull();
    expect((await del()).status).toBe(204);
    const deletions = (await h.store.audit.list(a.org.id, { action: 'expense.deleted' }, { limit: 10, cursor: null })).items;
    expect(deletions).toHaveLength(1);
    expect((await h.app.request('/v1/expenses/00000000-0000-4000-8000-0000000000dd', { method: 'DELETE', headers: p.as(a.org.id) })).status).toBe(404);
  });

  it('with the receipts library off (RECEIPTS_LIBRARY unset), takes every receipt and its file with the expense, as before MUT-255', async () => {
    const { h, a, p, create } = await setup({ receiptsLibrary: false });
    const e = await read(await create({}));
    const receipt = await uploadReceipt(h, p.as(a.org.id), e.id);
    expect((await h.app.request(`/v1/expenses/${e.id}`, { method: 'DELETE', headers: p.as(a.org.id) })).status).toBe(204);
    expect(h.storage.removed).toEqual([receipt.storageKey]);
    expect(await h.store.expenseReceipts.getById(a.org.id, receipt.id)).toBeNull();
  });
});

describe('GET /v1/expenses', () => {
  it('pages newest first and filters, on a firm with no Malafat link the same as a Malafat-fed one', async () => {
    const { h, b, p, create } = await setup();
    for (const d of ['2026-10-01', '2026-10-09', '2026-10-04']) await create({ occurredOn: d }, b.org.id);
    await create({ occurredOn: '2026-10-06', currency: 'USD', customerId: b.customer.id }, b.org.id);
    const dates: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Loose = await read(await h.app.request(`/v1/expenses?limit=2${cursor ? `&cursor=${cursor}` : ''}`, { headers: p.as(b.org.id) }));
      dates.push(...page.items.map((x: Loose) => x.occurredOn));
      cursor = page.nextCursor;
    } while (cursor);
    expect(dates).toEqual(['2026-10-09', '2026-10-06', '2026-10-04', '2026-10-01']);
    const q = async (query: string) => (await read(await h.app.request(`/v1/expenses?${query}`, { headers: p.as(b.org.id) }))).items.map((x: Loose) => x.occurredOn);
    expect(await q('from=2026-10-04&to=2026-10-06')).toEqual(['2026-10-06', '2026-10-04']);
    expect(await q('currency=USD')).toEqual(['2026-10-06']);
    expect(await q(`customerId=${b.customer.id}`)).toEqual(['2026-10-06']);
    expect(await q('linked=none')).toEqual(['2026-10-09', '2026-10-04', '2026-10-01']);
  });

  it('MUT-91: anchor starts the page at that expense, inclusive; nextCursor continues older; filters still apply', async () => {
    const { h, b, p, create } = await setup();
    const made: Loose[] = [];
    for (const d of ['2026-10-09', '2026-10-06', '2026-10-04', '2026-10-01']) made.push(await read(await create({ occurredOn: d }, b.org.id)));
    const anchor = made[1]; // 2026-10-06
    const page: Loose = await read(await h.app.request(`/v1/expenses?limit=2&anchor=${anchor.id}`, { headers: p.as(b.org.id) }));
    expect(page.items.map((x: Loose) => x.occurredOn)).toEqual(['2026-10-06', '2026-10-04']);
    expect(page.items[0].id).toBe(anchor.id);
    const rest: Loose = await read(await h.app.request(`/v1/expenses?limit=2&cursor=${page.nextCursor}`, { headers: p.as(b.org.id) }));
    expect(rest.items.map((x: Loose) => x.occurredOn)).toEqual(['2026-10-01']);
    const filtered: Loose = await read(await h.app.request(`/v1/expenses?anchor=${anchor.id}&from=2026-10-05`, { headers: p.as(b.org.id) }));
    expect(filtered.items.map((x: Loose) => x.occurredOn)).toEqual(['2026-10-06']);
  });

  it('MUT-91: anchor refuses a cursor alongside it, and 404s an unknown, deleted or other-profile expense', async () => {
    const { h, a, b, p, create } = await setup();
    const mine = await read(await create({}, b.org.id));
    const theirs = await read(await create({}, a.org.id));
    const both = await h.app.request(`/v1/expenses?anchor=${mine.id}&cursor=abc`, { headers: p.as(b.org.id) });
    expect(both.status).toBe(422);
    const bothBody = await read(both);
    expect(bothBody.error.code).toBe('VALIDATION_FAILED');
    expect(bothBody.error.details.field).toBe('anchor');
    const unknown = await h.app.request('/v1/expenses?anchor=00000000-0000-4000-8000-0000000000ee', { headers: p.as(b.org.id) });
    expect(unknown.status).toBe(404);
    const unknownBody = await read(unknown);
    expect(unknownBody.error.code).toBe('NOT_FOUND');
    // Not the 'profile gone' 404: a client can tell a stale anchor apart and drop it.
    expect(unknownBody.error.details).toMatchObject({ field: 'anchor', reason: 'ANCHOR_NOT_FOUND' });
    expect((await h.app.request(`/v1/expenses?anchor=${theirs.id}`, { headers: p.as(b.org.id) })).status).toBe(404);
    const gone = await read(await create({ occurredOn: '2026-10-02' }, b.org.id));
    await h.app.request(`/v1/expenses/${gone.id}`, { method: 'DELETE', headers: p.as(b.org.id) });
    expect((await h.app.request(`/v1/expenses?anchor=${gone.id}`, { headers: p.as(b.org.id) })).status).toBe(404);
    expect((await h.app.request('/v1/expenses?anchor=not-a-uuid', { headers: p.as(b.org.id) })).status).toBe(422);
  });
});

async function uploadReceipt(h: Harness, headers: Record<string, string>, expenseId: string, file = { filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: 2048 }) {
  const started = await h.app.request(`/v1/expenses/${expenseId}/receipts`, json(file, headers));
  expect(started.status).toBe(201);
  const body = await read(started);
  const storageKey = new URL(body.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
  h.storage.put(storageKey, { sizeBytes: file.sizeBytes, contentType: file.mimeType });
  const done = await h.app.request(`/v1/expenses/${expenseId}/receipts/${body.receipt.id}/complete`, { method: 'POST', headers });
  expect(done.status).toBe(200);
  return { ...(await read(done)), storageKey };
}

describe('expense receipts', () => {
  it('uploads through the existing bucket and TTL, lists on the detail, downloads, deletes', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const receipt = await uploadReceipt(h, p.as(a.org.id), e.id);
    expect(receipt.storageKey).toBe(`org/${a.org.id}/expense-receipts/${receipt.id}`);
    expect(receipt).toMatchObject({ status: 'READY', expenseId: e.id, filename: 'receipt.pdf', uploadedByUserId: p.userId });
    const detail = await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: p.as(a.org.id) }));
    expect(detail.receipts.map((r: Loose) => r.id)).toEqual([receipt.id]);
    await scanAll(h.store, h.storage);
    const download = await read(await h.app.request(`/v1/expenses/${e.id}/receipts/${receipt.id}/download`, { headers: p.as(a.org.id) }));
    expect(new Date(download.expiresAt).getTime() - h.clock.now.getTime()).toBe(TTL * 1000);
    expect(download).toMatchObject({ filename: 'receipt.pdf', mimeType: 'application/pdf' });
    expect((await h.app.request(`/v1/expenses/${e.id}/receipts/${receipt.id}`, { method: 'DELETE', headers: p.as(a.org.id) })).status).toBe(204);
    expect(h.storage.removed).toContain(receipt.storageKey);
    expect((await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: p.as(a.org.id) }))).receipts).toEqual([]);
  });

  it('MUT-818: starting an upload on an expense has the library\'s per-person budget: 429 with Retry-After, the Idempotency-Key left free', async () => {
    const { h, a, p, create } = await setup({ uploadsPerMinute: 2 });
    const e = await read(await create({}));
    const file = { filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10 };
    for (let i = 0; i < 2; i++) expect((await h.app.request(`/v1/expenses/${e.id}/receipts`, json(file, { ...p.as(a.org.id), ...idem() }))).status).toBe(201);
    const key = idem();
    const limited = await h.app.request(`/v1/expenses/${e.id}/receipts`, json(file, { ...p.as(a.org.id), ...key }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect((await read(limited)).error.code).toBe('RATE_LIMITED');
    // Nothing was written, so after the window the same key goes through (not a replay of the 429).
    h.clock.now = new Date(h.clock.now.getTime() + 61_000);
    const retried = await h.app.request(`/v1/expenses/${e.id}/receipts`, json(file, { ...p.as(a.org.id), ...key }));
    expect(retried.status).toBe(201);
    expect(retried.headers.get('idempotent-replayed')).toBeNull();
  });

  it('MUT-818: a profile already holding the pending cap gets 429 TOO_MANY_PENDING_UPLOADS on an expense too, and nothing is written', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const file = { filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10 };
    for (let i = 0; i < MAX_PENDING_LIBRARY_UPLOADS; i++) {
      await h.store.expenseReceipts.create({ organizationId: a.org.id, expenseId: null, filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-10-20', uploadedByUserId: p.userId, requestId: null }, h.clock.now);
    }
    const refused = await h.app.request(`/v1/expenses/${e.id}/receipts`, json(file, { ...p.as(a.org.id), ...idem() }));
    expect(refused.status).toBe(429);
    expect((await read(refused)).error.details.reason).toBe('TOO_MANY_PENDING_UPLOADS');
    expect((await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: p.as(a.org.id) }))).receipts).toEqual([]);
  });

  it('refuses completing before the bytes arrive, or with different bytes', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const started = await read(await h.app.request(`/v1/expenses/${e.id}/receipts`, json({ filename: 'r.png', mimeType: 'image/png', sizeBytes: 100 }, p.as(a.org.id))));
    const complete = () => h.app.request(`/v1/expenses/${e.id}/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: p.as(a.org.id) });
    expect((await read(await complete())).error.details.reason).toBe('UPLOAD_INCOMPLETE');
    h.storage.put(`org/${a.org.id}/expense-receipts/${started.receipt.id}`, { sizeBytes: 99, contentType: 'image/png' });
    expect((await read(await complete())).error.details.reason).toBe('UPLOAD_MISMATCH');
  });

  it.each([
    [{ filename: 'r.txt', mimeType: 'text/plain', sizeBytes: 10 }, 422],
    [{ filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10 * 1024 * 1024 + 1 }, 422],
  ])('refuses a file the M6 rules refuse (%o)', async (file, status) => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    expect((await h.app.request(`/v1/expenses/${e.id}/receipts`, json(file, p.as(a.org.id)))).status).toBe(status);
  });

  it('holds at most ten receipts per expense', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    for (let i = 0; i < 10; i++) await uploadReceipt(h, p.as(a.org.id), e.id);
    const eleventh = await h.app.request(`/v1/expenses/${e.id}/receipts`, json({ filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10 }, p.as(a.org.id)));
    expect((await read(eleventh)).error.details.reason).toBe('TOO_MANY_RECEIPTS');
  });

  it('refuses at completion a receipt that would be the eleventh, though its upload started with room (MUT-397)', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    for (let i = 0; i < 9; i++) await uploadReceipt(h, p.as(a.org.id), e.id);
    const start = async () => read(await h.app.request(`/v1/expenses/${e.id}/receipts`, json({ filename: 'r.png', mimeType: 'image/png', sizeBytes: 10 }, p.as(a.org.id))));
    const [first, second] = [await start(), await start()];
    const complete = async (id: string) => {
      h.storage.put(`org/${a.org.id}/expense-receipts/${id}`, { sizeBytes: 10, contentType: 'image/png' });
      return h.app.request(`/v1/expenses/${e.id}/receipts/${id}/complete`, { method: 'POST', headers: p.as(a.org.id) });
    };
    expect((await complete(first.receipt.id)).status).toBe(200);
    const refused = await complete(second.receipt.id);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.reason).toBe('TOO_MANY_RECEIPTS');
    // Idempotent once READY, also at the cap.
    expect((await complete(first.receipt.id)).status).toBe(200);
  });

  it('answers 404 when the expense was deleted between the upload start and the completion (MUT-397)', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    const started = await read(await h.app.request(`/v1/expenses/${e.id}/receipts`, json({ filename: 'r.png', mimeType: 'image/png', sizeBytes: 10 }, p.as(a.org.id))));
    h.storage.put(`org/${a.org.id}/expense-receipts/${started.receipt.id}`, { sizeBytes: 10, contentType: 'image/png' });
    expect((await h.app.request(`/v1/expenses/${e.id}`, { method: 'DELETE', headers: p.as(a.org.id) })).status).toBeLessThan(300);
    expect((await h.app.request(`/v1/expenses/${e.id}/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: p.as(a.org.id) })).status).toBe(404);
  });

  it('answers 503 when the deployment has no bucket', async () => {
    const { h, a, p, create } = await setup({ bucket: false });
    const e = await read(await create({}));
    const res = await h.app.request(`/v1/expenses/${e.id}/receipts`, json({ filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10 }, p.as(a.org.id)));
    expect(res.status).toBe(503);
    expect((await read(res)).error.code).toBe('ATTACHMENTS_NOT_CONFIGURED');
  });
});

describe('expense categories', () => {
  it('seeds the law-firm preset on a Malafat-fed profile, in Arabic for an Arabic user, once, as SYSTEM', async () => {
    const { h, a, p } = await setup({ locale: 'ar' });
    const list = () => h.app.request('/v1/expense-categories', { headers: p.as(a.org.id) });
    const first = await read(await list());
    expect(first.items.map((c: Loose) => c.name)).toEqual(LAW_FIRM_PRESET.map((c) => c.nameAr));
    expect(first.items[0]).toEqual({ id: expect.any(String), name: LAW_FIRM_PRESET[0]!.nameAr, presetKey: LAW_FIRM_PRESET[0]!.key, otherNames: [LAW_FIRM_PRESET[0]!.name, LAW_FIRM_PRESET[0]!.nameHe], color: LAW_FIRM_PRESET[0]!.color, archived: false, group: { key: 'workplace', order: 1, name: 'مكان العمل' }, icon: 'workplace', expenseCount: 0, version: 1, createdAt: expect.any(String), updatedAt: expect.any(String) });
    await list();
    const seeded = (await h.store.audit.list(a.org.id, { action: 'expense_category.seeded' }, { limit: 10, cursor: null })).items;
    expect(seeded).toHaveLength(1);
    expect(seeded[0]).toMatchObject({ actorType: 'SYSTEM', actorId: null, metadata: { preset: 'lawFirm', count: LAW_FIRM_PRESET.length } });
  });

  it('keeps the general preset on a firm with no Malafat link', async () => {
    const { h, b, p } = await setup();
    const items = (await read(await h.app.request('/v1/expense-categories', { headers: p.as(b.org.id) }))).items;
    expect(items.map((c: Loose) => c.name)).toEqual(GENERAL_PRESET.map((c) => c.name));
    const seeded = (await h.store.audit.list(b.org.id, { action: 'expense_category.seeded' }, { limit: 10, cursor: null })).items;
    expect(seeded[0]).toMatchObject({ metadata: { preset: 'general', count: GENERAL_PRESET.length } });
  });

  // MAL-1118: a person's own profile (MUT-120) seeds the personal preset, in their language.
  for (const locale of ['en', 'ar'] as const) {
    it(`seeds the personal preset on a personal profile, in ${locale === 'en' ? 'English' : 'Arabic'}, once, as SYSTEM`, async () => {
      const { h, p } = await setup({ locale });
      const list = () => h.app.request('/v1/expense-categories', { headers: p.as(p.personalProfileId) });
      const first = await read(await list());
      expect(first.items.map((c: Loose) => ({ name: c.name, color: c.color }))).toEqual(PERSONAL_PRESET.map((c) => ({ name: locale === 'ar' ? c.nameAr : c.name, color: c.color })));
      await list();
      const seeded = (await h.store.audit.list(p.personalProfileId, { action: 'expense_category.seeded' }, { limit: 10, cursor: null })).items;
      expect(seeded).toHaveLength(1);
      expect(seeded[0]).toMatchObject({ actorType: 'SYSTEM', actorId: null, metadata: { preset: 'personal', count: PERSONAL_PRESET.length, locale } });
    });
  }

  it('creates, refuses a duplicate in any case, renames, recolours and archives', async () => {
    const { h, a, p } = await setup();
    await h.app.request('/v1/expense-categories', { headers: p.as(a.org.id) });
    const created = await h.app.request('/v1/expense-categories', json({ name: 'Notary', color: '#123abc' }, { ...p.as(a.org.id), ...idem() }));
    expect(created.status).toBe(201);
    const cat = await read(created);
    const dup = await h.app.request('/v1/expense-categories', json({ name: '  notary ' }, { ...p.as(a.org.id), ...idem() }));
    expect(dup.status).toBe(409);
    expect((await read(dup)).error.details.reason).toBe('CATEGORY_NAME_TAKEN');
    const patched = await read(await h.app.request(`/v1/expense-categories/${cat.id}`, json({ name: 'Notary fees', color: null, archived: true }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH')));
    expect(patched).toMatchObject({ name: 'Notary fees', color: null, archived: true, version: 2 });
    const visible = (await read(await h.app.request('/v1/expense-categories', { headers: p.as(a.org.id) }))).items.map((c: Loose) => c.id);
    expect(visible).not.toContain(cat.id);
    const all = (await read(await h.app.request('/v1/expense-categories?includeArchived=true', { headers: p.as(a.org.id) }))).items.map((c: Loose) => c.id);
    expect(all).toContain(cat.id);
  });
});

describe('expense category names follow the viewer’s language (MUT-464)', () => {
  // The test clock is fixed, so rows share createdAt and list order falls to random ids: find rows by key, never position.
  const names = async (h: Harness, headers: Record<string, string>) => {
    const res = await h.app.request('/v1/expense-categories', { headers });
    return { res, items: (await read(res)).items as Loose[] };
  };

  it('shows an Arabic-seeded list in English to an English request, and in the account language without a header', async () => {
    const { h, b, p } = await setup({ locale: 'ar' });
    const arabic = await names(h, p.as(b.org.id));
    expect(arabic.items.map((c) => c.name)).toEqual(GENERAL_PRESET.map((c) => c.nameAr));
    expect(arabic.res.headers.get('content-language')).toBe('ar');
    const english = await names(h, p.as(b.org.id, { 'accept-language': 'en' }));
    expect(english.items.map((c) => c.name)).toEqual(GENERAL_PRESET.map((c) => c.name));
    expect(english.items.map((c) => c.presetKey)).toEqual(GENERAL_PRESET.map((c) => c.key));
    expect(english.items.map((c) => c.id)).toEqual(arabic.items.map((c) => c.id));
    expect(english.res.headers.get('content-language')).toBe('en');
    expect(english.res.headers.get('vary')).toMatch(/accept-language/i);
  });

  it('reads the first Arabic, English or Hebrew tag by quality and ignores the rest (MUT-684)', async () => {
    const { h, b, p } = await setup({ locale: 'ar' });
    await names(h, p.as(b.org.id));
    expect((await names(h, p.as(b.org.id, { 'accept-language': 'fr' }))).res.headers.get('content-language')).toBe('ar');
    expect((await names(h, p.as(b.org.id, { 'accept-language': 'he-IL,he;q=0.9,en-US;q=0.8,ar;q=0.5' }))).res.headers.get('content-language')).toBe('he');
    expect((await names(h, p.as(b.org.id, { 'accept-language': 'iw' }))).res.headers.get('content-language')).toBe('he');
    expect((await names(h, p.as(b.org.id, { 'accept-language': 'fr,en;q=0.5,he;q=0.4' }))).res.headers.get('content-language')).toBe('en');
    expect((await names(h, p.as(b.org.id, { 'accept-language': 'en;q=0.4, ar-PS;q=0.9' }))).res.headers.get('content-language')).toBe('ar');
  });

  it('names an Arabic-seeded list in Hebrew to a Hebrew request, and Hebrew-seeded names resolve to their key (MUT-684)', async () => {
    const { h, b, p } = await setup({ locale: 'ar' });
    const hebrew = await names(h, p.as(b.org.id, { 'accept-language': 'he-IL' }));
    expect(hebrew.items.map((c) => c.name)).toEqual(GENERAL_PRESET.map((c) => c.nameHe));
    expect(hebrew.items.map((c) => c.presetKey)).toEqual(GENERAL_PRESET.map((c) => c.key));
    expect(hebrew.res.headers.get('content-language')).toBe('he');
  });

  it('shows typed and renamed categories exactly as typed in both languages', async () => {
    const { h, b, p } = await setup({ locale: 'ar' });
    const rent = (await names(h, p.as(b.org.id))).items.find((c) => c.presetKey === 'office_rent');
    await h.app.request('/v1/expense-categories', json({ name: 'Coffee' }, { ...p.as(b.org.id), ...idem() }));
    const renamed = await read(await h.app.request(`/v1/expense-categories/${rent.id}`, json({ name: 'Studio rent' }, { ...p.as(b.org.id, { 'accept-language': 'ar' }), 'if-match': '1' }, 'PATCH')));
    expect(renamed).toMatchObject({ name: 'Studio rent', presetKey: null });
    for (const lang of ['ar', 'en']) {
      const items = (await names(h, p.as(b.org.id, { 'accept-language': lang }))).items;
      expect(items.find((c) => c.id === rent.id)).toMatchObject({ name: 'Studio rent', presetKey: null });
      expect(items.find((c) => c.name === 'Coffee')).toMatchObject({ presetKey: null });
    }
  });

  it('answers a create or change in the request language', async () => {
    const { h, b, p } = await setup({ locale: 'ar' });
    const rent = (await names(h, p.as(b.org.id))).items.find((c) => c.presetKey === 'office_rent');
    const recoloured = await read(await h.app.request(`/v1/expense-categories/${rent.id}`, json({ color: '#123abc' }, { ...p.as(b.org.id, { 'accept-language': 'en' }), 'if-match': '1' }, 'PATCH')));
    expect(recoloured).toMatchObject({ name: 'Office Rent', presetKey: 'office_rent', color: '#123abc' });
  });

  it('refuses a new or renamed category that is a seeded one in the other language', async () => {
    const { h, b, p } = await setup({ locale: 'ar' });
    await names(h, p.as(b.org.id));
    const add = await h.app.request('/v1/expense-categories', json({ name: 'office rent' }, { ...p.as(b.org.id, { 'accept-language': 'en' }), ...idem() }));
    expect(add.status).toBe(409);
    expect((await read(add)).error.details.reason).toBe('CATEGORY_NAME_TAKEN');
    const coffee = await read(await h.app.request('/v1/expense-categories', json({ name: 'Coffee' }, { ...p.as(b.org.id), ...idem() })));
    const rename = await h.app.request(`/v1/expense-categories/${coffee.id}`, json({ name: 'Other' }, { ...p.as(b.org.id), 'if-match': '1' }, 'PATCH'));
    expect(rename.status).toBe(409);
    // A seeded category may take its own other-language name: it is still the same entry.
    const rent = (await names(h, p.as(b.org.id))).items.find((c) => c.presetKey === 'office_rent');
    expect((await h.app.request(`/v1/expense-categories/${rent.id}`, json({ name: 'Office Rent' }, { ...p.as(b.org.id), 'if-match': '1' }, 'PATCH'))).status).toBe(200);
  });
});

describe('GET /v1/summaries/expenses', () => {
  it('defaults to this month in the organization’s timezone and reports each currency on its own', async () => {
    const { h, a, p, create } = await setup();
    const cats = (await read(await h.app.request('/v1/expense-categories', { headers: p.as(a.org.id) }))).items;
    await create({ occurredOn: '2026-10-01', amount: '100.00', categoryId: cats[0].id, customerId: a.customer.id });
    await create({ occurredOn: '2026-10-31', amount: '50.00' });
    await create({ occurredOn: '2026-10-15', amount: '20.00', currency: 'USD' });
    await create({ occurredOn: '2026-09-30', amount: '999.00' });
    const gone = await read(await create({ occurredOn: '2026-10-02', amount: '500.00' }));
    await h.app.request(`/v1/expenses/${gone.id}`, { method: 'DELETE', headers: p.as(a.org.id) });

    const summary = await read(await h.app.request('/v1/summaries/expenses', { headers: p.as(a.org.id) }));
    expect(summary).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
      currencies: [
        {
          currency: 'ILS',
          total: '150.00',
          count: 2,
          byCategory: [
            { categoryId: cats[0].id, total: '100.00', count: 1 },
            { categoryId: null, total: '50.00', count: 1 },
          ],
          byCustomer: [
            { customerId: a.customer.id, total: '100.00', count: 1 },
            { customerId: null, total: '50.00', count: 1 },
          ],
        },
        { currency: 'USD', total: '20.00', count: 1, byCategory: [{ categoryId: null, total: '20.00', count: 1 }], byCustomer: [{ customerId: null, total: '20.00', count: 1 }] },
      ],
    });
  });

  it('takes an inclusive range and refuses an inverted one', async () => {
    const { h, a, p, create } = await setup();
    await create({ occurredOn: '2026-09-30', amount: '1.00' });
    await create({ occurredOn: '2026-10-01', amount: '2.00' });
    const ranged = await read(await h.app.request('/v1/summaries/expenses?from=2026-09-30&to=2026-09-30', { headers: p.as(a.org.id) }));
    expect(ranged.currencies.map((c: Loose) => c.total)).toEqual(['1.00']);
    const inverted = await h.app.request('/v1/summaries/expenses?from=2026-10-02&to=2026-10-01', { headers: p.as(a.org.id) });
    expect((await read(inverted)).error.details.reason).toBe('END_BEFORE_START');
  });
});

describe('audit', () => {
  it('records the person as USER on every expense, receipt and category write', async () => {
    const { h, a, p, create } = await setup();
    const e = await read(await create({}));
    await h.app.request(`/v1/expenses/${e.id}`, json({ notes: 'n' }, { ...p.as(a.org.id), 'if-match': '1' }, 'PATCH'));
    const r = await uploadReceipt(h, p.as(a.org.id), e.id);
    await h.app.request(`/v1/expenses/${e.id}/receipts/${r.id}`, { method: 'DELETE', headers: p.as(a.org.id) });
    await h.app.request('/v1/expense-categories', json({ name: 'Couriers' }, { ...p.as(a.org.id), ...idem() }));
    await h.app.request(`/v1/expenses/${e.id}`, { method: 'DELETE', headers: p.as(a.org.id) });
    const rows = (await h.store.audit.list(a.org.id, {}, { limit: 200, cursor: null })).items.filter((x) => x.entityType.startsWith('expense'));
    // Same-millisecond audit rows have no defined order (TD-040), so compare as a set.
    expect(rows.filter((x) => x.actorType === 'USER').map((x) => x.action).sort()).toEqual(
      ['expense.created', 'expense.updated', 'expense_receipt.added', 'expense_receipt.deleted', 'expense_category.created', 'expense.deleted'].sort(),
    );
    for (const x of rows.filter((x) => x.actorType === 'USER')) expect(x.actorId).toBe(p.userId);
  });
});
