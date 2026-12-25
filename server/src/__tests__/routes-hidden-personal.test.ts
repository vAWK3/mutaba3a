import { describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { unreadFromThreads } from '../accountant-messages/received-from-threads.js';
import { writableExpenseProfiles } from '../expenses/writable-profiles.js';
import { profileNameFor } from '../notifications/context.js';
import { featureCountsOf } from '../prompts/feature-facts.js';
import { visibleVerdictProfilesOf } from '../profile-visibility.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2122 (epic MUT-2120): a hidden Personal is left out of every cross-profile list, total and count. Each site asks
 * the one predicate (profile-visibility.ts); with Personal shown, every answer is what it was.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;
let ik = 0;
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-12-17T09:00:00Z');
const idem = () => ({ 'idempotency-key': `hide-${++ik}-${Math.random().toString(36).slice(2, 8)}` });
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function setup() {
  const store = new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: 'test-admin-token-with-at-least-32-characters',
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `hide${++seq}@studio.ps`;
  const created = await provisionUser(app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const session = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  const userId = created.user.id as string;
  const personal = created.personalProfile.id as string;
  const business = (await read(await app.request('/v1/profiles', json({ name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...session, ...idem() })))).id as string;
  const as = (profile: string) => ({ ...session, 'x-mutaba3a-profile': profile });
  const spend = async (profile: string, amount: string) => {
    const r = await app.request('/v1/expenses', json({ occurredOn: '2026-12-05', amount, currency: 'ILS', title: 'Paper' }, { ...as(profile), ...idem() }));
    expect(r.status).toBe(201);
  };
  const setHidden = async (hidden: boolean) => expect((await app.request('/v1/me', json({ personalHidden: hidden }, session, 'PATCH'))).status).toBe(200);
  const user = async () => (await store.users.getById(userId))!;
  return { app, store, session, userId, personal, business, spend, setHidden, user };
}

describe('Reports verdict and monthly summary profiles', () => {
  it('reads Personal and the business while Personal is shown, and only the business once it is hidden', async () => {
    const s = await setup();
    await s.spend(s.personal, '600.00');
    await s.spend(s.business, '100.00');
    const verdict = async () => read(await s.app.request('/v1/summaries/verdict?from=2026-12-01&to=2026-12-31', { headers: s.session }));
    expect((await verdict()).profiles.map((p: Loose) => p.profileId).sort()).toEqual([s.personal, s.business].sort());
    await s.setHidden(true);
    const hidden = await verdict();
    expect(hidden.profiles.map((p: Loose) => p.profileId)).toEqual([s.business]);
    expect(hidden.total.converted).toBe('-100.00');
    await s.setHidden(false);
    expect((await verdict()).total.converted).toBe('-700.00');
  });

  it('gives the verdict and the mail the same visible set', async () => {
    const s = await setup();
    expect((await visibleVerdictProfilesOf(s.store, await s.user())).map((p) => p.organization.id).sort()).toEqual([s.personal, s.business].sort());
    await s.setHidden(true);
    expect((await visibleVerdictProfilesOf(s.store, await s.user())).map((p) => p.organization.id)).toEqual([s.business]);
  });
});

describe('GET /v1/entries', () => {
  it('spans the visible profiles when none is named; naming Personal still reads it', async () => {
    const s = await setup();
    await s.spend(s.personal, '10.00');
    await s.spend(s.business, '20.00');
    const feed = async (query = '') => (await read(await s.app.request(`/v1/entries${query}`, { headers: s.session }))).items as Loose[];
    expect(await feed()).toHaveLength(2);
    await s.setHidden(true);
    expect((await feed()).map((i) => i.expense.organizationId ?? i.expense.profileId)).not.toContain(s.personal);
    expect(await feed()).toHaveLength(1);
    expect(await feed(`?profileId=${s.personal}`)).toHaveLength(1);
  });
});

describe('pickers and counts', () => {
  it('leaves a hidden Personal out of the profiles a statement row or an agent may file to', async () => {
    const s = await setup();
    expect((await writableExpenseProfiles(s.store, await s.user())).map((o) => o.id).sort()).toEqual([s.personal, s.business].sort());
    await s.setHidden(true);
    expect((await writableExpenseProfiles(s.store, await s.user())).map((o) => o.id)).toEqual([s.business]);
  });

  it('counts hand-entered expenses over the visible profiles only', async () => {
    const s = await setup();
    await s.spend(s.personal, '10.00');
    await s.spend(s.personal, '11.00');
    await s.spend(s.business, '20.00');
    const shown = await featureCountsOf(s.store, s.userId, NOW);
    expect(shown.handEntered).toBe(3);
    await s.setHidden(true);
    const hidden = await featureCountsOf(s.store, s.userId, NOW);
    expect(hidden.handEntered).toBe(1);
    expect(hidden.missingReceipts).toBeLessThan(shown.missingReceipts);
  });

  it('counts a hidden Personal\'s unread accountant messages nowhere', async () => {
    const s = await setup();
    const spy = vi.spyOn(s.store.support, 'unreadByProfile').mockImplementation(async ({ organizationIds }) => organizationIds.map((organizationId) => ({ organizationId, count: 2 })));
    expect((await unreadFromThreads(s.store, s.userId)).total).toBe(4);
    await s.setHidden(true);
    expect(await unreadFromThreads(s.store, s.userId)).toEqual({ total: 2, byProfile: [{ profileId: s.business, count: 2 }] });
    spy.mockRestore();
  });

  it('keeps the bell from naming a hidden Personal\'s reminders', async () => {
    const s = await setup();
    const ctx = { store: s.store, userId: s.userId, userEmail: 'x@y.z', now: NOW, accountantRequests: false, approvalNotices: true, joinNotices: true, takenNotices: true, invoiceNotices: true, hoursNotices: true, hoursDesk: null };
    expect(await profileNameFor(ctx, s.personal)).not.toBeNull();
    await s.setHidden(true);
    expect(await profileNameFor(ctx, s.personal)).toBeNull();
    expect(await profileNameFor(ctx, s.business)).toBe('Studio');
  });
});
