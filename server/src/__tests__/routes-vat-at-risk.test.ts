import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1795 (ADR-635): GET /v1/expenses/vat-at-risk: the VAT that might be lost on Needs receipt in the VAT period whose
 * return is next due, behind VAT_AT_RISK_ENABLED. The calculator's cases are in expenses/__tests__/vat-at-risk.test.ts.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `vat-risk-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

async function setup(vatAtRisk: boolean, at = '2026-11-20T09:00:00Z') {
  const store = new MemoryLedgerStore();
  const clock = { now: new Date(at) };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: 'test-admin-token-with-at-least-32-characters',
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    vatAtRisk,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `vat-risk${++seq}@studio.ps`;
  const created = await provisionUser(app, { email, displayName: 'Lina Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const personal = created.personalProfile.id as string;
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const on = (profile: string) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN });
  const business = (await read(await app.request('/v1/profiles', json({ name: `Studio ${++seq}`, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...on(personal), ...idem() })))).id as string;
  const as = on(business);
  const addExpense = async (body: Record<string, unknown>) => {
    const r = await app.request('/v1/expenses', json({ occurredOn: '2026-11-10', currency: 'ILS', title: 'Supplies', ...body }, { ...as, ...idem() }));
    expect(r.status).toBe(201);
    return (await read(r)).id as string;
  };
  const risk = async (headers = as) => app.request('/v1/expenses/vat-at-risk', { headers });
  const setKind = async (kind: 'MONTHLY' | 'BIMONTHLY') => {
    const userId = (await store.organizations.getById(business))!.ownerUserId!;
    await store.vatPeriods.setKind({ organizationId: business, kind, userId, at: clock.now });
  };
  return { app, store, clock, business, personal, as, on, addExpense, risk, setKind };
}

describe('GET /v1/expenses/vat-at-risk (MUT-1795)', () => {
  it('answers 404 FEATURE_OFF while VAT_AT_RISK_ENABLED is off', async () => {
    const { risk } = await setup(false);
    const res = await risk();
    expect(res.status).toBe(404);
    expect((await read(res)).error.details).toMatchObject({ reason: 'FEATURE_OFF' });
  });

  it('NO_PERIOD until the profile has a rhythm', async () => {
    const { risk, addExpense } = await setup(true);
    await addExpense({ amount: '118.00' });
    expect(await read(await risk())).toEqual({ state: 'NO_PERIOD', period: null, count: 0, vatMinor: null, recordedMinor: null, estimatedMinor: null, unknownCount: 0, fx: [], later: false });
  });

  it('counts recorded and estimated VAT on Needs receipt in the period; Without receipt and other periods are left out', async () => {
    const { app, as, risk, addExpense, setKind } = await setup(true);
    await setKind('MONTHLY');
    await addExpense({ amount: '118.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 } });
    await addExpense({ amount: '590.00' });
    await addExpense({ amount: '100.00', vat: { treatment: 'ZERO_RATED', rateBasisPoints: 0 } });
    await addExpense({ amount: '118.00', occurredOn: '2026-10-31' });
    const waived = await addExpense({ amount: '1180.00' });
    expect((await app.request(`/v1/expenses/${waived}/receipt-waived`, json({ waived: true }, as))).status).toBe(200);
    const res = await risk();
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ state: 'OK', period: { key: '2026-M11', start: '2026-11-01', end: '2026-11-30' }, count: 2, vatMinor: '10800', recordedMinor: '1800', estimatedMinor: '9000', unknownCount: 0, fx: [], later: false });
  });

  it('until the 15th the period that just ended is counted (its return is next due)', async () => {
    const { risk, addExpense, setKind } = await setup(true, '2026-12-10T09:00:00Z');
    await setKind('MONTHLY');
    await addExpense({ amount: '118.00', occurredOn: '2026-11-30' });
    await addExpense({ amount: '118.00', occurredOn: '2026-12-02' });
    expect(await read(await risk())).toMatchObject({ state: 'OK', period: { key: '2026-M11' }, count: 1, estimatedMinor: '1800' });
  });

  it('a foreign expense with no official rate in hand is unknown, never 0', async () => {
    const { risk, addExpense, setKind } = await setup(true);
    await setKind('MONTHLY');
    await addExpense({ amount: '100.00', currency: 'USD', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 } });
    expect(await read(await risk())).toMatchObject({ state: 'OK', count: 1, unknownCount: 1, vatMinor: '0', fx: [] });
  });

  it('a personal profile is NOT_REGISTERED', async () => {
    const { risk, on, personal } = await setup(true);
    expect(await read(await risk(on(personal)))).toMatchObject({ state: 'NOT_REGISTERED', period: null, count: 0 });
  });
});

describe('Later on the VAT line (MUT-1795 amendment 2)', () => {
  const later = (app: Awaited<ReturnType<typeof setup>>['app'], headers: Record<string, string>, periodKey: string, method: 'POST' | 'DELETE' = 'POST') => app.request('/v1/expenses/vat-at-risk/later', json({ periodKey }, headers, method));

  it('sets and clears per period, idempotent; R17 is not a Later', async () => {
    const { app, as, store, business, risk, addExpense, setKind } = await setup(true);
    await setKind('MONTHLY');
    await addExpense({ amount: '118.00' });
    for (let i = 0; i < 2; i += 1) {
      const res = await later(app, as, '2026-M11');
      expect(res.status).toBe(200);
      expect(await read(res)).toEqual({ periodKey: '2026-M11', later: true });
    }
    expect((await read(await risk())).later).toBe(true);
    expect((await store.booksCheck.dismissals(business)).map((d) => d.subjectKey)).toEqual(['VATLINE:p:2026-M11']);
    for (let i = 0; i < 2; i += 1) expect(await read(await later(app, as, '2026-M11', 'DELETE'))).toEqual({ periodKey: '2026-M11', later: false });
    expect((await read(await risk())).later).toBe(false);
  });

  it('the next period shows the line again', async () => {
    const { app, as, clock, risk, setKind } = await setup(true);
    await setKind('MONTHLY');
    await later(app, as, '2026-M11');
    expect((await read(await risk())).later).toBe(true);
    clock.now = new Date('2026-12-16T09:00:00Z');
    expect(await read(await risk())).toMatchObject({ period: { key: '2026-M12' }, later: false });
  });

  it('refuses a key that names no period (422) and answers 404 FEATURE_OFF while off', async () => {
    const on = await setup(true);
    expect((await later(on.app, on.as, 'soon')).status).toBe(422);
    const off = await setup(false);
    const res = await later(off.app, off.as, '2026-M11');
    expect(res.status).toBe(404);
    expect((await read(res)).error.details).toMatchObject({ reason: 'FEATURE_OFF' });
  });
});
