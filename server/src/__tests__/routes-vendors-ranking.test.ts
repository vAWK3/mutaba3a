import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { Writable } from 'node:stream';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1029 (ADR-525): GET /v1/vendors ranks for the entry's date, hour, weekday and amount, and each vendor carries its
 * suggested category and usual amount. Fixed clock, non-UTC profile timezones.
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
let ik = 0;
const idem = () => ({ 'idempotency-key': `rank-${++ik}-${Math.random().toString(36).slice(2, 8)}` });

/** Mondays at 08:00 and Sundays at 20:00 over six weeks before 2026-12-13 (a Sunday). */
const MONDAYS = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'];
const SUNDAYS = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06'];

async function setup(timezone = 'Asia/Jerusalem') {
  const store = new MemoryLedgerStore();
  const clock = { now: new Date('2026-12-12T10:00:00Z') };
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk, _enc, done) {
      lines.push(String(chunk));
      done();
    },
  });
  const app = createApp({
    store,
    logger: pino({ level: 'trace' }, sink),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptsLibrary: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  const org = await read(await app.request('/admin/v1/organizations', json({ name: `Rank ${++seq}`, defaultCurrency: 'ILS', timezone }, admin)));
  const email = `rank${++seq}@firm.ps`;
  const created = await provisionUser(app, { email, displayName: 'Nour Haddad', organizationId: org.id });
  const headers: Record<string, string> = { 'x-mutaba3a-profile': org.id as string, ...SAME_ORIGIN };
  const signIn = async () => {
    const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
    headers.cookie = `${COOKIE}=${new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? ''}`;
  };
  await signIn();
  /** Moves the clock (days later) and signs in again, as the session would have expired. */
  const at = async (iso: string) => {
    clock.now = new Date(iso);
    await signIn();
  };
  const userId = created.user.id as string;

  const create = async (body: Record<string, unknown>) => {
    clock.now = new Date(clock.now.getTime() + 1000);
    const r = await app.request('/v1/expenses', json({ occurredOn: '2026-12-01', amount: '12.00', currency: 'ILS', ...body }, { ...headers, ...idem() }));
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(201);
    return read(r);
  };
  const category = async (name: string) => read(await app.request('/v1/expense-categories', json({ name }, { ...headers, ...idem() })));
  const vendors = (params: Record<string, string> = {}) => app.request(`/v1/vendors?${new URLSearchParams(params).toString()}`, { headers });
  const list = async (params: Record<string, string> = {}) => {
    const r = await vendors(params);
    expect(r.status).toBe(200);
    return read(r) as Promise<{ ranking: 'context' | 'recent'; items: Loose[] }>;
  };
  /** Aroma Morning on Mondays at 08:00, then Aroma Night on Sundays at 20:00 (so Night is the most recently used). */
  const rhythm = async () => {
    for (const on of MONDAYS) await create({ vendor: 'Aroma Morning', occurredOn: on, occurredTime: '08:00', amount: '18.00' });
    for (const on of SUNDAYS) await create({ vendor: 'Aroma Night', occurredOn: on, occurredTime: '20:00', amount: '60.00' });
  };
  return { app, store, clock, at, org, userId, headers, create, category, vendors, list, rhythm, lines };
}

const names = (items: Loose[]) => items.map((i) => i.name as string);

describe('GET /v1/vendors ranks for the entry (MUT-1029)', () => {
  it('AC1: a Monday-08:00 vendor is first on a Monday at 08:00 and not on a Sunday evening (Asia/Jerusalem)', async () => {
    const s = await setup();
    await s.rhythm();
    await s.at('2026-12-14T06:00:00Z'); // Monday 08:00 in Jerusalem
    const monday = await s.list({ on: '2026-12-14' });
    expect(monday.ranking).toBe('context');
    expect(names(monday.items)).toEqual(['Aroma Morning', 'Aroma Night']);
    await s.at('2026-12-13T18:00:00Z'); // Sunday 20:00 in Jerusalem
    const sunday = await s.list({ on: '2026-12-13' });
    expect(sunday.ranking).toBe('context');
    expect(names(sunday.items)[0]).toBe('Aroma Night');
  });

  it('AC1: the weekday and today come from the profile’s clock, not UTC (America/New_York)', async () => {
    const s = await setup('America/New_York');
    await s.rhythm();
    // Monday 03:00 UTC is still Sunday 22:00 in New York: without `on`, the entry date is the profile's today.
    await s.at('2026-12-14T03:00:00Z');
    const result = await s.list({ currency: 'ILS' });
    expect(result.ranking).toBe('context');
    expect(names(result.items)[0]).toBe('Aroma Night');
    expect(names((await s.list({ on: '2026-12-14' })).items)[0]).toBe('Aroma Morning');
  });

  it('AC2: fewer than 8 vendor-linked expenses keep today’s recent list, ranking: recent', async () => {
    const s = await setup();
    for (const on of MONDAYS.slice(0, 4)) await s.create({ vendor: 'Aroma Morning', occurredOn: on, occurredTime: '08:00' });
    for (const on of SUNDAYS.slice(0, 3)) await s.create({ vendor: 'Aroma Night', occurredOn: on, occurredTime: '20:00' });
    await s.at('2026-12-14T06:00:00Z');
    const plain = await s.list();
    const ranked = await s.list({ on: '2026-12-14', amountMinor: '1800', currency: 'ILS' });
    expect(ranked.ranking).toBe('recent');
    expect(names(ranked.items)).toEqual(['Aroma Night', 'Aroma Morning']);
    expect(names(ranked.items)).toEqual(names(plain.items));
  });

  it('the amount moves the ranking: the vendor whose usual amount is near comes first', async () => {
    const s = await setup();
    await s.rhythm();
    await s.at('2026-12-16T12:00:00Z'); // a Wednesday: no weekday or hour favourite
    expect(names((await s.list({ on: '2026-12-16', amountMinor: '6000', currency: 'ILS' })).items)[0]).toBe('Aroma Night');
    expect(names((await s.list({ on: '2026-12-16', amountMinor: '1800', currency: 'ILS' })).items)[0]).toBe('Aroma Morning');
  });

  it('a vendor with no expense in the window still fills the page after the ranked ones', async () => {
    const s = await setup();
    await s.rhythm();
    await s.store.vendors.resolve({ organizationId: s.org.id, name: 'Never Used' }, new Date('2026-12-12T11:00:00Z'));
    await s.at('2026-12-14T06:00:00Z');
    const result = await s.list({ on: '2026-12-14' });
    expect(names(result.items)).toEqual(['Aroma Morning', 'Aroma Night', 'Never Used']);
    expect(names((await s.list({ on: '2026-12-14', limit: '1' })).items)).toEqual(['Aroma Morning']);
  });

  it('typed text: matching is unchanged and the context score breaks the tie instead of the last use', async () => {
    const s = await setup();
    await s.rhythm();
    await s.at('2026-12-14T06:00:00Z');
    expect(names((await s.list({ q: 'aroma' })).items)).toEqual(['Aroma Night', 'Aroma Morning']);
    const ranked = await s.list({ q: 'aroma', on: '2026-12-14' });
    expect(ranked.ranking).toBe('context');
    expect(names(ranked.items)).toEqual(['Aroma Morning', 'Aroma Night']);
    // An exact name still wins over the context.
    expect(names((await s.list({ q: 'aroma night', on: '2026-12-14' })).items)[0]).toBe('Aroma Night');
  });
});

describe('what a suggested vendor carries (MUT-1029, ADR-525 §6)', () => {
  it('suggestedCategoryId: the category of 2 of the last 3, else the last; lastCategoryId unchanged', async () => {
    const s = await setup();
    const fuel = await s.category('Fuel');
    const food = await s.category('Food');
    await s.create({ vendor: 'Paz', categoryId: fuel.id, occurredOn: '2026-12-01' });
    await s.create({ vendor: 'Paz', categoryId: fuel.id, occurredOn: '2026-12-02' });
    await s.create({ vendor: 'Paz', categoryId: food.id, occurredOn: '2026-12-03' });
    const [paz] = (await s.list({ q: 'paz' })).items;
    expect(paz).toMatchObject({ lastCategoryId: food.id, suggestedCategoryId: fuel.id });
    await s.create({ vendor: 'Delek', categoryId: food.id, occurredOn: '2026-12-04' });
    expect((await s.list({ q: 'delek' })).items[0]).toMatchObject({ lastCategoryId: food.id, suggestedCategoryId: food.id });
  });

  it('AC3: an archived category never comes back as suggestedCategoryId', async () => {
    const s = await setup();
    const fuel = await s.category('Fuel');
    for (const on of ['2026-12-01', '2026-12-02', '2026-12-03']) await s.create({ vendor: 'Paz', categoryId: fuel.id, occurredOn: on });
    expect((await s.list({ q: 'paz' })).items[0].suggestedCategoryId).toBe(fuel.id);
    const archived = await s.app.request(`/v1/expense-categories/${fuel.id}`, json({ archived: true }, { ...s.headers, 'if-match': String(fuel.version) }, 'PATCH'));
    expect(archived.status).toBe(200);
    for (const params of [{ q: 'paz' }, {}, { on: '2026-12-12' }]) expect((await s.list(params)).items[0].suggestedCategoryId).toBeNull();
  });

  it('AC3: a profile without business features never gets lastVat', async () => {
    const s = await setup();
    const e = await s.create({ vendor: 'Bezeq' });
    await s.store.vendors.touch(s.org.id, e.vendorId, { categoryId: null, vat: { set: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 } } }, s.clock.now);
    const org = await s.store.organizations.getById(s.org.id);
    const business = org!.personalOwnerUserId === null && org!.profileType !== 'PERSONAL';
    for (const params of [{ q: 'bezeq' }, { on: '2026-12-12' }]) {
      const [bezeq] = (await s.list(params)).items;
      if (business) expect(bezeq.lastVat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1800 });
      else expect(bezeq.lastVat).toBeNull();
    }
    await s.store.organizations.setTeam(s.org.id, { enabled: true, ownerUserIds: [s.userId] }, s.clock.now, { actorId: null, requestId: null });
    expect((await s.list({ q: 'bezeq' })).items[0].lastVat).toEqual({ treatment: 'STANDARD_RATED', rateBasisPoints: 1800 });
  });

  it('AC4: usualAmount only when 3 of the last 5 lie within ±5% of their median, always with its currency', async () => {
    const s = await setup();
    for (const [on, amount] of [['2026-12-01', '30.00'], ['2026-12-02', '25.00'], ['2026-12-03', '18.50'], ['2026-12-04', '18.00'], ['2026-12-05', '18.00']]) {
      await s.create({ vendor: 'Aroma', occurredOn: on, amount });
    }
    for (const [on, amount] of [['2026-12-01', '10.00'], ['2026-12-02', '40.00'], ['2026-12-03', '90.00']]) await s.create({ vendor: 'Ace', occurredOn: on, amount });
    for (const on of ['2026-12-01', '2026-12-02']) await s.create({ vendor: 'Pair', occurredOn: on, amount: '7.00' });
    const by = async (q: string, params: Record<string, string> = {}) => (await s.list({ q, ...params })).items[0];
    expect((await by('aroma')).usualAmount).toEqual({ amount: '18.00', amountMinor: '1800', currency: 'ILS' });
    expect((await by('ace')).usualAmount).toBeNull();
    expect((await by('pair')).usualAmount).toBeNull();
    // In the requested currency only: no USD rows, no usual amount.
    expect((await by('aroma', { currency: 'USD' })).usualAmount).toBeNull();
    expect((await by('aroma', { currency: 'ILS' })).usualAmount).toEqual({ amount: '18.00', amountMinor: '1800', currency: 'ILS' });
  });
});

describe('GET /v1/vendors params (MUT-1029 AC6, AC9)', () => {
  it('refuses bad params with the validation error', async () => {
    const s = await setup();
    for (const params of [{ on: '2026-13-01' }, { on: '12/14/2026' }, { amountMinor: '-5' }, { amountMinor: '12.5' }, { amountMinor: '0' }, { amountMinor: 'abc' }, { currency: 'XYZ' }]) {
      const res = await s.vendors(params);
      expect(res.status, JSON.stringify(params)).toBe(422);
      expect((await read(res)).error.code).toEqual(expect.any(String));
    }
  });

  it('no params: today’s list and order, plus the new fields and ranking: recent', async () => {
    const s = await setup();
    await s.rhythm();
    const result = await s.list();
    expect(result.ranking).toBe('recent');
    expect(names(result.items)).toEqual(['Aroma Night', 'Aroma Morning']);
    expect(result.items[0]).toEqual({
      id: expect.any(String),
      name: 'Aroma Night',
      matchedName: 'Aroma Night',
      exact: false,
      registrationNo: null,
      phone: null,
      email: null,
      lastCategoryId: null,
      lastCurrency: 'ILS',
      lastVat: null,
      suggestedCategoryId: null,
      usualAmount: { amount: '60.00', amountMinor: '6000', currency: 'ILS' },
    });
  });

  it('AC9: logs no vendor text, typed or returned', async () => {
    const s = await setup();
    await s.rhythm();
    s.lines.length = 0;
    await s.list({ q: 'Aroma Mor', on: '2026-12-14', amountMinor: '1800', currency: 'ILS' });
    await s.list({ on: '2026-12-14' });
    expect(s.lines.length).toBeGreaterThan(0);
    const logged = s.lines.join('\n');
    expect(logged).not.toMatch(/aroma/i);
    expect(logged).not.toMatch(/(?<![\w-])1800(?![\w-])/);
  });
});
