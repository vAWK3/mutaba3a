import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1468 (epic MUT-1402): an expense's payment answer. `paidWith` (CASH, BANK, CARD, CHEQUE; null = not answered) on
 * POST and PATCH /v1/expenses and every read. Older clients that never send it keep working. A PATCH with only
 * `paidWith` is taken in a closed month (it changes no money; inbox decision mut-1420-1208135934-2); anything else stays
 * refused there.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `paid-with-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

async function setup() {
  const store = new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: 'test-admin-token-with-at-least-32-characters',
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => new Date('2026-11-20T09:00:00Z'),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `paid-with${++seq}@studio.ps`;
  const created = await provisionUser(app, { email, displayName: 'Lina Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const personal = created.personalProfile.id as string;
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': personal, ...SAME_ORIGIN };
  const create = (body: Record<string, unknown> = {}) => app.request('/v1/expenses', json({ occurredOn: '2026-11-10', amount: '42.00', currency: 'ILS', title: 'Taxi', ...body }, { ...as, ...idem() }));
  const patch = (e: { id: string; version: number }, body: Record<string, unknown>) => app.request(`/v1/expenses/${e.id}`, json(body, { ...as, 'if-match': String(e.version) }, 'PATCH'));
  return { app, store, personal, as, create, patch };
}

describe('MUT-1468: paidWith', () => {
  it('round trips every method on create, and reads back on GET and the list', async () => {
    const { app, as, create } = await setup();
    for (const method of ['CASH', 'BANK', 'CARD', 'CHEQUE']) {
      const res = await create({ paidWith: method });
      expect(res.status, method).toBe(201);
      const e = await read(res);
      expect(e.paidWith).toBe(method);
      expect((await read(await app.request(`/v1/expenses/${e.id}`, { headers: as }))).paidWith).toBe(method);
    }
    const items = (await read(await app.request('/v1/expenses', { headers: as }))).items as Loose[];
    expect(items.map((e) => e.paidWith).sort()).toEqual(['BANK', 'CARD', 'CASH', 'CHEQUE']);
  });

  it('an older client that never sends it gets null, and its edits leave the answer alone', async () => {
    const { create, patch } = await setup();
    const plain = await read(await create());
    expect(plain.paidWith).toBeNull();
    const answered = await read(await create({ paidWith: 'CARD' }));
    const edited = await read(await patch(answered, { title: 'Taxi to Ramallah' }));
    expect(edited).toMatchObject({ paidWith: 'CARD', title: 'Taxi to Ramallah' });
  });

  it('PATCH sets, changes and clears it; an unknown method is 422; a stale version is 409', async () => {
    const { patch, create } = await setup();
    let e = await read(await create());
    e = await read(await patch(e, { paidWith: 'CHEQUE' }));
    expect(e.paidWith).toBe('CHEQUE');
    e = await read(await patch(e, { paidWith: 'BANK', notes: 'transfer' }));
    expect(e).toMatchObject({ paidWith: 'BANK', notes: 'transfer' });
    e = await read(await patch(e, { paidWith: null }));
    expect(e.paidWith).toBeNull();
    expect((await patch(e, { paidWith: 'BITCOIN' })).status).toBe(422);
    const stale = await patch({ id: e.id, version: e.version - 1 }, { paidWith: 'CASH' });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details.reason).toBe('VERSION_MISMATCH');
  });

  it('in a closed month only a paidWith-only PATCH passes; other edits stay 409 PERIOD_CLOSED', async () => {
    const { store, personal, create, patch } = await setup();
    const e = await read(await create({ occurredOn: '2026-10-05' }));
    expect((await store.organizations.closeMonth(personal, '2026-10', null, new Date('2026-11-20T09:00:00Z'), { actorId: null, requestId: null })).kind).toBe('closed');
    const answered = await patch(e, { paidWith: 'CASH' });
    expect(answered.status).toBe(200);
    const after = await read(answered);
    expect(after).toMatchObject({ paidWith: 'CASH', version: e.version + 1 });
    const mixed = await patch(after, { paidWith: 'CARD', title: 'x' });
    expect(mixed.status).toBe(409);
    expect((await read(mixed)).error.code).toBe('PERIOD_CLOSED');
  });

  it('a bill payment’s expense still refuses a PATCH (409 POSTED_BY_BILL)', async () => {
    const { store, create, patch } = await setup();
    const e = await read(await create());
    Object.assign(store['exps'].get(e.id) as Loose, { billPaymentId: crypto.randomUUID(), billId: crypto.randomUUID(), paidWith: 'BANK' });
    const res = await patch(e, { paidWith: 'CASH' });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('POSTED_BY_BILL');
  });
});
