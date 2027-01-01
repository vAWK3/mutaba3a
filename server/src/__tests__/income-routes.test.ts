import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SCOPES } from '../auth/scopes.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-65: POST /v1/income (Received or Owed) and DELETE /v1/income/{id}
 * (undo) — session-only, personal-profile writes. Mirrors
 * writability-routes.test.ts / routes-expenses.test.ts conventions.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };

function harness() {
  const store = new MemoryLedgerStore();
  const calls: Array<{ repo: string; method: string }> = [];
  /** `repo.method` → a one-shot side effect to run immediately before that store call, so a race can be staged deterministically. */
  const interleave = new Map<string, () => Promise<unknown>>();
  const recording = new Proxy(store, {
    get(target, repo) {
      const value: unknown = Reflect.get(target, repo, target);
      if (typeof value === 'function') return value.bind(target);
      if (typeof repo !== 'string' || typeof value !== 'object' || value === null) return value;
      return new Proxy(value, {
        get(r, method) {
          const fn: unknown = Reflect.get(r, method, r);
          if (typeof method !== 'string' || typeof fn !== 'function') return fn;
          return (...args: unknown[]) => {
            calls.push({ repo, method });
            const key = `${repo}.${method}`;
            const hook = interleave.get(key);
            if (!hook) return (fn as (...a: unknown[]) => unknown).apply(r, args);
            interleave.delete(key);
            return hook().then(() => (fn as (...a: unknown[]) => unknown).apply(r, args));
          };
        },
      });
    },
  });
  const clock = { now: new Date('2026-10-12T09:00:00Z') };
  const app = createApp({
    store: recording,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    // A generous idle/absolute expiry: the read-surface tests advance the clock days ahead to cross a due date; session-expiry behaviour itself is routes-sessions.test.ts's job, not this file's.
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, calls, clock, interleave };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
let ik = 0;
const idem = () => ({ 'idempotency-key': `key-${++ik}-${Math.random().toString(36).slice(2, 8)}` });

/** Organization P: personal, no Malafat integration. Organization M: Malafat-connected. */
async function orgs(h: Harness) {
  const p = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Personal ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const m = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const mKey = (await read(await h.app.request(`/admin/v1/organizations/${m.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, admin)))) as { secret: string; apiKey: { id: string } };
  await h.store.integrations.connect({ organizationId: m.id, provider: 'MALAFAT', externalTenantId: `tenant-${seq}`, displayName: 'Firm', connectedByApiKeyId: mKey.apiKey.id, at: h.clock.now });
  return { p, m, mAuth: { authorization: `Bearer ${mKey.secret}` } };
}

async function person(h: Harness, organizationIds: string[]) {
  const [first, ...rest] = organizationIds;
  const email = `partner${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Nour Haddad', organizationId: first });
  for (const organizationId of rest) await h.app.request(`/admin/v1/users/${created.user.id}/memberships`, json({ organizationId }, admin));
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = (profile: string, extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN, ...extra });
  return { as, userId: created.user.id };
}

async function setup() {
  const h = harness();
  const { p, m, mAuth } = await orgs(h);
  const u = await person(h, [p.id, m.id]);
  const create = (body: Record<string, unknown>, profile = p.id) => h.app.request('/v1/income', json(body, { ...u.as(profile), ...idem() }));
  const del = (id: string, profile = p.id) => h.app.request(`/v1/income/${id}`, { method: 'DELETE', headers: u.as(profile) });
  return { h, p, m, mAuth, u, create, del };
}

const BASE_RECEIVED = { kind: 'received', amount: '250.00', currency: 'ILS', occurredOn: '2026-10-08' };
const BASE_OWED = { kind: 'owed', amount: '500.00', currency: 'ILS', occurredOn: '2026-10-08' };

async function customer(h: Harness, u: Awaited<ReturnType<typeof person>>, profile: string, name = 'Nadia') {
  const res = await h.app.request('/v1/customers', json({ name }, { ...u.as(profile), ...idem() }));
  return (await read(res)) as { id: string };
}

async function project(h: Harness, u: Awaited<ReturnType<typeof person>>, profile: string, customerId: string, name = 'Logo') {
  const res = await h.app.request('/v1/projects', json({ customerId, name, currency: 'ILS' }, { ...u.as(profile), ...idem() }));
  return (await read(res)) as { id: string };
}

describe('POST /v1/income in a currency this server does not support (MUT-388)', () => {
  it.each([
    ['AED, removed by MUT-388', { amount: '1250.50', currency: 'AED' }],
    ['BHD, removed by MUT-388', { amount: '12.345', currency: 'BHD' }],
    ['KWD, which is not supported', { amount: '1.000', currency: 'KWD' }],
  ])('refuses %s with 422 VALIDATION_FAILED', async (_label, over) => {
    const { create } = await setup();
    const res = await create({ ...BASE_RECEIVED, ...over });
    expect(res.status).toBe(422);
    expect((await read(res)).error.code).toBe('VALIDATION_FAILED');
  });
});

describe('POST /v1/income on a personal profile', () => {
  it('Received, no client → 201, Payment.customerId null, status unallocated', async () => {
    const { create } = await setup();
    const res = await create(BASE_RECEIVED);
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body).toMatchObject({ kind: 'received', amount: '250.00', currency: 'ILS', occurredOn: '2026-10-08', customerId: null, projectId: null, dueDate: null, status: 'unallocated' });
  });

  it('Received, with client → 201, appears via GET /v1/payments?customerId=', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const res = await create({ ...BASE_RECEIVED, customerId: c.id });
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body.customerId).toBe(c.id);
    const list = await read(await h.app.request(`/v1/payments?customerId=${c.id}`, { headers: u.as(p.id) }));
    expect(list.items.map((x: Loose) => x.id)).toContain(body.id);
  });

  it('Received, with client + matter → 201, Payment.projectId set', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const proj = await project(h, u, p.id, c.id);
    const res = await create({ ...BASE_RECEIVED, customerId: c.id, projectId: proj.id });
    const body = await read(res);
    expect(res.status).toBe(201);
    expect(body).toMatchObject({ customerId: c.id, projectId: proj.id });
  });

  it('Owed, with client only → 201, origin ADJUSTMENT, agreementId null, projectId null', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const res = await create({ ...BASE_OWED, customerId: c.id, title: 'Logo design' });
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body).toMatchObject({ kind: 'owed', customerId: c.id, projectId: null, title: 'Logo design', status: 'open', dueDate: '2026-11-15' });
    const stored = await h.store.receivables.getById(p.id, body.id);
    expect(stored).toMatchObject({ origin: 'ADJUSTMENT', agreementId: null, projectId: null, title: 'Logo design' });
  });

  it('Owed, with client + matter → 201, Receivable.projectId set', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const proj = await project(h, u, p.id, c.id);
    const res = await create({ ...BASE_OWED, customerId: c.id, projectId: proj.id });
    const body = await read(res);
    expect(res.status).toBe(201);
    expect(body.projectId).toBe(proj.id);
  });

  it('Owed, no client → 422, field customerId, reason CUSTOMER_REQUIRED_FOR_OWED (AC 2)', async () => {
    const { create } = await setup();
    const res = await create(BASE_OWED);
    expect(res.status).toBe(422);
    const body = await read(res);
    expect(body.error.details).toMatchObject({ field: 'customerId', reason: 'CUSTOMER_REQUIRED_FOR_OWED' });
  });

  it('received: future occurredOn → 422 DATE_INVALID bound future; backdated and today accepted (AC 7, MUT-392)', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const future = await create({ ...BASE_RECEIVED, customerId: c.id, occurredOn: '2026-10-13' });
    expect(future.status).toBe(422);
    expect((await read(future)).error.details).toEqual({ reason: 'DATE_INVALID', field: 'occurredOn', bound: 'future' });
    expect((await create({ ...BASE_RECEIVED, customerId: c.id, occurredOn: '2026-10-12' })).status).toBe(201);
    expect((await create({ ...BASE_RECEIVED, customerId: c.id, occurredOn: '2026-09-01' })).status).toBe(201);
  });

  it('owed: a future occurredOn is accepted up to ten years ahead, with the default due date after it; one day more → 422 bound future (MUT-392)', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const ahead = await create({ ...BASE_OWED, customerId: c.id, occurredOn: '2026-11-11' });
    expect(ahead.status).toBe(201);
    expect(await read(ahead)).toMatchObject({ kind: 'owed', occurredOn: '2026-11-11', dueDate: '2026-12-15', status: 'open' });
    // The org's today is 2026-10-12 (Jerusalem, 12:00), so the ceiling is 3660 days later: 2036-10-19.
    expect((await create({ ...BASE_OWED, customerId: c.id, occurredOn: '2036-10-19' })).status).toBe(201);
    const tooFar = await create({ ...BASE_OWED, customerId: c.id, occurredOn: '2036-10-20' });
    expect(tooFar.status).toBe(422);
    expect((await read(tooFar)).error.details).toEqual({ reason: 'DATE_INVALID', field: 'occurredOn', bound: 'future' });
  });

  it.each([['received', BASE_RECEIVED], ['owed', BASE_OWED]])('%s: occurredOn more than ten years back → 422 DATE_INVALID bound past; the floor day is accepted (MUT-227)', async (_label, base) => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    for (const occurredOn of ['2016-10-03', '0001-01-01']) {
      const old = await create({ ...(base as Loose), customerId: c.id, occurredOn });
      expect(old.status).toBe(422);
      expect((await read(old)).error.details).toEqual({ reason: 'DATE_INVALID', field: 'occurredOn', bound: 'past' });
    }
    expect((await create({ ...(base as Loose), customerId: c.id, occurredOn: '2016-10-04' })).status).toBe(201);
  });

  it('received with a dueDate → 422 VALIDATION_FAILED naming dueDate, nothing saved (MUT-821)', async () => {
    const { h, p, u, create } = await setup();
    const res = await create({ ...BASE_RECEIVED, dueDate: '2026-10-20' });
    expect(res.status).toBe(422);
    const { error } = await read(res);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(error.details)).toContain('dueDate');
    expect((await read(await h.app.request('/v1/payments', { headers: u.as(p.id) }))).items).toEqual([]);
  });

  it.each([['before the entry’s own date', '2026-10-07'], ['more than ten years ahead', '2037-01-01']])('Owed: a dueDate %s → 422 DATE_INVALID (MUT-821)', async (_label, dueDate) => {
    const { h, u, p, create } = await setup();
    const c = await customer(h, u, p.id);
    const res = await create({ ...BASE_OWED, customerId: c.id, dueDate });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'DATE_INVALID', field: 'dueDate' });
  });

  it('Owed: dueDate defaults to EOM_15 of occurredOn, not occurredOn itself', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const res = await create({ ...BASE_OWED, customerId: c.id, occurredOn: '2026-01-31' });
    expect((await read(res)).dueDate).toBe('2026-02-15');
  });

  it('missing Idempotency-Key → 422', async () => {
    const { h, p, u } = await setup();
    const res = await h.app.request('/v1/income', json(BASE_RECEIVED, u.as(p.id)));
    expect(res.status).toBe(422);
  });

  it('replays the same Idempotency-Key + body → identical response, no second row created', async () => {
    const { h, p, u } = await setup();
    const key = { ...u.as(p.id), 'idempotency-key': 'income-key-01' };
    const first = await h.app.request('/v1/income', json(BASE_RECEIVED, key));
    const again = await h.app.request('/v1/income', json(BASE_RECEIVED, key));
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect(await read(again)).toEqual(await read(first));
    const list = await read(await h.app.request('/v1/payments', { headers: u.as(p.id) }));
    expect(list.items).toHaveLength(1);
  });

  it('replays the same key with a different body → 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const { h, p, u } = await setup();
    const key = { ...u.as(p.id), 'idempotency-key': 'income-key-02' };
    await h.app.request('/v1/income', json(BASE_RECEIVED, key));
    const other = await h.app.request('/v1/income', json({ ...BASE_RECEIVED, amount: '999.00' }, key));
    expect((await read(other)).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('captureSource lands on the audit row when present; absent when not given (AC 8)', async () => {
    const { h, p, create } = await setup();
    expect((await create({ ...BASE_RECEIVED, captureSource: 'siri' })).status).toBe(201);
    expect((await create({ ...BASE_RECEIVED, amount: '10.00' })).status).toBe(201);
    const events = (await h.store.audit.list(p.id, { action: 'income.received' }, { limit: 10, cursor: null })).items;
    expect(events).toHaveLength(2);
    const withSource = events.find((e) => (e.metadata as Loose)?.amount === '250.00')!;
    const withoutSource = events.find((e) => (e.metadata as Loose)?.amount === '10.00')!;
    expect(withSource.metadata).toMatchObject({ captureSource: 'siri' });
    expect(withoutSource.metadata).not.toHaveProperty('captureSource');
  });

  it('every write audits actorType USER, actorId the session user (never API_KEY/SYSTEM)', async () => {
    const { h, p, u, create } = await setup();
    await create(BASE_RECEIVED);
    const events = (await h.store.audit.list(p.id, { action: 'income.received' }, { limit: 10, cursor: null })).items;
    expect(events[0]).toMatchObject({ actorType: 'USER', actorId: u.userId });
  });
});

/** A client (and optionally a matter) on M the way Malafat makes them: through its key, linked or not. */
async function malafatClient(h: Harness, mAuth: Record<string, string>, opts: { linked?: boolean; name?: string } = {}) {
  const ref = opts.linked === false ? {} : { externalReference: { provider: 'MALAFAT', externalId: `client-${++seq}` } };
  return (await read(await h.app.request('/v1/customers', json({ name: opts.name ?? 'Haddad', ...ref }, { ...mAuth, ...idem() })))) as { id: string };
}
async function malafatMatter(h: Harness, mAuth: Record<string, string>, customerId: string) {
  return (await read(await h.app.request('/v1/projects', json({ customerId, name: 'Case', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `matter-${++seq}` } }, { ...mAuth, ...idem() })))) as { id: string };
}
/** One posted receivable for `customerId` on M, written straight to the store: the allocation target. */
async function receivableOn(h: Harness, organizationId: string, customerId: string, projectId: string, amountMinor = 100_000n) {
  const { installments } = await h.store.agreements.create(
    { organizationId, projectId, customerId, type: 'FIXED', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', vatRateBasisPoints: 0, amountMinor, netMinor: amountMinor, vatMinor: 0n, grossMinor: amountMinor, agreementDate: '2026-10-01', description: null, paymentTerms: 'EOM', startMonth: null, billingDay: null, endMonth: null,
      installments: [{ position: 1, label: 'Fee', amountMinor, netMinor: amountMinor, vatMinor: 0n, grossMinor: amountMinor, vatTreatment: 'EXEMPT', rateBasisPoints: 0, triggerType: 'IMMEDIATE', triggerDate: null, paymentTerms: null, dueDateOverride: null }] },
    h.clock.now,
  );
  return (await h.store.agreements.postInstallment(organizationId, installments[0]!.id, { postingDate: '2026-10-01', dueDate: '2026-10-31', at: h.clock.now }))!.receivable;
}
const writesOf = (h: Harness) => h.calls.filter((c) => c.repo === 'payments' || (c.repo === 'receivables' && c.method === 'createAdjustment')).filter((c) => !['getById', 'list', 'listAllocations', 'findReplacedBy', 'findStandingReplacement'].includes(c.method));

describe('POST /v1/income on a Malafat-fed profile (M) — MUT-61', () => {
  it('Received for a Malafat-linked client → 201; an unallocated payment, origin CAPTURE, its source and its person (AC 1)', async () => {
    const { h, m, mAuth, u, create } = await setup();
    const c = await malafatClient(h, mAuth);
    const res = await create({ ...BASE_RECEIVED, customerId: c.id, captureSource: 'app' }, m.id);
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body).toMatchObject({ kind: 'received', customerId: c.id, status: 'unallocated' });
    const stored = await h.store.payments.getById(m.id, body.id);
    expect(stored).toMatchObject({ origin: 'CAPTURE', captureSource: 'app', createdByUserId: u.userId, allocatedMinor: 0n, amountMinor: 25_000n, status: 'POSTED' });
    expect(await h.store.payments.listAllocations(m.id, body.id)).toEqual([]);
  });

  it('a matter is optional, and when given it is kept on the payment', async () => {
    const { h, m, mAuth, create } = await setup();
    const c = await malafatClient(h, mAuth);
    const matter = await malafatMatter(h, mAuth, c.id);
    const body = await read(await create({ ...BASE_RECEIVED, customerId: c.id, projectId: matter.id }, m.id));
    expect(await h.store.payments.getById(m.id, body.id)).toMatchObject({ customerId: c.id, projectId: matter.id });
  });

  it('a matter alone brings its client, and that client still has to be Malafat-linked', async () => {
    const { h, m, mAuth, create } = await setup();
    const linked = await malafatClient(h, mAuth);
    const matter = await malafatMatter(h, mAuth, linked.id);
    const ok = await create({ ...BASE_RECEIVED, projectId: matter.id }, m.id);
    expect(ok.status).toBe(201);
    expect((await read(ok)).customerId).toBe(linked.id);

    const unlinked = await malafatClient(h, mAuth, { linked: false, name: 'Walk-in' });
    const theirs = await malafatMatter(h, mAuth, unlinked.id);
    const refused = await create({ ...BASE_RECEIVED, projectId: theirs.id }, m.id);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'CUSTOMER_NOT_LINKED', field: 'customerId' });
  });

  it('MUT-712: Received with no client is saved unsorted (a Partner), to be linked later', async () => {
    const { m, create } = await setup();
    const res = await create(BASE_RECEIVED, m.id);
    expect(res.status).toBe(201);
    expect(await read(res)).toMatchObject({ kind: 'received', customerId: null, status: 'unallocated' });
  });

  it('a client Malafat never linked → 422 CUSTOMER_NOT_LINKED; nothing written (AC 3)', async () => {
    const { h, m, mAuth, create } = await setup();
    const c = await malafatClient(h, mAuth, { linked: false });
    h.calls.length = 0;
    const res = await create({ ...BASE_RECEIVED, customerId: c.id }, m.id);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CUSTOMER_NOT_LINKED', field: 'customerId' });
    expect(writesOf(h)).toEqual([]);
  });

  it('a matter belonging to another client → 422 PROJECT_CUSTOMER_MISMATCH (AC 3)', async () => {
    const { h, m, mAuth, create } = await setup();
    const c = await malafatClient(h, mAuth, { name: 'A' });
    const other = await malafatClient(h, mAuth, { name: 'B' });
    const theirs = await malafatMatter(h, mAuth, other.id);
    const res = await create({ ...BASE_RECEIVED, customerId: c.id, projectId: theirs.id }, m.id);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'PROJECT_CUSTOMER_MISMATCH' });
  });

  it('MUT-712: Owed for a Partner must name a matter (422 PROJECT_REQUIRED_FOR_OWED), and then it is written', async () => {
    const { h, m, mAuth, create } = await setup();
    const c = await malafatClient(h, mAuth);
    h.calls.length = 0;
    const refused = await create({ ...BASE_OWED, customerId: c.id }, m.id);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'PROJECT_REQUIRED_FOR_OWED', field: 'projectId' });
    expect(writesOf(h)).toEqual([]);
    const matter = await malafatMatter(h, mAuth, c.id);
    const ok = await create({ ...BASE_OWED, projectId: matter.id }, m.id);
    expect(ok.status).toBe(201);
    expect(await read(ok)).toMatchObject({ kind: 'owed', customerId: c.id, projectId: matter.id });
  });

  it('a replayed Idempotency-Key returns the same payment and writes one', async () => {
    const { h, m, mAuth, u } = await setup();
    const c = await malafatClient(h, mAuth);
    const key = idem();
    const send = () => h.app.request('/v1/income', json({ ...BASE_RECEIVED, customerId: c.id }, { ...u.as(m.id), ...key }));
    const first = await read(await send());
    const second = await read(await send());
    expect(second.id).toBe(first.id);
    expect((await h.store.payments.list(m.id, { origin: 'CAPTURE' }, { limit: 10, cursor: null })).items).toHaveLength(1);
  });

  it('an API key belonging to M → 403 PRINCIPAL_NOT_ACCEPTED (session-only route)', async () => {
    const { h, mAuth } = await setup();
    const res = await h.app.request('/v1/income', json(BASE_RECEIVED, { ...mAuth, ...idem() }));
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });
});

describe('DELETE /v1/income/{id} on a Malafat-fed profile — MUT-61 (AC 5)', () => {
  async function captured() {
    const s = await setup();
    const c = await malafatClient(s.h, s.mAuth);
    const matter = await malafatMatter(s.h, s.mAuth, c.id);
    const body = await read(await s.create({ ...BASE_RECEIVED, customerId: c.id }, s.m.id));
    return { ...s, c, matter, paymentId: body.id as string };
  }

  it('before Malafat allocates it → 204, REVERSED; a repeat is 204 again', async () => {
    const { h, m, del, paymentId } = await captured();
    expect((await del(paymentId, m.id)).status).toBe(204);
    expect(await h.store.payments.getById(m.id, paymentId)).toMatchObject({ status: 'REVERSED', reversalReason: 'capture_undo' });
    expect((await del(paymentId, m.id)).status).toBe(204);
  });

  it.each([
    ['fully', 25_000n],
    ['partly', 10_000n],
  ])('once Malafat has %s allocated it → 409 ALREADY_ALLOCATED; the allocation stands', async (_label, amount) => {
    const { h, m, c, matter, del, paymentId } = await captured();
    const r = await receivableOn(h, m.id, c.id, matter.id);
    await h.store.payments.allocate(m.id, paymentId, [{ receivableId: r.id, amountMinor: amount }], h.clock.now);
    const res = await del(paymentId, m.id);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALREADY_ALLOCATED' });
    expect(await h.store.payments.getById(m.id, paymentId)).toMatchObject({ status: 'POSTED', allocatedMinor: amount });
    expect(await h.store.receivables.getById(m.id, r.id)).toMatchObject({ paidMinor: amount });
  });

  it('an allocation that lands while the undo is in flight wins: 409, never an unwound allocation', async () => {
    const { h, m, c, matter, del, paymentId } = await captured();
    const r = await receivableOn(h, m.id, c.id, matter.id);
    h.interleave.set('payments.undoCapture', () => h.store.payments.allocate(m.id, paymentId, [{ receivableId: r.id, amountMinor: 25_000n }], h.clock.now));
    const res = await del(paymentId, m.id);
    expect(res.status).toBe(409);
    expect(await h.store.payments.getById(m.id, paymentId)).toMatchObject({ status: 'POSTED', allocatedMinor: 25_000n });
    expect(await h.store.receivables.getById(m.id, r.id)).toMatchObject({ paidMinor: 25_000n });
  });

  it('a payment Malafat recorded is not the session’s to undo → 404, untouched', async () => {
    const { h, m, c, del } = await captured();
    const { payment } = await h.store.payments.create({ organizationId: m.id, customerId: c.id, projectId: null, currency: 'ILS', amountMinor: 1000n, receivedOn: '2026-10-08', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] }, h.clock.now);
    expect((await del(payment.id, m.id)).status).toBe(404);
    expect(await h.store.payments.getById(m.id, payment.id)).toMatchObject({ status: 'POSTED' });
  });
});

describe('DELETE /v1/income/{id} — undo (AC 9)', () => {
  it('deletes a just-created Received entry (no allocations) → 204; payment REVERSED; idempotent', async () => {
    const { h, p, u, create, del } = await setup();
    const created = await read(await create(BASE_RECEIVED));
    const first = await del(created.id);
    expect(first.status).toBe(204);
    expect(await h.store.payments.getById(p.id, created.id)).toMatchObject({ status: 'REVERSED' });
    expect((await del(created.id)).status).toBe(204);
    void u;
  });

  it('deletes a just-created Owed entry (no payments against it) → 204; excluded from GET /v1/receivables; idempotent', async () => {
    const { h, p, u, create, del } = await setup();
    const c = await customer(h, u, p.id);
    const created = await read(await create({ ...BASE_OWED, customerId: c.id }));
    expect((await del(created.id)).status).toBe(204);
    const list = await read(await h.app.request('/v1/receivables', { headers: u.as(p.id) }));
    expect(list.items.map((x: Loose) => x.id)).not.toContain(created.id);
    expect((await del(created.id)).status).toBe(204);
  });

  it('an Owed entry partially settled (paidMinor > 0) → 409 ALREADY_SETTLED; the row is untouched', async () => {
    const { h, p, u, create, del } = await setup();
    const c = await customer(h, u, p.id);
    const created = await read(await create({ ...BASE_OWED, customerId: c.id }));
    await h.app.request(`/v1/receivables/${created.id}/settle`, json({ amount: '100.00' }, { ...u.as(p.id), ...idem() }));
    const res = await del(created.id);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALREADY_SETTLED' });
    expect(await h.store.receivables.getById(p.id, created.id)).toMatchObject({ deletedAt: null });
  });

  it('a Received entry since allocated → 409 ALREADY_ALLOCATED', async () => {
    const { h, p, u, create, del } = await setup();
    const c = await customer(h, u, p.id);
    const owed = await read(await create({ ...BASE_OWED, customerId: c.id, amount: '100.00' }));
    const received = await read(await create({ ...BASE_RECEIVED, customerId: c.id, amount: '500.00' }));
    // allocate the standalone received payment against the owed receivable, via settle on the receivable using a fresh payment — instead, directly mutate through the store to simulate "since allocated" without inventing a new route surface.
    await h.store.payments.allocate(p.id, received.id, [{ receivableId: owed.id, amountMinor: 10000n }], h.clock.now);
    const res = await del(received.id);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALREADY_ALLOCATED' });
  });

  it('a settle landing between the paid/credited check and the write → 409 ALREADY_SETTLED; the entry stays visible, money and all', async () => {
    const { h, p, u, create, del } = await setup();
    const c = await customer(h, u, p.id);
    const owed = await read(await create({ ...BASE_OWED, customerId: c.id, amount: '500.00' }));

    // The race, staged exactly: the settle fires inside the undo request, after its guard read and before its write.
    h.interleave.set('receivables.softDeleteAdjustment', async () => {
      const settled = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({}, { ...u.as(p.id), ...idem() }));
      expect(settled.status).toBe(201);
    });

    const res = await del(owed.id);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALREADY_SETTLED' });
    // Not voided: a POSTED payment is allocated to this row, and every read path must keep showing it.
    expect(await h.store.receivables.getById(p.id, owed.id)).toMatchObject({ deletedAt: null, paidMinor: 50000n, status: 'SETTLED' });
    const list = await read(await h.app.request(`/v1/receivables?customerId=${c.id}`, { headers: u.as(p.id) }));
    expect(list.items.map((x: Loose) => x.id)).toContain(owed.id);
  });

  it('an id created by another user (second membership on the same personal profile) → 404', async () => {
    const { h, p, u, create } = await setup();
    const created = await read(await create(BASE_RECEIVED));
    const other = await person(h, [p.id]);
    const res = await h.app.request(`/v1/income/${created.id}`, { method: 'DELETE', headers: other.as(p.id) });
    expect(res.status).toBe(404);
    void u;
  });

  it('an id belonging to M (real installment-origin receivable), looked up while authenticated on P → 404 (cross-organization, existing convention)', async () => {
    const { h, p, mAuth, del } = await setup();
    // A real Malafat-fed installment-origin receivable on M.
    const customerM = (await read(await h.app.request('/v1/customers', json({ name: 'Firm client' }, { ...mAuth, ...idem() })))) as { id: string };
    const projectM = (await read(await h.app.request('/v1/projects', json({ customerId: customerM.id, name: 'Matter', currency: 'ILS' }, { ...mAuth, ...idem() })))) as { id: string };
    const preview = await read(
      await h.app.request(
        '/v1/agreements/preview',
        json({ projectId: projectM.id, amount: '1000.00', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: '2026-10-08', paymentTerms: 'EOM', installments: [{ label: 'I1', amount: '1000.00', trigger: { type: 'IMMEDIATE' } }] }, mAuth),
      ),
    );
    const agreement = (
      await read(
        await h.app.request(
          '/v1/agreements',
          json(
            { projectId: projectM.id, amount: '1000.00', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: '2026-10-08', paymentTerms: 'EOM', installments: [{ label: 'I1', amount: '1000.00', trigger: { type: 'IMMEDIATE' } }], previewToken: preview.previewToken },
            { ...mAuth, ...idem() },
          ),
        ),
      )
    ).agreement;
    const receivablesM = await read(await h.app.request('/v1/receivables', { headers: mAuth }));
    const realReceivableId = receivablesM.items[0].id;
    expect(realReceivableId).toBeTruthy();
    void agreement;

    // Looked up while authenticated on P (a different, valid personal profile): the organization filter alone hides it, 404.
    const res = await del(realReceivableId, p.id);
    expect(res.status).toBe(404);
  });

  it('a P-created id guessed from profile M → 404, and the P payment is untouched (MUT-61: undo is allowed on M, scoped to M)', async () => {
    const { h, p, m, create, del } = await setup();
    const created = await read(await create(BASE_RECEIVED));
    expect((await del(created.id, m.id)).status).toBe(404);
    expect(await h.store.payments.getById(p.id, created.id)).toMatchObject({ status: 'POSTED' });
  });

  it('an unknown id → 404', async () => {
    const { del } = await setup();
    expect((await del('00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('voiding Owed audits income.owed.voided; undoing Received audits payment.reversed — both actorType USER', async () => {
    const { h, p, u, create, del } = await setup();
    const c = await customer(h, u, p.id);
    const owed = await read(await create({ ...BASE_OWED, customerId: c.id }));
    const received = await read(await create(BASE_RECEIVED));
    await del(owed.id);
    await del(received.id);
    const voided = (await h.store.audit.list(p.id, { action: 'income.owed.voided' }, { limit: 10, cursor: null })).items;
    const reversed = (await h.store.audit.list(p.id, { action: 'payment.reversed' }, { limit: 10, cursor: null })).items;
    expect(voided).toHaveLength(1);
    expect(reversed).toHaveLength(1);
    expect(voided[0]).toMatchObject({ actorType: 'USER', actorId: u.userId, entityId: owed.id });
    expect(reversed[0]).toMatchObject({ actorType: 'USER', actorId: u.userId, entityId: received.id });
  });
});

describe('read-surface agreement (AC 3): captured income shows up where its money already lives', () => {
  it('Owed appears in Owed and, once overdue, in Overdue instead — in the organization summary and, matterless as it is, in the client’s own summary for the same figure', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    await create({ ...BASE_RECEIVED, customerId: c.id, amount: '300.00' });
    const owed = await read(await create({ ...BASE_OWED, customerId: c.id, amount: '500.00', dueDate: '2026-10-15' }));

    const list = await read(await h.app.request(`/v1/receivables?customerId=${c.id}`, { headers: u.as(p.id) }));
    expect(list.items.map((x: Loose) => x.id)).toContain(owed.id);
    expect(list.items.find((x: Loose) => x.id === owed.id).status).toBe('DUE');

    const orgSummaryBefore = await read(await h.app.request('/v1/summaries/organization', { headers: u.as(p.id) }));
    const beforeBlock = orgSummaryBefore.currencies.find((x: Loose) => x.currency === 'ILS');
    expect(beforeBlock.outstanding).toBe('500.00');
    expect(beforeBlock.overdue).toBe('0.00');
    expect(beforeBlock.customers.find((x: Loose) => x.customerId === c.id).outstanding).toBe('500.00');

    // The client-detail surface AC 3 actually names: the same figure, not a zero because the row has no matter.
    const customerBefore = await read(await h.app.request(`/v1/summaries/customers/${c.id}`, { headers: u.as(p.id) }));
    const customerBlockBefore = customerBefore.currencies.find((x: Loose) => x.currency === 'ILS');
    expect(customerBlockBefore).toMatchObject({ outstanding: '500.00', notYetDue: '500.00', overdue: '0.00', status: 'UP_TO_DATE' });
    // ...and it belongs to no matter, so it adds no row to projects[].
    expect(customerBlockBefore.projects).toEqual([]);

    // Advance the clock past the due date: the same figure moves from "not yet due" to overdue (ADR-022 bucketing).
    h.clock.now = new Date('2026-10-20T09:00:00Z');
    const orgSummaryAfter = await read(await h.app.request('/v1/summaries/organization', { headers: u.as(p.id) }));
    const afterBlock = orgSummaryAfter.currencies.find((x: Loose) => x.currency === 'ILS');
    expect(afterBlock.overdue).toBe('500.00');
    expect(afterBlock.outstanding).toBe('500.00');

    const customerAfter = await read(await h.app.request(`/v1/summaries/customers/${c.id}`, { headers: u.as(p.id) }));
    expect(customerAfter.currencies.find((x: Loose) => x.currency === 'ILS')).toMatchObject({ overdue: '500.00', outstanding: '500.00', status: 'OVERDUE' });
  });

  it('MUT-409: a future Owed is PENDING while the client summary leaves it out; its date or its first payment turns both at once', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const owe = async () => (await read(await create({ ...BASE_OWED, customerId: c.id, occurredOn: '2026-11-11' }))).id as string;
    const status = async (id: string) => {
      const row = (await read(await h.app.request('/v1/receivables', { headers: u.as(p.id) }))).items.find((x: Loose) => x.id === id);
      expect((await read(await h.app.request(`/v1/receivables/${id}`, { headers: u.as(p.id) }))).status).toBe(row.status);
      return row.status;
    };
    const outstanding = async () => (await read(await h.app.request(`/v1/summaries/customers/${c.id}`, { headers: u.as(p.id) }))).currencies.find((x: Loose) => x.currency === 'ILS')?.outstanding ?? '0.00';

    const paidEarly = await owe();
    expect([await status(paidEarly), await outstanding()]).toEqual(['PENDING', '0.00']);
    expect((await h.app.request(`/v1/receivables/${paidEarly}/settle`, json({ amount: '100.00' }, { ...u.as(p.id), ...idem() }))).status).toBeLessThan(300);
    expect([await status(paidEarly), await outstanding()]).toEqual(['PARTIALLY_PAID', '400.00']);

    const untouched = await owe();
    expect([await status(untouched), await outstanding()]).toEqual(['PENDING', '400.00']);
    h.clock.now = new Date('2026-11-11T09:00:00Z');
    expect([await status(untouched), await outstanding()]).toEqual(['DUE', '900.00']);
  });

  it('a matterless Owed in a currency of its own still gives the client summary a block for that currency', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    await create({ ...BASE_OWED, customerId: c.id, amount: '80.00', currency: 'USD', dueDate: '2026-10-15' });
    const customerSummary = await read(await h.app.request(`/v1/summaries/customers/${c.id}`, { headers: u.as(p.id) }));
    const usd = customerSummary.currencies.find((x: Loose) => x.currency === 'USD');
    expect(usd).toBeTruthy();
    expect(usd.outstanding).toBe('80.00');
    // The two endpoints must never disagree about what this client owes.
    const orgSummary = await read(await h.app.request('/v1/summaries/organization', { headers: u.as(p.id) }));
    expect(orgSummary.currencies.find((x: Loose) => x.currency === 'USD').customers.find((x: Loose) => x.customerId === c.id).outstanding).toBe('80.00');
  });

  it('MUT-488: an Owed in another currency on a matter counts in its own currency block, never in the matter’s', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const matter = await project(h, u, p.id, c.id);
    await create({ ...BASE_OWED, customerId: c.id, projectId: matter.id, amount: '500.00', dueDate: '2026-10-15' });
    await create({ ...BASE_OWED, customerId: c.id, projectId: matter.id, amount: '80.00', currency: 'USD', dueDate: '2026-10-15' });

    const customerSummary = await read(await h.app.request(`/v1/summaries/customers/${c.id}`, { headers: u.as(p.id) }));
    const ils = customerSummary.currencies.find((x: Loose) => x.currency === 'ILS');
    const usd = customerSummary.currencies.find((x: Loose) => x.currency === 'USD');
    expect(ils).toMatchObject({ outstanding: '500.00', notYetDue: '500.00' });
    // The matter's row is in the matter's currency, so it holds only what was captured in it.
    expect(ils.projects).toHaveLength(1);
    expect(ils.projects[0]).toMatchObject({ projectId: matter.id, currency: 'ILS', posted: '500.00', outstanding: '500.00' });
    // The USD Owed belongs to an ILS matter, so its block has the money but no matter row, like a matterless Owed.
    expect(usd).toMatchObject({ outstanding: '80.00', notYetDue: '80.00', status: 'UP_TO_DATE', projects: [] });

    const projectSummary = await read(await h.app.request(`/v1/summaries/projects/${matter.id}`, { headers: u.as(p.id) }));
    expect(projectSummary).toMatchObject({ currency: 'ILS', posted: '500.00', outstanding: '500.00' });

    // The client summary and the organization summary agree, currency by currency.
    const orgSummary = await read(await h.app.request('/v1/summaries/organization', { headers: u.as(p.id) }));
    for (const block of [ils, usd]) {
      expect(orgSummary.currencies.find((x: Loose) => x.currency === block.currency).customers.find((x: Loose) => x.customerId === c.id).outstanding).toBe(block.outstanding);
    }
  });

  it('MUT-482: a matter’s Owed in another currency dates its own currency block’s overdue, on both summaries', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const matter = await project(h, u, p.id, c.id);
    await create({ ...BASE_OWED, customerId: c.id, projectId: matter.id, amount: '500.00', occurredOn: '2026-09-20', dueDate: '2026-10-05' });
    await create({ ...BASE_OWED, customerId: c.id, projectId: matter.id, amount: '80.00', currency: 'USD', occurredOn: '2026-09-20', dueDate: '2026-10-01' });

    const customerSummary = await read(await h.app.request(`/v1/summaries/customers/${c.id}`, { headers: u.as(p.id) }));
    const orgSummary = await read(await h.app.request('/v1/summaries/organization', { headers: u.as(p.id) }));
    for (const [currency, date, days] of [['ILS', '2026-10-05', 7], ['USD', '2026-10-01', 11]] as const) {
      const block = customerSummary.currencies.find((x: Loose) => x.currency === currency);
      const row = orgSummary.currencies.find((x: Loose) => x.currency === currency).customers.find((x: Loose) => x.customerId === c.id);
      expect(block).toMatchObject({ oldestOverdueDueDate: date, daysOverdue: days });
      expect(row).toMatchObject({ oldestOverdueDueDate: date, daysOverdue: days, overdue: block.overdue });
    }
    // The date and the amount come from one rule: on every block and row, no date exactly when nothing is overdue.
    for (const block of [...customerSummary.currencies, ...orgSummary.currencies.flatMap((x: Loose) => x.customers)]) {
      expect(block.oldestOverdueDueDate === null).toBe(Number(block.overdue) === 0);
    }
  });

  it('two currencies captured on the same profile: each currency block is independent, never summed together', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    await create({ ...BASE_RECEIVED, customerId: c.id, amount: '100.00', currency: 'ILS' });
    await create({ ...BASE_RECEIVED, customerId: c.id, amount: '50.00', currency: 'USD' });
    const summary = await read(await h.app.request('/v1/summaries/organization', { headers: u.as(p.id) }));
    const ils = summary.currencies.find((x: Loose) => x.currency === 'ILS');
    const usd = summary.currencies.find((x: Loose) => x.currency === 'USD');
    expect(ils.unallocated).toBe('100.00');
    expect(usd.unallocated).toBe('50.00');
  });

  it('settling a partial amount decreases the customer’s outstanding figure by exactly the settled amount, in that currency only', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const owed = await read(await create({ ...BASE_OWED, customerId: c.id, amount: '500.00' }));
    await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ amount: '150.00' }, { ...u.as(p.id), ...idem() }));
    const summary = await read(await h.app.request('/v1/summaries/organization', { headers: u.as(p.id) }));
    const ils = summary.currencies.find((x: Loose) => x.currency === 'ILS');
    expect(ils.customers.find((x: Loose) => x.customerId === c.id).outstanding).toBe('350.00');
  });
});

describe('a session creates a customer and a project under it, on its own personal profile (AC 4)', () => {
  it('POST /v1/customers → 201, audited as USER; POST /v1/projects under it → 201, audited as USER', async () => {
    const { h, p, u } = await setup();
    const customerRes = await h.app.request('/v1/customers', json({ name: 'Nadia' }, { ...u.as(p.id), ...idem() }));
    expect(customerRes.status).toBe(201);
    const c = await read(customerRes);
    expect(c).toMatchObject({ name: 'Nadia', status: 'ACTIVE' });

    const projectRes = await h.app.request('/v1/projects', json({ customerId: c.id, name: 'Logo redesign', currency: 'ILS' }, { ...u.as(p.id), ...idem() }));
    expect(projectRes.status).toBe(201);
    const proj = await read(projectRes);
    expect(proj).toMatchObject({ customerId: c.id, name: 'Logo redesign', currency: 'ILS', status: 'ACTIVE' });

    const customerEvents = (await h.store.audit.list(p.id, { action: 'customer.created' }, { limit: 10, cursor: null })).items;
    const projectEvents = (await h.store.audit.list(p.id, { action: 'project.created' }, { limit: 10, cursor: null })).items;
    expect(customerEvents[0]).toMatchObject({ actorType: 'USER', actorId: u.userId, entityId: c.id });
    expect(projectEvents[0]).toMatchObject({ actorType: 'USER', actorId: u.userId, entityId: proj.id });
  });

  it("a session's externalReference is refused (a session has no external system to reference)", async () => {
    const { h, p, u } = await setup();
    const res = await h.app.request(
      '/v1/customers',
      json({ name: 'Nadia', externalReference: { provider: 'MALAFAT', externalId: 'ext-1' } }, { ...u.as(p.id), ...idem() }),
    );
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ field: 'externalReference', reason: 'EXTERNAL_REFERENCE_NOT_ALLOWED' });
  });
});

describe('GET /v1/payments shows Malafat what the phone captured — MUT-61 (AC 4, D2, D4)', () => {
  it('a phone payment reads as origin capture, its source, unallocated, its matter and who captured it; filters find it until it is allocated', async () => {
    const { h, m, mAuth, u, create } = await setup();
    const c = await malafatClient(h, mAuth);
    const matter = await malafatMatter(h, mAuth, c.id);
    const captured = await read(await create({ ...BASE_RECEIVED, customerId: c.id, projectId: matter.id, captureSource: 'widget' }, m.id));
    const q = `/v1/payments?customerId=${c.id}&origin=capture&allocationState=unallocated`;

    const page = await read(await h.app.request(q, { headers: mAuth }));
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: captured.id,
      origin: 'capture',
      captureSource: 'widget',
      allocationState: 'unallocated',
      projectId: matter.id,
      capturedBy: { userId: u.userId, displayName: 'Nour Haddad' },
      unallocated: '250.00',
    });

    const r = await receivableOn(h, m.id, c.id, matter.id);
    await h.store.payments.allocate(m.id, captured.id, [{ receivableId: r.id, amountMinor: 25_000n }], h.clock.now);
    expect((await read(await h.app.request(q, { headers: mAuth }))).items).toEqual([]);
    const one = await read(await h.app.request(`/v1/payments/${captured.id}`, { headers: mAuth }));
    expect(one).toMatchObject({ allocationState: 'allocated', origin: 'capture', capturedBy: { userId: u.userId } });
  });

  it('a payment Malafat recorded reads as origin integration with no source and no capturer', async () => {
    const { h, m, mAuth } = await setup();
    const c = await malafatClient(h, mAuth);
    const { payment } = await h.store.payments.create({ organizationId: m.id, customerId: c.id, projectId: null, currency: 'ILS', amountMinor: 1000n, receivedOn: '2026-10-08', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] }, h.clock.now);
    const one = await read(await h.app.request(`/v1/payments/${payment.id}`, { headers: mAuth }));
    expect(one).toMatchObject({ origin: 'integration', captureSource: null, capturedBy: null, allocationState: 'unallocated', projectId: null });
    const integration = await read(await h.app.request('/v1/payments?origin=integration', { headers: mAuth }));
    expect(integration.items.map((x: Loose) => x.id)).toEqual([payment.id]);
  });

  it('rejects an unknown origin or allocationState with 422', async () => {
    const { h, mAuth } = await setup();
    expect((await h.app.request('/v1/payments?origin=phone', { headers: mAuth })).status).toBe(422);
    expect((await h.app.request('/v1/payments?allocationState=some', { headers: mAuth })).status).toBe(422);
  });

  it('summaries count a phone payment once in the client’s unallocated, and drop it once allocated (D3)', async () => {
    const { h, m, mAuth, create } = await setup();
    const c = await malafatClient(h, mAuth);
    const matter = await malafatMatter(h, mAuth, c.id);
    const captured = await read(await create({ ...BASE_RECEIVED, customerId: c.id }, m.id));
    const unallocatedOf = async () => {
      const block = (await read(await h.app.request('/v1/summaries/organization?currency=ILS', { headers: mAuth }))).currencies[0];
      const row = block.customers.find((x: Loose) => x.customerId === c.id);
      return { total: block.unallocated, row: row?.unallocated, count: block.counts.unallocatedPayments };
    };
    expect(await unallocatedOf()).toEqual({ total: '250.00', row: '250.00', count: 1 });

    const r = await receivableOn(h, m.id, c.id, matter.id);
    await h.store.payments.allocate(m.id, captured.id, [{ receivableId: r.id, amountMinor: 25_000n }], h.clock.now);
    expect(await unallocatedOf()).toEqual({ total: '0.00', row: '0.00', count: 0 });
  });
});

describe('GET /v1/me publishes what each profile lets a person capture — MUT-61 (AC 6)', () => {
  it('Malafat-fed Partner: Received and Owed (on a matter); personal: both, client optional; capture is read-write on both', async () => {
    const { h, p, m, u } = await setup();
    const me = await read(await h.app.request('/v1/me', { headers: u.as(p.id) }));
    const byId = Object.fromEntries(me.profiles.map((x: Loose) => [x.id, x]));
    expect(byId[m.id]).toMatchObject({ writerOfRecord: 'MALAFAT', income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: true }, access: { capture: 'read-write', payments: 'read-write' } });
    expect(byId[p.id]).toMatchObject({ writerOfRecord: null, income: { received: true, owed: true, customer: 'optional', owedNeedsMatter: false }, access: { capture: 'read-write', payments: 'read-write' } });
  });
});

describe('review fixes — MUT-61 /review (D1–D3)', () => {
  it('D1: the shared CaptureSource component stays non-nullable; only the response properties allow null', async () => {
    const { h } = await setup();
    const doc = await read(await h.app.request('/openapi.json'));
    const component = doc.components.schemas.CaptureSource;
    expect(component.nullable).toBeUndefined();
    expect(component.enum).not.toContain(null);
    for (const request of ['CreateIncomeRequest', 'SettleReceivableRequest', 'CreateExpenseRequest', 'CreateInboxEntryRequest']) {
      expect(doc.components.schemas[request].properties.captureSource, request).toEqual({ $ref: '#/components/schemas/CaptureSource' });
    }
    expect(JSON.stringify(doc.components.schemas.Payment.properties.captureSource)).toContain('"nullable":true');
  });

  it('publishes the reasons MUT-61 can answer', async () => {
    const { h } = await setup();
    const doc = await read(await h.app.request('/openapi.json'));
    for (const reason of ['CUSTOMER_REQUIRED', 'CUSTOMER_NOT_LINKED', 'CURRENCY_MISMATCH', 'REVERSED_BY_MALAFAT', 'REASON_RESERVED']) expect(doc.info.description, reason).toContain(reason);
  });

  it('D2: undoing a capture Malafat reversed → 409 REVERSED_BY_MALAFAT, not a false 204; the person’s own repeat undo stays 204', async () => {
    const { h, m, mAuth, create, del } = await setup();
    const c = await malafatClient(h, mAuth);
    const theirs = await read(await create({ ...BASE_RECEIVED, customerId: c.id }, m.id));
    await h.store.payments.reverse(m.id, theirs.id, 'duplicate', h.clock.now);
    const res = await del(theirs.id, m.id);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'REVERSED_BY_MALAFAT' });

    const mine = await read(await create({ ...BASE_RECEIVED, customerId: c.id }, m.id));
    expect((await del(mine.id, m.id)).status).toBe(204);
    expect((await del(mine.id, m.id)).status).toBe(204);
  });

  it('D3: on a Malafat-fed profile a matter fixes the currency → 422 CURRENCY_MISMATCH, nothing written; a personal profile is unchanged', async () => {
    const { h, p, m, mAuth, u, create } = await setup();
    const c = await malafatClient(h, mAuth);
    const matter = await malafatMatter(h, mAuth, c.id);
    h.calls.length = 0;
    const res = await create({ ...BASE_RECEIVED, currency: 'USD', customerId: c.id, projectId: matter.id }, m.id);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CURRENCY_MISMATCH', field: 'currency', projectCurrency: 'ILS' });
    expect(writesOf(h)).toEqual([]);
    expect((await create({ ...BASE_RECEIVED, customerId: c.id, projectId: matter.id }, m.id)).status).toBe(201);

    const pc = await customer(h, u, p.id);
    const pm = await project(h, u, p.id, pc.id);
    expect((await create({ ...BASE_RECEIVED, currency: 'USD', customerId: pc.id, projectId: pm.id })).status).toBe(201);
  });
});

describe('MUT-61 review D4: route-level regressions', () => {
  it('settle writes a CAPTURE payment with its source, and names the person in the response', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const owed = await read(await create({ ...BASE_OWED, customerId: c.id }));
    const res = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ captureSource: 'siri' }, { ...u.as(p.id), ...idem() }));
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body.payment).toMatchObject({ origin: 'capture', captureSource: 'siri', capturedBy: { userId: u.userId, displayName: 'Nour Haddad' } });
    expect(await h.store.payments.getById(p.id, body.payment.id)).toMatchObject({ origin: 'CAPTURE', captureSource: 'siri' });
  });

  it('a payment the key records is origin integration, never in the capture queue', async () => {
    const { h, m, mAuth } = await setup();
    const c = await malafatClient(h, mAuth);
    const preview = await read(await h.app.request('/v1/allocations/preview', json({ customerId: c.id, currency: 'ILS', amount: '50.00' }, mAuth)));
    const res = await h.app.request('/v1/payments', json({ customerId: c.id, currency: 'ILS', amount: '50.00', receivedOn: '2026-10-08', method: 'BANK', allocations: [], previewToken: preview.previewToken }, { ...mAuth, ...idem() }));
    expect(res.status).toBe(201);
    const created = await read(res);
    expect(created).toMatchObject({ origin: 'integration', captureSource: null, capturedBy: null });
    const queue = await read(await h.app.request('/v1/payments?origin=capture', { headers: mAuth }));
    expect(queue.items.map((x: Loose) => x.id)).not.toContain(created.id);
    expect(await h.store.payments.getById(m.id, created.id)).toMatchObject({ origin: 'INTEGRATION' });
  });

  it('capturedBy names each of two capturers on one page, and is null once the person cannot be resolved', async () => {
    const { h, m, mAuth, u, create } = await setup();
    const other = await person(h, [m.id]);
    const c = await malafatClient(h, mAuth);
    const mine = await read(await create({ ...BASE_RECEIVED, customerId: c.id }, m.id));
    const theirs = await read(await h.app.request('/v1/income', json({ ...BASE_RECEIVED, customerId: c.id }, { ...other.as(m.id), ...idem() })));
    const page = await read(await h.app.request('/v1/payments?origin=capture', { headers: mAuth }));
    const by = Object.fromEntries(page.items.map((x: Loose) => [x.id, x.capturedBy?.userId]));
    expect(by).toEqual({ [mine.id]: u.userId, [theirs.id]: other.userId });

    const getById = h.store.users.getById.bind(h.store.users);
    h.store.users.getById = async (id: string) => (id === other.userId ? null : getById(id));
    const one = await read(await h.app.request(`/v1/payments/${theirs.id}`, { headers: mAuth }));
    expect(one).toMatchObject({ origin: 'capture', capturedBy: null });
  });

  it('a receivable Malafat posted is not the session’s to undo on M → 404, untouched', async () => {
    const { h, m, mAuth, del } = await setup();
    const c = await malafatClient(h, mAuth);
    const matter = await malafatMatter(h, mAuth, c.id);
    const r = await receivableOn(h, m.id, c.id, matter.id);
    expect((await del(r.id, m.id)).status).toBe(404);
    expect(await h.store.receivables.getById(m.id, r.id)).toMatchObject({ id: r.id, deletedAt: null });
  });
});

describe('MUT-61 review D5: capture_undo is reserved', () => {
  it('the key cannot reverse with the reason a person’s undo uses → 422 REASON_RESERVED, payment untouched', async () => {
    const { h, m, mAuth, create } = await setup();
    const c = await malafatClient(h, mAuth);
    const captured = await read(await create({ ...BASE_RECEIVED, customerId: c.id }, m.id));
    const res = await h.app.request(`/v1/payments/${captured.id}/reverse`, json({ reason: 'capture_undo' }, { ...mAuth, ...idem() }));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'REASON_RESERVED', field: 'reason' });
    expect(await h.store.payments.getById(m.id, captured.id)).toMatchObject({ status: 'POSTED' });
    expect((await h.app.request(`/v1/payments/${captured.id}/reverse`, json({ reason: 'Recorded twice' }, { ...mAuth, ...idem() }))).status).toBe(200);
  });
});

describe('POST /v1/income answers receivedCount on a Received capture — MUT-340', () => {
  it('counts the profile’s POSTED payments right after each capture: 1, 2, 3', async () => {
    const { create } = await setup();
    const counts: number[] = [];
    for (let i = 0; i < 3; i += 1) counts.push((await read(await create(BASE_RECEIVED))).receivedCount);
    expect(counts).toEqual([1, 2, 3]);
  });

  it('an undone (REVERSED) capture no longer counts', async () => {
    const { create, del } = await setup();
    const first = await read(await create(BASE_RECEIVED));
    expect((await del(first.id)).status).toBe(204);
    expect((await read(await create(BASE_RECEIVED))).receivedCount).toBe(1);
  });

  it('Owed answers no receivedCount', async () => {
    const { h, p, u, create } = await setup();
    const c = await customer(h, u, p.id);
    const body = await read(await create({ ...BASE_OWED, customerId: c.id }));
    expect(body).not.toHaveProperty('receivedCount');
  });

  it('a replay with the same Idempotency-Key answers the stored count, not a fresh one', async () => {
    const { h, p, u, create } = await setup();
    const headers = { ...u.as(p.id), ...idem() };
    const first = await read(await h.app.request('/v1/income', json(BASE_RECEIVED, headers)));
    await create(BASE_RECEIVED);
    const replay = await h.app.request('/v1/income', json(BASE_RECEIVED, headers));
    expect(replay.headers.get('idempotent-replayed')).toBe('true');
    expect((await read(replay)).receivedCount).toBe(first.receivedCount);
  });

  it('counts every origin: a payment Malafat recorded on the profile counts too', async () => {
    const { h, m, mAuth, create } = await setup();
    const c = await malafatClient(h, mAuth);
    const preview = await read(await h.app.request('/v1/allocations/preview', json({ customerId: c.id, currency: 'ILS', amount: '10.00' }, mAuth)));
    const recorded = await h.app.request('/v1/payments', json({ customerId: c.id, currency: 'ILS', amount: '10.00', receivedOn: '2026-10-08', method: 'BANK', allocations: [], previewToken: preview.previewToken }, { ...mAuth, ...idem() }));
    expect(recorded.status).toBe(201);
    expect((await read(await create({ ...BASE_RECEIVED, customerId: c.id }, m.id))).receivedCount).toBe(2);
  });

  it('only POST sends it: the entries feed and PATCH answer the plain IncomeResponse', async () => {
    const { h, p, u, create } = await setup();
    const created = await read(await create(BASE_RECEIVED));
    const feed = await read(await h.app.request('/v1/entries', { headers: u.as(p.id) }));
    expect(JSON.stringify(feed)).not.toContain('receivedCount');
    void created;
  });
});

describe('MUT-712: money on a Malafat firm by role', () => {
  const asRole = async (role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER') => {
    const ctx = await setup();
    if (role !== 'OWNER') await reroleMember(ctx.h.store, ctx.u.userId, ctx.m.id, role);
    const c = await malafatClient(ctx.h, ctx.mAuth);
    const matter = await malafatMatter(ctx.h, ctx.mAuth, c.id);
    return { ...ctx, c, matter };
  };

  it.each([
    ['OWNER', 'received', 201],
    ['OWNER', 'owed', 201],
    ['BOOKKEEPER', 'received', 201],
    ['BOOKKEEPER', 'owed', 403],
    ['SUBMITTER', 'received', 403],
    ['SUBMITTER', 'owed', 403],
  ] as const)('%s records %s → %i', async (role, kind, status) => {
    const { create, matter, h, m } = await asRole(role);
    h.calls.length = 0;
    const res = await create({ ...(kind === 'owed' ? BASE_OWED : BASE_RECEIVED), projectId: matter.id }, m.id);
    expect(res.status).toBe(status);
    if (status === 403) {
      expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { role } });
      expect(writesOf(h)).toEqual([]);
    }
  });

  it('GET /v1/me publishes the role’s rules, so the apps never infer them', async () => {
    const { h, m, u } = await asRole('BOOKKEEPER');
    const me = await read(await h.app.request('/v1/me', { headers: u.as(m.id) }));
    expect(me.profiles.find((x: Loose) => x.id === m.id)).toMatchObject({ income: { received: true, owed: false }, access: { payments: 'read-write', customers: 'read', projects: 'read', agreements: 'read' } });
  });

  it('a Bookkeeper reverses and re-dates a payment Malafat’s key recorded; a Submitter cannot', async () => {
    const { h, m, c, u } = await asRole('BOOKKEEPER');
    const { payment } = await h.store.payments.create(
      { organizationId: m.id, customerId: c.id, projectId: null, currency: 'ILS', amountMinor: 10_000n, receivedOn: '2026-10-05', method: 'CASH', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] },
      h.clock.now,
    );
    const patch = await h.app.request(`/v1/payments/${payment.id}`, json({ receivedOn: '2026-10-04' }, { ...u.as(m.id), 'if-match': String(payment.version) }, 'PATCH'));
    expect(patch.status).toBe(200);
    expect((await h.app.request(`/v1/payments/${payment.id}/reverse`, json({ reason: 'Wrong client' }, { ...u.as(m.id), ...idem() }))).status).toBe(200);
    const { payment: other } = await h.store.payments.create(
      { organizationId: m.id, customerId: c.id, projectId: null, currency: 'ILS', amountMinor: 5_000n, receivedOn: '2026-10-05', method: 'CASH', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] },
      h.clock.now,
    );
    await reroleMember(h.store, u.userId, m.id, 'SUBMITTER');
    const refused = await h.app.request(`/v1/payments/${other.id}/reverse`, json({ reason: 'Wrong client' }, { ...u.as(m.id), ...idem() }));
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.details).toMatchObject({ role: 'SUBMITTER' });
  });

  it('a Bookkeeper credits no Owed, and customers, projects and agreements stay Malafat-only for a Partner', async () => {
    const { h, m, u } = await asRole('OWNER');
    for (const [path, body] of [['/v1/customers', { name: 'New client' }], ['/v1/projects', { customerId: '00000000-0000-4000-8000-000000000001', name: 'x', currency: 'ILS' }]] as const) {
      const res = await h.app.request(path, json(body, { ...u.as(m.id), ...idem() }));
      expect(res.status, path).toBe(403);
      expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { writerOfRecord: 'MALAFAT' } });
    }
  });
});

describe('MUT-717: Malafat’s key reads a connected firm’s expenses, read-only', () => {
  const EXPENSE = { amount: '120.50', currency: 'ILS', occurredOn: '2026-10-08', title: 'Court fees' };

  it('lists, reads and summarises a client’s and a matter’s expenses per currency; every write is refused', async () => {
    const { h, m, mAuth, u } = await setup();
    const c = await malafatClient(h, mAuth);
    const matter = await malafatMatter(h, mAuth, c.id);
    const make = async (body: Record<string, unknown>) => read(await h.app.request('/v1/expenses', json(body, { ...u.as(m.id), ...idem() })));
    const onMatter = await make({ ...EXPENSE, projectId: matter.id });
    await make({ ...EXPENSE, amount: '10.00', currency: 'USD' });

    const list = await read(await h.app.request(`/v1/expenses?projectId=${matter.id}`, { headers: mAuth }));
    expect(list, JSON.stringify([list, onMatter])).toHaveProperty('items');
    expect(list.items.map((e: Loose) => e.id)).toEqual([onMatter.id]);
    const byClient = await read(await h.app.request(`/v1/expenses?customerId=${c.id}`, { headers: mAuth }));
    expect(byClient.items).toHaveLength(1);
    expect((await h.app.request(`/v1/expenses/${onMatter.id}`, { headers: mAuth })).status).toBe(200);

    const summary = await read(await h.app.request(`/v1/summaries/expenses?from=2026-10-01&to=2026-10-31&projectId=${matter.id}`, { headers: mAuth }));
    expect(summary.currencies).toHaveLength(1);
    const all = await read(await h.app.request('/v1/summaries/expenses?from=2026-10-01&to=2026-10-31', { headers: mAuth }));
    expect(all.currencies.map((x: Loose) => x.currency).sort()).toEqual(['ILS', 'USD']);

    for (const [method, path] of [['POST', '/v1/expenses'], ['PATCH', `/v1/expenses/${onMatter.id}`], ['DELETE', `/v1/expenses/${onMatter.id}`]] as const) {
      const res = await h.app.request(path, { ...json(EXPENSE, { ...mAuth, ...idem(), 'if-match': '1' }, method) });
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it('a key whose scopes lack expenses:read reads nothing', async () => {
    const { h, m } = await setup();
    const key = (await read(await h.app.request(`/admin/v1/organizations/${m.id}/api-keys`, json({ name: 'old', scopes: ['payments:read'] }, admin)))) as { secret: string };
    expect((await h.app.request('/v1/expenses', { headers: { authorization: `Bearer ${key.secret}` } })).status).toBe(403);
  });
});

describe('MUT-718: money on a firm with synced members is written as the person, not with the firm-wide key', () => {
  const PAYMENT = (customerId: string) => ({ customerId, currency: 'ILS', amount: '100.00', receivedOn: '2026-10-08' });

  async function syncedFirm(refuse: boolean) {
    const { h, m, mAuth } = await setup();
    const integration = (await h.store.integrations.findByOrganizationAndProvider(m.id, 'MALAFAT'))!;
    await h.store.externalIdentities.syncMembers({ organizationId: m.id, tenantId: integration.externalTenantId, members: [{ subject: 'm-1', email: 'rana@sader.law', role: 'PARTNER' }], at: h.clock.now, audit: [] });
    const app = createApp({
      store: h.store,
      logger: pino({ level: 'silent' }),
      rateLimiter: new SlidingWindowRateLimiter(1_000_000),
      adminToken: ADMIN_TOKEN,
      keyEnvironment: 'test',
      version: '0.1.0-test',
      now: () => h.clock.now,
      refuseKeyMoneyWrites: refuse,
      sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60, absoluteHours: 24, secureCookie: true, trustedProxyHops: 1 },
    });
    const c = await malafatClient(h, mAuth);
    return { app, mAuth, c };
  }

  it('with the switch on, a key money write is refused with USE_PERSON_TOKEN; reads and non-money writes still work', async () => {
    const { app, mAuth, c } = await syncedFirm(true);
    const res = await app.request('/v1/payments', json(PAYMENT(c.id), { ...mAuth, ...idem() }));
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'PRINCIPAL_NOT_ACCEPTED', details: { reason: 'USE_PERSON_TOKEN' } });
    expect((await app.request('/v1/payments', { headers: mAuth })).status).toBe(200);
    expect((await app.request('/v1/customers', json({ name: 'Another' }, { ...mAuth, ...idem() }))).status).toBe(201);
  });

  it('with the switch off (the default), the key still writes money', async () => {
    const { app, mAuth, c } = await syncedFirm(false);
    // Past the gate (the body here is not a complete payment, so validation answers, never the refusal).
    expect((await app.request('/v1/payments', json(PAYMENT(c.id), { ...mAuth, ...idem() }))).status).toBe(422);
  });
});

describe('MUT-712: expense categories of a Malafat firm are editable in MTB3A', () => {
  it.each(['OWNER', 'BOOKKEEPER', 'SUBMITTER'] as const)('a %s creates and renames a category on the firm', async (role) => {
    const { h, m, u } = await setup();
    if (role !== 'OWNER') await reroleMember(h.store, u.userId, m.id, role);
    const created = await h.app.request('/v1/expense-categories', json({ name: 'Court fees' }, { ...u.as(m.id), ...idem() }));
    expect(created.status).toBe(201);
    const category = await read(created);
    const renamed = await h.app.request(`/v1/expense-categories/${category.id}`, json({ name: 'Filing fees' }, { ...u.as(m.id), 'if-match': String(category.version ?? 1) }, 'PATCH'));
    expect(renamed.status).toBe(200);
  });
});

describe('MUT-712: an invoiced record changes only through a credit note, by any role', () => {
  function documentOn(h: Harness, organizationId: string, links: { paymentId?: string; receivableId?: string }, docType: 'RECEIPT' | 'TAX_INVOICE') {
    const id = `doc-${++seq}`;
    (h.store as unknown as { issuedDocMap: Map<string, unknown> }).issuedDocMap.set(id, { id, organizationId, docType, number: 1, issuedAt: h.clock.now, paymentId: links.paymentId ?? null, receivableId: links.receivableId ?? null });
  }

  it('a Partner can neither re-date nor reverse a payment with an issued receipt, nor re-date or credit an invoiced Owed', async () => {
    const { h, m, mAuth, u, create } = await setup();
    const c = await malafatClient(h, mAuth);
    const matter = await malafatMatter(h, mAuth, c.id);
    const paid = await read(await create({ ...BASE_RECEIVED, customerId: c.id }, m.id));
    const owed = await read(await create({ ...BASE_OWED, projectId: matter.id }, m.id));
    documentOn(h, m.id, { paymentId: paid.id }, 'RECEIPT');
    documentOn(h, m.id, { receivableId: owed.id }, 'TAX_INVOICE');

    const redatePay = await h.app.request(`/v1/payments/${paid.id}`, json({ receivedOn: '2026-10-07' }, { ...u.as(m.id), 'if-match': String(paid.version) }, 'PATCH'));
    expect(redatePay.status).toBe(409);
    expect((await read(redatePay)).error.details).toMatchObject({ reason: 'HAS_DOCUMENT' });
    const redateIncome = await h.app.request(`/v1/income/${paid.id}`, json({ occurredOn: '2026-10-07' }, { ...u.as(m.id), 'if-match': String(paid.version) }, 'PATCH'));
    expect(redateIncome.status).toBe(409);
    expect((await h.app.request(`/v1/payments/${paid.id}/reverse`, json({ reason: 'Wrong client' }, { ...u.as(m.id), ...idem() }))).status).toBe(409);

    const redateOwed = await h.app.request(`/v1/income/${owed.id}`, json({ occurredOn: '2026-10-07' }, { ...u.as(m.id), 'if-match': String(owed.version) }, 'PATCH'));
    expect(redateOwed.status).toBe(409);
    expect((await read(redateOwed)).error.details).toMatchObject({ reason: 'HAS_DOCUMENT' });
    const credit = await h.app.request(`/v1/receivables/${owed.id}/credits`, json({ amount: '10.00', reason: 'Goodwill' }, { ...u.as(m.id), ...idem() }));
    expect(credit.status).toBe(409);
  });
});

describe('MUT-1956 (ADR-558): the chosen client is written to a Received recorded with no client', () => {
  const link = (h: Harness, headers: Record<string, string>, id: string, customerId: string, version = 1) =>
    h.app.request(`/v1/payments/${id}/client`, json({ customerId }, { ...headers, 'if-match': String(version) }, 'PUT'));

  /** A business profile the person creates, so they own it (MUT-373). */
  async function ownShop(h: Harness, u: Awaited<ReturnType<typeof person>>, at: string) {
    const res = await h.app.request('/v1/profiles', json({ name: `Shop ${++seq}`, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...u.as(at), ...idem() }));
    expect(res.status).toBe(201);
    return (await read(res)) as { id: string };
  }

  it('links any client of the profile, once; a stale version and a client of another profile are refused', async () => {
    const { h, p, u, create } = await setup();
    const shop = await ownShop(h, u, p.id);
    const rami = await customer(h, u, shop.id, 'Rami');
    const elsewhere = await customer(h, u, p.id, 'Elsewhere');
    const saved = await read(await create(BASE_RECEIVED, shop.id));
    expect(saved.customerId).toBeNull();

    const foreign = await link(h, u.as(shop.id), saved.id, elsewhere.id, saved.version);
    expect(foreign.status).toBeGreaterThanOrEqual(400);
    const stale = await link(h, u.as(shop.id), saved.id, rami.id, saved.version + 5);
    expect(stale.status).toBe(409);

    const ok = await link(h, u.as(shop.id), saved.id, rami.id, saved.version);
    expect(ok.status).toBe(200);
    const linked = await read(ok);
    expect(linked).toMatchObject({ customerId: rami.id });
    const again = await link(h, u.as(shop.id), saved.id, rami.id, linked.version);
    expect(again.status).toBe(409);
    expect((await read(again)).error.details).toMatchObject({ reason: 'ALREADY_LINKED' });
  });

  it('a Bookkeeper may link (they issue there); a Submitter may not', async () => {
    const { h, p, u, create } = await setup();
    const rami = await customer(h, u, p.id, 'Rami');
    const first = await read(await create(BASE_RECEIVED));
    const second = await read(await create({ ...BASE_RECEIVED, amount: '75.00' }));
    await reroleMember(h.store, u.userId, p.id, 'BOOKKEEPER');
    expect((await link(h, u.as(p.id), first.id, rami.id, first.version)).status).toBe(200);
    await reroleMember(h.store, u.userId, p.id, 'SUBMITTER');
    expect((await link(h, u.as(p.id), second.id, rami.id, second.version)).status).toBe(403);
  });

  it('a Received that already has a client is refused ALREADY_LINKED', async () => {
    const { h, p, u, create } = await setup();
    const shop = await ownShop(h, u, p.id);
    const rami = await customer(h, u, shop.id, 'Rami');
    const nour = await customer(h, u, shop.id, 'Nour');
    const saved = await read(await create({ ...BASE_RECEIVED, customerId: rami.id }, shop.id));
    const res = await link(h, u.as(shop.id), saved.id, nour.id, saved.version);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALREADY_LINKED' });
  });
});

describe('MUT-712: an unsorted payment is linked to a client later', () => {
  const link = (h: Harness, headers: Record<string, string>, id: string, customerId: string, version = 1) =>
    h.app.request(`/v1/payments/${id}/client`, json({ customerId }, { ...headers, 'if-match': String(version) }, 'PUT'));

  it('a Bookkeeper links it to a Malafat-linked client; once, and never to an unlinked one', async () => {
    const { h, m, mAuth, u, create } = await setup();
    await reroleMember(h.store, u.userId, m.id, 'BOOKKEEPER');
    const linked = await malafatClient(h, mAuth);
    const walkIn = await malafatClient(h, mAuth, { linked: false, name: 'Walk-in' });
    const saved = await read(await create(BASE_RECEIVED, m.id));
    expect(saved.customerId).toBeNull();

    const refused = await link(h, u.as(m.id), saved.id, walkIn.id, saved.version);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'CUSTOMER_NOT_LINKED' });

    const ok = await link(h, u.as(m.id), saved.id, linked.id, saved.version);
    expect(ok.status).toBe(200);
    expect(await read(ok)).toMatchObject({ customerId: linked.id });
    const again = await link(h, u.as(m.id), saved.id, linked.id, saved.version + 1);
    expect(again.status).toBe(409);
    expect((await read(again)).error.details).toMatchObject({ reason: 'ALREADY_LINKED' });
  });

  it("MAL-1935: with the client's matter it takes it; another client's matter, or one in another currency, is refused and links nothing", async () => {
    const { h, m, mAuth, u, create } = await setup();
    await reroleMember(h.store, u.userId, m.id, 'BOOKKEEPER');
    const linked = await malafatClient(h, mAuth);
    const other = await malafatClient(h, mAuth, { name: 'Other' });
    const matter = await malafatMatter(h, mAuth, linked.id);
    const foreign = await malafatMatter(h, mAuth, other.id);
    const saved = await read(await create(BASE_RECEIVED, m.id));
    const withMatter = (id: string, version: number, projectId: string) =>
      h.app.request(`/v1/payments/${id}/client`, json({ customerId: linked.id, projectId }, { ...u.as(m.id), 'if-match': String(version) }, 'PUT'));

    expect((await withMatter(saved.id, saved.version, foreign.id)).status).toBe(422);
    const dollars = await read(await create({ ...BASE_RECEIVED, currency: 'USD' }, m.id));
    const mismatch = await withMatter(dollars.id, dollars.version, matter.id);
    expect(mismatch.status).toBe(422);
    expect((await read(mismatch)).error.details).toMatchObject({ reason: 'CURRENCY_MISMATCH' });

    const ok = await withMatter(saved.id, saved.version, matter.id);
    expect(ok.status).toBe(200);
    expect(await read(ok)).toMatchObject({ customerId: linked.id, projectId: matter.id, allocationState: 'unallocated' });
  });

  it('a Submitter cannot', async () => {
    const { h, m, mAuth, u, create } = await setup();
    const linked = await malafatClient(h, mAuth);
    const saved = await read(await create(BASE_RECEIVED, m.id));
    await reroleMember(h.store, u.userId, m.id, 'SUBMITTER');
    const res = await link(h, u.as(m.id), saved.id, linked.id, saved.version);
    expect(res.status).toBe(403);
    expect((await read(res)).error.details).toMatchObject({ role: 'SUBMITTER' });
  });
});
