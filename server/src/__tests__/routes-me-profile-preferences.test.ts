import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2121 (epic MUT-2120): `defaultProfileId` and `personalHidden` on GET /v1/me, written by PATCH /v1/me. The default
 * must be one of the person's visible profiles (422), hiding Personal needs another owned profile (409
 * NO_OTHER_PROFILE), hiding clears a default on Personal, and a default that has left /v1/me reads as null.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;
let ik = 0;
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const idem = () => ({ 'idempotency-key': `pref-${++ik}-${Math.random().toString(36).slice(2, 8)}` });
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const STUDIO = { name: 'Design Studio', type: 'BUSINESS', defaultCurrency: 'USD', timezone: 'Europe/Berlin' };

function harness() {
  const store = new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => new Date('2026-12-17T09:00:00Z'),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store };
}
type Harness = ReturnType<typeof harness>;

async function person(h: Harness, firmId?: string) {
  const email = `pref${++seq}@studio.ps`;
  const body = firmId
    ? { email, displayName: 'Rana Saleh', organizationId: firmId, locale: 'en' }
    : { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' };
  const created = await provisionUser(h.app, body);
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const headers = (extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, ...extra });
  return { headers, userId: created.user.id as string, personalId: created.personalProfile.id as string };
}

async function setup(options: { business?: boolean } = { business: true }) {
  const h = harness();
  const u = await person(h);
  const create = async (name = 'Design Studio') => (await read(await h.app.request('/v1/profiles', json({ ...STUDIO, name }, u.headers(idem()))))) as { id: string };
  const business = options.business === false ? null : await create();
  const me = async () => read(await h.app.request('/v1/me', { headers: u.headers() }));
  const patch = (body: unknown) => h.app.request('/v1/me', json(body, u.headers(), 'PATCH'));
  return { h, u, business, create, me, patch };
}

describe('GET /v1/me', () => {
  it('reports no default and Personal shown for a new person', async () => {
    const { me } = await setup();
    expect((await me()).user).toMatchObject({ defaultProfileId: null, personalHidden: false });
  });
});

describe('PATCH /v1/me: default profile', () => {
  it('sets, reads back and clears the default', async () => {
    const { business, me, patch } = await setup();
    const set = await patch({ defaultProfileId: business!.id });
    expect(set.status).toBe(200);
    expect(await read(set)).toEqual({ defaultProfileId: business!.id, personalHidden: false });
    expect((await me()).user.defaultProfileId).toBe(business!.id);
    const cleared = await patch({ defaultProfileId: null });
    expect(await read(cleared)).toEqual({ defaultProfileId: null, personalHidden: false });
    expect((await me()).user.defaultProfileId).toBeNull();
  });

  it('accepts Personal while it is shown, and is idempotent', async () => {
    const { u, me, patch } = await setup();
    expect((await patch({ defaultProfileId: u.personalId })).status).toBe(200);
    expect((await patch({ defaultProfileId: u.personalId })).status).toBe(200);
    expect((await me()).user.defaultProfileId).toBe(u.personalId);
  });

  it('refuses a profile the person is not a member of, and an unknown one, alike (422)', async () => {
    const { h, patch } = await setup();
    const other = await person(h);
    for (const id of [other.personalId, '5b0a4f0e-3b0f-4d3a-8f55-0d6f2b0f9a11']) {
      const res = await patch({ defaultProfileId: id });
      expect(res.status).toBe(422);
      expect((await read(res)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'DEFAULT_NOT_FOUND' } });
    }
  });

  it('refuses Personal as the default while it is hidden, alone or in the same body (422)', async () => {
    const { u, patch } = await setup();
    expect((await patch({ personalHidden: true })).status).toBe(200);
    const alone = await patch({ defaultProfileId: u.personalId });
    expect(alone.status).toBe(422);
    expect((await read(alone)).error.details).toMatchObject({ reason: 'DEFAULT_NOT_VISIBLE' });
    await patch({ personalHidden: false });
    const together = await patch({ personalHidden: true, defaultProfileId: u.personalId });
    expect(together.status).toBe(422);
  });

  it('reads a default whose profile has left /v1/me as null', async () => {
    const { h, u, business, me, patch } = await setup();
    await patch({ defaultProfileId: business!.id });
    // What a profile that was deleted, or a firm the person left, looks like: the stored id no longer matches a membership.
    await h.store.users.setProfilePreferences(u.userId, { defaultProfileId: '5b0a4f0e-3b0f-4d3a-8f55-0d6f2b0f9a11' }, new Date());
    expect((await me()).user.defaultProfileId).toBeNull();
  });
});

describe('PATCH /v1/me: hide Personal', () => {
  it('hides and shows Personal; the profile stays in the list', async () => {
    const { u, me, patch } = await setup();
    expect(await read(await patch({ personalHidden: true }))).toEqual({ defaultProfileId: null, personalHidden: true });
    const hidden = await me();
    expect(hidden.user.personalHidden).toBe(true);
    expect(hidden.profiles.map((p: Loose) => p.id)).toContain(u.personalId);
    expect((await read(await patch({ personalHidden: false }))).personalHidden).toBe(false);
  });

  it('answers 409 NO_OTHER_PROFILE when Personal is the only profile', async () => {
    const { me, patch } = await setup({ business: false });
    const res = await patch({ personalHidden: true });
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('NO_OTHER_PROFILE');
    expect((await me()).user.personalHidden).toBe(false);
  });

  it('does not count a firm the person only belongs to as another owned profile', async () => {
    const h = harness();
    const theFirm = (await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
    const u = await person(h, theFirm.id);
    const res = await h.app.request('/v1/me', json({ personalHidden: true }, u.headers(), 'PATCH'));
    expect(res.status).toBe(409);
  });

  it('clears a default that points at Personal', async () => {
    const { u, me, patch } = await setup();
    await patch({ defaultProfileId: u.personalId });
    expect(await read(await patch({ personalHidden: true }))).toEqual({ defaultProfileId: null, personalHidden: true });
    expect((await me()).user.defaultProfileId).toBeNull();
  });

  it('keeps a default on a business when Personal is hidden, and hides with a new default in one body', async () => {
    const { business, create, patch } = await setup();
    await patch({ defaultProfileId: business!.id });
    expect((await read(await patch({ personalHidden: true }))).defaultProfileId).toBe(business!.id);
    const second = await create('Second');
    expect(await read(await patch({ personalHidden: false, defaultProfileId: second.id }))).toEqual({ defaultProfileId: second.id, personalHidden: false });
  });
});

describe('PATCH /v1/me: the request', () => {
  it('refuses an empty body, an unknown key and a wrong type (422)', async () => {
    const { patch } = await setup();
    for (const body of [{}, { nickname: 'x' }, { personalHidden: 'yes' }, { defaultProfileId: 'not-a-uuid' }]) expect((await patch(body)).status).toBe(422);
  });

  it('answers 401 without a session', async () => {
    const { h } = await setup();
    expect((await h.app.request('/v1/me', json({ personalHidden: true }, SAME_ORIGIN, 'PATCH'))).status).toBe(401);
  });
});
