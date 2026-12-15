import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { sessionClaimKey } from '../idempotency.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-201: GET /v1/operations/{key} for a session or a device session. It finds only the person's own keys: those sent
 * on a profile they are a member of today, and their person-level writes (MUT-131). Another person's key, another
 * profile's key, a key from a profile they left and a key never claimed are all the same 404. The API key's lookup is
 * unchanged (routes-m4, expenses-invisible). The Prisma store answers `idempotency.get` / `userIdempotency.get` with
 * the same contract (store contract tests), so this route runs the same against both.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-12-15T09:00:00Z');

function harness() {
  const store = new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store };
}
type Harness = ReturnType<typeof harness>;
type Headers = Record<string, string>;

const json = (body: unknown, headers: Headers = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const newKey = () => `op-${++seq}-${Math.random().toString(36).slice(2, 10)}`;

async function firm(h: Harness) {
  return (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
}

async function person(h: Harness, organizationId: string) {
  const email = `p${++seq}@ops.ps`;
  const created = await provisionUser(h.app, { email, displayName: `Person ${seq}`, organizationId, locale: 'en' });
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const cookie = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  const device = (await read(await h.app.request('/v1/device-sessions', json({ email, password: created.password })))) as { token: string };
  return {
    userId: created.user.id as string,
    cookie,
    bearer: { authorization: `Bearer ${device.token}` },
    on: (profileId: string, extra: Headers = {}): Headers => ({ ...cookie, 'x-mutaba3a-profile': profileId, ...extra }),
  };
}

const lookup = (h: Harness, key: string, headers: Headers) => h.app.request(`/v1/operations/${encodeURIComponent(key)}`, { headers });

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404);
  expect((await read(res)).error.code).toBe('NOT_FOUND');
}

describe('MUT-201: GET /v1/operations/{key} for a session', () => {
  it('finds its own key on a profile it is a member of, with the stored response, without naming the profile', async () => {
    const h = harness();
    const org = await firm(h);
    const rana = await person(h, org.id);
    const key = newKey();
    const created = await h.app.request('/v1/customers', json({ name: 'Haddad' }, rana.on(org.id, { 'idempotency-key': key })));
    expect(created.status).toBe(201);
    const customer = await read(created);

    for (const headers of [rana.cookie, rana.bearer, rana.on(org.id)]) {
      const res = await lookup(h, key, headers);
      expect(res.status).toBe(200);
      expect(await read(res)).toMatchObject({ key, operation: 'customers.create', status: 'COMPLETED', responseStatus: 201, response: { id: customer.id, name: 'Haddad' } });
    }
  });

  it('finds its own person-level key (MUT-131 namespace)', async () => {
    const h = harness();
    const org = await firm(h);
    const rana = await person(h, org.id);
    const key = newKey();
    const created = await h.app.request('/v1/profiles', json({ name: 'Side work', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...rana.cookie, 'idempotency-key': key }));
    expect(created.status).toBe(201);

    const res = await lookup(h, key, rana.bearer);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ key, operation: 'profiles.create', status: 'COMPLETED', responseStatus: 201, response: { id: (await read(created)).id } });
  });

  it('answers PENDING for a claim still running', async () => {
    const h = harness();
    const org = await firm(h);
    const rana = await person(h, org.id);
    const key = newKey();
    await h.store.idempotency.claim({ organizationId: org.id, key: sessionClaimKey(rana.userId, key), operation: 'customers.create', fingerprint: 'f', at: NOW });

    const res = await lookup(h, key, rana.bearer);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ key, status: 'PENDING', responseStatus: null, response: null });
  });

  it('answers 404 for a key never claimed', async () => {
    const h = harness();
    const org = await firm(h);
    const rana = await person(h, org.id);
    await expectNotFound(await lookup(h, newKey(), rana.bearer));
  });

  it('answers 404, never 403, for another person’s key on the same profile', async () => {
    const h = harness();
    const org = await firm(h);
    const rana = await person(h, org.id);
    const omar = await person(h, org.id);
    const key = newKey();
    expect((await h.app.request('/v1/customers', json({ name: 'Haddad' }, rana.on(org.id, { 'idempotency-key': key })))).status).toBe(201);
    await expectNotFound(await lookup(h, key, omar.bearer));
    await expectNotFound(await lookup(h, key, omar.on(org.id)));
  });

  it('answers 404 for another profile’s key (an API key’s claim there)', async () => {
    const h = harness();
    const mine = await firm(h);
    const theirs = await firm(h);
    const rana = await person(h, mine.id);
    const apiKey = await read(await h.app.request(`/admin/v1/organizations/${theirs.id}/api-keys`, json({ name: 'Malafat', scopes: ['customers:write', 'payments:read'] }, admin)));
    const key = newKey();
    expect((await h.app.request('/v1/customers', json({ name: 'Elsewhere' }, { authorization: `Bearer ${apiKey.secret as string}`, 'idempotency-key': key }))).status).toBe(201);
    await expectNotFound(await lookup(h, key, rana.bearer));
    // The API key's own lookup is unchanged.
    expect((await lookup(h, key, { authorization: `Bearer ${apiKey.secret as string}` })).status).toBe(200);
  });

  it('answers 404 once the person is no longer a member of the profile the key was sent on', async () => {
    const h = harness();
    const org = await firm(h);
    const other = await firm(h);
    const rana = await person(h, org.id);
    await h.store.memberships.grant(rana.userId, other.id, NOW);
    const key = newKey();
    expect((await h.app.request('/v1/customers', json({ name: 'Haddad' }, rana.on(other.id, { 'idempotency-key': key })))).status).toBe(201);
    expect((await lookup(h, key, rana.bearer)).status).toBe(200);

    expect(await h.store.memberships.revoke(rana.userId, other.id)).toBe(true);
    await expectNotFound(await lookup(h, key, rana.bearer));
  });

  it('with X-Mutaba3a-Profile it searches only that profile (and the person-level writes)', async () => {
    const h = harness();
    const org = await firm(h);
    const other = await firm(h);
    const rana = await person(h, org.id);
    await h.store.memberships.grant(rana.userId, other.id, NOW);
    const key = newKey();
    expect((await h.app.request('/v1/customers', json({ name: 'Haddad' }, rana.on(org.id, { 'idempotency-key': key })))).status).toBe(201);
    expect((await lookup(h, key, rana.on(org.id))).status).toBe(200);
    await expectNotFound(await lookup(h, key, rana.on(other.id)));
  });

  it('an API key still needs payments:read', async () => {
    const h = harness();
    const org = await firm(h);
    const apiKey = await read(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Narrow', scopes: ['customers:write'] }, admin)));
    const res = await lookup(h, newKey(), { authorization: `Bearer ${apiKey.secret as string}` });
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('INSUFFICIENT_SCOPE');
  });
});
