import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-300, MUT-960: GET /v1/me reports, per profile, whether a team is on (`team`, and the deprecated `firm` that
 * repeats it), the caller's role while it is (`role`), and whether books-grade fields apply (`business`). The firm
 * request is retired: `firmRequestedAt` is always null. The operator's switch turns a team on in place (D4).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-10-20T09:00:00Z');

function harness() {
  const store = new MemoryLedgerStore();
  const clock = { now: NOW };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, clock };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

async function operatorFirm(h: Harness) {
  return (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
}

async function person(h: Harness, firmId?: string) {
  const email = `owner${++seq}@studio.ps`;
  const body = firmId ? { email, displayName: 'Rana Saleh', organizationId: firmId, locale: 'en' } : { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' };
  const created = await provisionUser(h.app, body);
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const me = (extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, ...extra });
  return { me, email, password: created.password as string, userId: created.user.id as string, personalId: created.personalProfile.id as string };
}

async function setup() {
  const h = harness();
  const u = await person(h);
  const business = await read(await h.app.request('/v1/profiles', json({ name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, u.me(idem()))));
  const me = async () => read(await h.app.request('/v1/me', { headers: u.me() }));
  const profileOf = async (id: string) => (await me()).profiles.find((p: { id: string }) => p.id === id);
  return { h, u, business, me, profileOf };
}

describe('GET /v1/me firm fields (AC4)', () => {
  it('reports firm off, no role and no request on every profile to begin with, keeping the existing fields', async () => {
    const { me } = await setup();
    const body = await me();
    for (const p of body.profiles) {
      expect(p).toMatchObject({ firm: false, role: null, firmRequestedAt: null });
      expect(p).toHaveProperty('owned');
      expect(p).toHaveProperty('version');
    }
  });

  it('turns team (and firm) on with the OWNER role once the owner holds team access; business follows the type (MUT-960)', async () => {
    const { h, u, business, profileOf } = await setup();
    expect(await profileOf(business.id)).toMatchObject({ firm: false, team: false, business: true, role: null, firmRequestedAt: null, owned: true });
    expect(await profileOf(u.personalId)).toMatchObject({ business: false });
    await h.app.request(`/admin/v1/organizations/${business.id}`, json({ firmEnabled: true }, admin, 'PATCH'));
    expect(await profileOf(business.id)).toMatchObject({ firm: true, team: true, business: true, role: 'OWNER', firmRequestedAt: null, firmRequestedBy: null, owned: true, type: 'BUSINESS' });
  });

  it('answers 404 for the retired firm request route', async () => {
    const { h, u, business } = await setup();
    expect((await h.app.request(`/v1/profiles/${business.id}/firm-request`, json({}, u.me(idem())))).status).toBe(404);
  });

  it('gives a member of an enabled operator firm their role, and never shows them a request', async () => {
    const h = harness();
    const firm = await operatorFirm(h);
    const owner = await person(h, firm.id);
    const bookkeeper = await person(h, firm.id);
    await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [owner.userId] }, admin, 'PATCH'));
    const theirs = async (p: Awaited<ReturnType<typeof person>>) =>
      (await read(await h.app.request('/v1/me', { headers: p.me() }))).profiles.find((x: { id: string }) => x.id === firm.id);
    expect(await theirs(owner)).toMatchObject({ firm: true, role: 'OWNER', firmRequestedAt: null, owned: false });
    expect(await theirs(bookkeeper)).toMatchObject({ firm: true, role: 'BOOKKEEPER', firmRequestedAt: null });
  });

  it('returns the firm fields from POST and PATCH /v1/profiles too (one builder)', async () => {
    const { h, u, business } = await setup();
    expect(business).toMatchObject({ firm: false, role: null, firmRequestedAt: null });
    await h.app.request(`/admin/v1/organizations/${business.id}`, json({ firmEnabled: true }, admin, 'PATCH'));
    const current = (await read(await h.app.request('/v1/me', { headers: u.me() }))).profiles.find((p: { id: string }) => p.id === business.id);
    const res = await h.app.request(`/v1/profiles/${business.id}`, json({ name: 'Studio Firm' }, u.me({ 'if-match': String(current.version) }), 'PATCH'));
    expect(res.status).toBe(200);
    expect((await read(res)).profile).toMatchObject({ firm: true, role: 'OWNER', owned: true });
  });
});
