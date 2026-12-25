import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AGENT_STORE_METHODS, STORE_ACCESS } from '../auth/store-guard.js';
import { loadConfig } from '../config.js';
import { CachedFxRates } from '../fx-rates.js';
import { SAVINGS_GOAL_ENDPOINTS } from '../savings-goals/access.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type Loose, type Person } from './helpers/accountants.js';
import { apiKeyOn, coOwnerOf, memberAs } from './helpers/payroll.js';

/**
 * MUT-2456 (epic MUT-2446, ADR-750): goals over the routes, on the wireframe's trip: ₪7,000 by August, ₪3,400 saved, and
 * the clock at 10 December 2026.
 */
const DECEMBER = new Date('2026-12-10T09:00:00Z');
const RATES = new CachedFxRates({ source: { latest: async () => ({ rateDate: '2026-12-09', perEur: { USD: 1, ILS: 4 } }) }, ttlMs: 60_000, now: () => DECEMBER });
const TRIP = { name: 'Istanbul', kind: 'TRIP', currency: 'ILS', amount: '7000.00', opening: '3400.00', targetDate: '2027-08-15' };

async function world(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ savingsGoals: true, fxRates: RATES, ...over });
  h.setNow(DECEMBER);
  const lina = await person(h, { displayName: 'Lina' });
  const as = (who: Person, headers: Record<string, string> = who.auth) => async (method: string, path: string, body?: unknown, version?: number, key: Record<string, string> = idem()): Promise<Response> => {
    const all = { ...headers, ...key, ...(version ? { 'if-match': String(version) } : {}) };
    return h.app.request(path, body === undefined ? { method, headers: all } : json(body, all, method));
  };
  const send = as(lina);
  const ok = async (method: string, path: string, body?: unknown, version?: number): Promise<Loose> => {
    const res = await send(method, path, body, version);
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return read(res);
  };
  const goal = async (body: Record<string, unknown> = {}) => (await ok('POST', '/v1/savings-goals', { ...TRIP, ...body })).goal as Loose;
  const setAside = (id: string, body: Record<string, unknown> = {}) => ok('POST', `/v1/savings-goals/${id}/entries`, { kind: 'MONTH', amount: '450.00', ...body });
  const list = () => ok('GET', '/v1/savings-goals');
  const onYou = as(lina, lina.on(lina.personalId));
  const expense = async (occurredOn: string, amount: string, currency = 'ILS') => {
    const res = await onYou('POST', '/v1/expenses', { occurredOn, amount, currency, title: 'x' });
    expect(res.status).toBe(201);
    return (await read(res)).id as string;
  };
  const received = async (occurredOn: string, amount: string, currency = 'ILS') => expect((await onYou('POST', '/v1/income', { kind: 'received', amount, currency, occurredOn })).status).toBe(201);
  /** Three full usual months: 10,000 in, `spent` out. */
  const history = async (spent = '8000.00') => {
    for (const m of ['2026-09', '2026-10', '2026-11']) {
      await received(`${m}-01`, '10000.00');
      await expense(`${m}-05`, spent);
    }
  };
  return { h, lina, as, send, ok, goal, setAside, list, expense, received, history, onYou };
}
const refusal = async (res: Response) => { const { error } = await read(res); return `${res.status} ${error.details?.reason ?? error.code}`; };

describe('the switch', () => {
  it('off: 404 on every route whatever the credential, and /v1/me does not name it', async () => {
    const w = await world({ savingsGoals: false });
    for (const endpoint of SAVINGS_GOAL_ENDPOINTS) {
      const [method, path] = endpoint.split(' ') as [string, string];
      expect((await w.send(method, path.replace(/:\w+/g, randomUUID()), method === 'GET' || method === 'DELETE' ? undefined : {})).status, endpoint).toBe(404);
    }
    expect((await w.ok('GET', '/v1/me')).user.features).not.toContain('savings_goals');
  });
  it('on: /v1/me names savings_goals and nothing else changes', async () => {
    const w = await world();
    const features = (await w.ok('GET', '/v1/me')).user.features as string[];
    expect(features).toContain('savings_goals');
    const off = accountantHarness({ store: w.h.store, fxRates: RATES });
    off.setNow(DECEMBER);
    expect((await read(await off.app.request('/v1/me', { headers: w.lina.auth }))).user.features).toEqual(features.filter((f) => f !== 'savings_goals'));
  });
  it('config: false unless SAVINGS_GOALS=true', () => {
    const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db', MUTABA3A_ADMIN_TOKEN: 'x'.repeat(32), API_KEY_ENVIRONMENT: 'test', SESSION_TOKEN_PEPPER: 's'.repeat(32) };
    expect([loadConfig(base).SAVINGS_GOALS, loadConfig({ ...base, SAVINGS_GOALS: 'true' }).SAVINGS_GOALS]).toEqual([false, true]);
  });
});

describe('a goal', () => {
  it('is set with a date: ₪450 a month, 49% saved, and it is the main one', async () => {
    const w = await world();
    const { goal, month } = await w.ok('POST', '/v1/savings-goals', TRIP);
    expect(goal).toMatchObject({
      name: 'Istanbul', kind: 'TRIP', main: true, position: 0, state: 'ACTIVE', currency: 'ILS', amount: '7000.00', opening: '3400.00', saved: '3400.00', remaining: '3600.00', percent: 49, targetDate: '2027-08-15', monthly: null,
      plan: { monthly: '450.00', monthsLeft: 8, finishMonth: '2027-08', expected: '3400.00', behind: '0.00' },
      thisMonth: { setAside: '0.00', done: false, skipped: false, suggested: '450.00', limited: false, basis: 'goal' }, bought: null, stillSetAsideOn: null, version: 1,
    });
    // Nothing is logged yet: the goal's own amount, and why.
    expect(month).toMatchObject({ month: '2026-12', currency: 'ILS', basis: null, reason: 'NO_HISTORY', left: null, setAside: '0.00' });
  });
  it('with a monthly amount instead, the finish is computed; with neither, there is no plan', async () => {
    const w = await world();
    expect(await w.goal({ targetDate: null, monthly: '450.00' })).toMatchObject({ targetDate: null, monthly: '450.00', plan: { monthly: '450.00', monthsLeft: 8, finishMonth: '2027-08' } });
    expect(await w.goal({ targetDate: undefined, opening: undefined })).toMatchObject({ opening: '0.00', plan: null, thisMonth: { suggested: null }, main: false, position: 1 });
  });
  it.each([
    [{ amount: '0.00' }, '422 AMOUNT_INVALID'],
    [{ amount: '1.234' }, '422 AMOUNT_INVALID'],
    [{ opening: '-1.00' }, '422 AMOUNT_INVALID'],
    [{ monthly: '450.00' }, '422 DATE_OR_MONTHLY'],
    [{ targetDate: '2026-12-09' }, '422 DATE_PAST'],
    [{ targetDate: '2027-02-30' }, '422 DATE_INVALID'],
    [{ targetDate: '9999-01-01' }, '422 PLAN_TOO_LONG'],
    [{ targetDate: null, monthly: '0.01' }, '422 PLAN_TOO_LONG'],
    [{ currency: 'GBP' }, '422 VALIDATION_FAILED'],
    [{ name: ' ' }, '422 VALIDATION_FAILED'],
    [{ saved: '1.00' }, '422 VALIDATION_FAILED'],
  ])('refuses %j', async (over, want) => {
    const w = await world();
    const res = await w.send('POST', '/v1/savings-goals', { ...TRIP, ...over });
    expect(res.status).toBe(422);
    if (!want.endsWith('VALIDATION_FAILED')) expect(await refusal(res)).toBe(want);
  });
  it('has no plan limit', async () => {
    const w = await world();
    for (let i = 0; i < 30; i++) await w.goal({ name: `Goal ${i}` });
    expect((await w.list()).goals).toHaveLength(30);
  });
  it('is changed at the version read; a new plan starts the line again', async () => {
    const w = await world();
    const { id } = await w.goal();
    w.h.setNow(new Date('2027-01-10T09:00:00Z'));
    const late = (await w.list()).goals[0];
    expect(late.plan).toEqual({ monthly: '520.00', monthsLeft: 7, finishMonth: '2027-08', expected: '3850.00', behind: '450.00' });
    // The three ways on, from the wireframe.
    const { goal: moved } = await w.ok('PATCH', `/v1/savings-goals/${id}`, { targetDate: '2027-09-15' }, 1);
    expect(moved).toMatchObject({ version: 2, plan: { monthly: '450.00', finishMonth: '2027-09', behind: '0.00' } });
    expect(await refusal(await w.send('PATCH', `/v1/savings-goals/${id}`, { name: 'x' }, 1))).toBe('409 VERSION_MISMATCH');
    const { goal: smaller } = await w.ok('PATCH', `/v1/savings-goals/${id}`, { targetDate: '2027-08-15', amount: '6550.00' }, 2);
    expect(smaller.plan).toMatchObject({ monthly: '450.00', finishMonth: '2027-08' });
    const { goal: monthly } = await w.ok('PATCH', `/v1/savings-goals/${id}`, { monthly: '1000.00' }, 3);
    expect(monthly).toMatchObject({ targetDate: null, monthly: '1000.00', plan: { monthsLeft: 4, finishMonth: '2027-05' } });
    expect((await w.send('PATCH', `/v1/savings-goals/${id}`, { name: 'x' })).status).toBe(422);
  });
  it('a past date doesn’t stop other changes', async () => {
    const w = await world();
    const { id } = await w.goal({ targetDate: '2026-12-31' });
    w.h.setNow(new Date('2027-02-10T09:00:00Z'));
    expect((await w.ok('PATCH', `/v1/savings-goals/${id}`, { name: 'Late' }, 1)).goal).toMatchObject({ name: 'Late', plan: { monthsLeft: 1, monthly: '3600.00' } });
  });
  it('pauses, closes, reopens, moves and goes', async () => {
    const w = await world();
    const [a, b] = [await w.goal({ name: 'A' }), await w.goal({ name: 'B' })];
    expect((await w.ok('PATCH', `/v1/savings-goals/${b.id}`, { position: 0 }, 1)).goal).toMatchObject({ main: true });
    expect((await w.list()).goals.map((g: Loose) => [g.name, g.main])).toEqual([['B', true], ['A', false]]);
    expect((await w.ok('PATCH', `/v1/savings-goals/${b.id}`, { state: 'PAUSED' }, 2)).goal).toMatchObject({ state: 'PAUSED', plan: null, thisMonth: { suggested: null } });
    expect((await w.ok('PATCH', `/v1/savings-goals/${b.id}`, { state: 'CLOSED' }, 3)).goal).toMatchObject({ state: 'CLOSED', main: false, position: null });
    expect((await w.list()).goals.map((g: Loose) => [g.name, g.main])).toEqual([['A', true], ['B', false]]);
    expect((await w.ok('PATCH', `/v1/savings-goals/${b.id}`, { state: 'ACTIVE' }, 4)).goal).toMatchObject({ position: 1, plan: { monthly: '450.00' } });
    expect(await refusal(await w.send('DELETE', `/v1/savings-goals/${a.id}`, undefined, 9))).toBe('409 VERSION_MISMATCH');
    expect(await w.ok('DELETE', `/v1/savings-goals/${a.id}`, undefined, 1)).toEqual({ id: a.id });
    expect((await w.send('GET', `/v1/savings-goals/${a.id}`)).status).toBe(404);
  });
});

describe('money set aside', () => {
  it('confirms the month once, and undoes it', async () => {
    const w = await world();
    const { id } = await w.goal();
    const { goal, entry } = await w.setAside(id);
    expect(entry).toMatchObject({ kind: 'MONTH', amount: '450.00', occurredOn: '2026-12-10', original: null });
    expect(goal).toMatchObject({ saved: '3850.00', percent: 55, version: 1, plan: { monthly: '450.00' }, thisMonth: { setAside: '450.00', done: true, suggested: '0.00' } });
    const again = await w.send('POST', `/v1/savings-goals/${id}/entries`, { kind: 'MONTH', amount: '450.00' });
    expect((await read(again)).error.details).toEqual({ reason: 'MONTH_DONE', entryId: entry.id });
    expect((await w.ok('GET', `/v1/savings-goals/${id}`)).entries).toEqual([entry]);
    expect((await w.ok('DELETE', `/v1/savings-goals/${id}/entries/${entry.id}`)).goal).toMatchObject({ saved: '3400.00', thisMonth: { done: false, suggested: '450.00' } });
  });
  it('sent twice with one key, it is kept once: the answer is the first one', async () => {
    const w = await world();
    const { id } = await w.goal();
    const key = idem();
    const body = { kind: 'ADD', amount: '100.00' };
    const [first, second] = [await w.send('POST', `/v1/savings-goals/${id}/entries`, body, undefined, key), await w.send('POST', `/v1/savings-goals/${id}/entries`, body, undefined, key)];
    expect([first.status, second.status, second.headers.get('idempotent-replayed')]).toEqual([201, 201, 'true']);
    expect(await second.json()).toEqual(await first.json());
    expect((await w.ok('GET', `/v1/savings-goals/${id}`)).entries).toHaveLength(1);
  });
  it('every write needs an Idempotency-Key', async () => {
    const w = await world();
    const { id } = await w.goal();
    for (const [method, path, body] of [['POST', '', TRIP], ['PATCH', `/${id}`, { name: 'x' }], ['DELETE', `/${id}`], ['POST', `/${id}/entries`, { kind: 'ADD', amount: '1.00' }], ['DELETE', `/${id}/entries/${randomUUID()}`], ['POST', `/${id}/bought`, { expenseId: randomUUID() }], ['DELETE', `/${id}/bought`]] as const) {
      expect((await w.send(method, `/v1/savings-goals${path}`, body, 1, {})).status, `${method} ${path}`).toBe(422);
    }
  });
  it('is taken out, never below zero', async () => {
    const w = await world();
    const { id } = await w.goal({ opening: '100.00' });
    expect(await refusal(await w.send('POST', `/v1/savings-goals/${id}/entries`, { kind: 'TAKE_OUT', amount: '100.01' }))).toBe('422 SAVED_BELOW_ZERO');
    expect((await w.setAside(id, { kind: 'TAKE_OUT', amount: '100.00' }))).toMatchObject({ entry: { amount: '-100.00' }, goal: { saved: '0.00' } });
    expect(await refusal(await w.send('PATCH', `/v1/savings-goals/${id}`, { opening: '99.00' }, 1))).toBe('422 SAVED_BELOW_ZERO');
  });
  it.each([
    [{ amount: '0.00' }, '422 AMOUNT_INVALID'],
    [{ amount: '-5.00' }, '422 AMOUNT_INVALID'],
    [{ occurredOn: '2026-12-12' }, '422 DATE_FUTURE'],
    [{ occurredOn: '2026-02-30' }, '422 DATE_INVALID'],
    [{ currency: 'USD', amount: '0.001' }, '422 AMOUNT_INVALID'],
  ])('refuses %j', async (over, want) => {
    const w = await world();
    const { id } = await w.goal();
    expect(await refusal(await w.send('POST', `/v1/savings-goals/${id}/entries`, { kind: 'ADD', amount: '1.00', ...over }))).toBe(want);
  });
  it('in another currency: converted, and kept as typed with its rate, source and date (ADR-004)', async () => {
    const w = await world();
    const { id } = await w.goal();
    const { entry, goal } = await w.setAside(id, { kind: 'ADD', amount: '100.00', currency: 'USD' });
    expect(entry).toMatchObject({ amount: '400.00', original: { amount: '100.00', currency: 'USD', rate: { rate: 0.25, source: 'ECB', date: '2026-12-09' } } });
    expect(goal.saved).toBe('3800.00');
    expect((await w.setAside(id, { kind: 'TAKE_OUT', amount: '10.00', currency: 'USD' })).entry).toMatchObject({ amount: '-40.00', original: { amount: '-10.00' } });
    const none = await world({ fxRates: null });
    const other = await none.goal();
    expect(await refusal(await none.send('POST', `/v1/savings-goals/${other.id}/entries`, { kind: 'ADD', amount: '1.00', currency: 'USD' }))).toBe('503 FX_RATES_UNAVAILABLE');
  });
  it('is never spending and never income: every total stays as it was', async () => {
    const w = await world();
    await w.history();
    const totals = async () => Promise.all([
      w.onYou('GET', '/v1/summaries/expenses?from=2026-12-01&to=2026-12-31').then((r) => r.text()),
      w.onYou('GET', '/v1/summaries/activity?from=2026-12-01&to=2026-12-31').then((r) => r.text()),
      w.send('GET', '/v1/summaries/verdict?from=2026-12-01&to=2026-12-31').then((r) => r.text()),
      w.send('GET', '/v1/entries').then((r) => r.text()),
    ]);
    const before = await totals();
    expect(before.every((t) => !t.includes('"error"'))).toBe(true);
    const { id } = await w.goal();
    await w.setAside(id);
    await w.setAside(id, { kind: 'TAKE_OUT', amount: '50.00' });
    expect(await totals()).toEqual(before);
  });
  it('reaching the amount says REACHED, and taking some back undoes that', async () => {
    const w = await world();
    const { id } = await w.goal();
    expect((await w.setAside(id, { kind: 'ADD', amount: '3600.00' })).goal).toMatchObject({ state: 'REACHED', percent: 100, remaining: '0.00', plan: null });
    expect((await w.setAside(id, { kind: 'TAKE_OUT', amount: '1.00' })).goal).toMatchObject({ state: 'ACTIVE', percent: 99 });
  });
});

describe('a skipped month (MUT-2458)', () => {
  it('asks for nothing, is undone, and gives its place to the month’s money', async () => {
    const w = await world();
    const { id } = await w.goal();
    const { goal, entry } = await w.ok('POST', `/v1/savings-goals/${id}/entries`, { kind: 'SKIP' });
    expect(entry).toMatchObject({ kind: 'SKIP', amount: '0.00', occurredOn: '2026-12-10', original: null });
    expect(goal).toMatchObject({ saved: '3400.00', version: 1, thisMonth: { setAside: '0.00', done: false, skipped: true, suggested: '0.00', limited: false } });
    const again = await w.send('POST', `/v1/savings-goals/${id}/entries`, { kind: 'SKIP' });
    expect((await read(again)).error.details).toEqual({ reason: 'MONTH_DONE', entryId: entry.id });
    expect((await w.ok('DELETE', `/v1/savings-goals/${id}/entries/${entry.id}`)).goal.thisMonth).toMatchObject({ skipped: false, suggested: '450.00' });
    await w.ok('POST', `/v1/savings-goals/${id}/entries`, { kind: 'SKIP' });
    expect((await w.setAside(id)).goal).toMatchObject({ saved: '3850.00', thisMonth: { done: true, skipped: false } });
    expect((await w.ok('GET', `/v1/savings-goals/${id}`)).entries.map((e: Loose) => e.kind)).toEqual(['MONTH']);
    expect(await refusal(await w.send('POST', `/v1/savings-goals/${id}/entries`, { kind: 'SKIP' }))).toBe('409 MONTH_DONE');
  });
  it('leaves what remains to the next goal', async () => {
    const w = await world();
    await w.history('9400.00');
    const [main] = [await w.goal(), await w.goal({ name: 'Car', kind: 'CAR' })];
    await w.ok('POST', `/v1/savings-goals/${main.id}/entries`, { kind: 'SKIP' });
    const { goals, month } = await w.list();
    expect(goals.map((g: Loose) => g.thisMonth.suggested)).toEqual(['0.00', '450.00']);
    expect(month).toMatchObject({ setAside: '0.00', left: '600.00' });
  });
  it('"Leave it as it is": a skip in the month that closed ends behind, until another month closes with nothing', async () => {
    const w = await world();
    const { id } = await w.goal();
    const behind = async () => (await w.list()).goals[0].plan.behind;
    w.h.setNow(new Date('2027-01-10T09:00:00Z'));
    expect(await behind()).toBe('450.00');
    expect((await w.ok('POST', `/v1/savings-goals/${id}/entries`, { kind: 'SKIP', occurredOn: '2026-12-31' })).goal).toMatchObject({ plan: { expected: '3400.00', behind: '0.00' }, thisMonth: { skipped: false, suggested: '520.00' } });
    w.h.setNow(new Date('2027-02-10T09:00:00Z'));
    expect(await behind()).toBe('450.00');
  });
  it.each([
    [{ kind: 'SKIP', amount: '1.00' }, '422 AMOUNT_INVALID'],
    [{ kind: 'SKIP', currency: 'USD' }, '422 AMOUNT_INVALID'],
    [{ kind: 'SKIP', occurredOn: '2026-12-12' }, '422 DATE_FUTURE'],
    [{ kind: 'MONTH' }, '422 AMOUNT_INVALID'],
  ])('refuses %j', async (body, want) => {
    const w = await world();
    const { id } = await w.goal();
    expect(await refusal(await w.send('POST', `/v1/savings-goals/${id}/entries`, body))).toBe(want);
  });
});

describe('"Is it still set aside?" (MUT-2458)', () => {
  it('keeps the last answer, never an earlier one, and leaves the plan alone', async () => {
    const w = await world();
    const { id } = await w.goal();
    w.h.setNow(new Date('2027-01-10T09:00:00Z'));
    const answer = async (stillSetAsideOn: string, version: number) => (await w.ok('PATCH', `/v1/savings-goals/${id}`, { stillSetAsideOn }, version)).goal;
    expect(await answer('2027-01-10', 1)).toMatchObject({ stillSetAsideOn: '2027-01-10', version: 2, plan: { behind: '450.00' } });
    expect(await answer('2027-01-02', 2)).toMatchObject({ stillSetAsideOn: '2027-01-10' });
    expect(await refusal(await w.send('PATCH', `/v1/savings-goals/${id}`, { stillSetAsideOn: '2027-01-12' }, 3))).toBe('422 DATE_FUTURE');
    expect(await refusal(await w.send('PATCH', `/v1/savings-goals/${id}`, { stillSetAsideOn: '2026-02-30' }, 3))).toBe('422 DATE_INVALID');
  });
});

describe('what remains of the month', () => {
  it('usual income less usual spending; setting money aside lowers it', async () => {
    const w = await world();
    await w.history();
    const { id } = await w.goal();
    expect((await w.list()).month).toMatchObject({ basis: 'history', reason: null, monthsUsed: 3, income: '10000.00', spending: '8000.00', setAside: '0.00', left: '2000.00', rates: null });
    expect((await w.setAside(id)).month).toMatchObject({ setAside: '450.00', left: '1550.00' });
  });
  it('what came in, was spent and set aside so far, per currency, only when asked for (MUT-2455)', async () => {
    const w = await world();
    const { id } = await w.goal();
    await w.received('2026-11-20', '999.00');
    await w.received('2026-12-01', '5000.00');
    await w.received('2026-12-02', '200.00', 'USD');
    await w.expense('2026-12-03', '1200.00');
    const hotel = await w.expense('2026-12-04', '3000.00');
    await w.setAside(id);
    expect(await w.list()).not.toHaveProperty('soFar');
    const soFar = async () => (await w.ok('GET', '/v1/savings-goals?soFar=true')).soFar;
    const usd = { currency: 'USD', cameIn: '200.00', spent: '0.00', setAside: '0.00', left: '200.00' };
    expect(await soFar()).toEqual([{ currency: 'ILS', cameIn: '5000.00', spent: '4200.00', setAside: '450.00', left: '350.00' }, usd]);
    // The goal paid for the hotel with money set aside before: it isn't taken from what is left a second time.
    await w.ok('POST', `/v1/savings-goals/${id}/bought`, { expenseId: hotel }, 1);
    expect(await soFar()).toEqual([{ currency: 'ILS', cameIn: '5000.00', spent: '1200.00', setAside: '450.00', left: '3350.00' }, usd]);
  });
  it('several goals together never pass it: the main one is filled first', async () => {
    const w = await world();
    await w.history('9400.00');
    const [main, car] = [await w.goal(), await w.goal({ name: 'Car', kind: 'CAR' })];
    const now = async () => Object.fromEntries((await w.list()).goals.map((g: Loose) => [g.name, [g.thisMonth.suggested, g.thisMonth.limited, g.thisMonth.basis]]));
    expect(await now()).toEqual({ Istanbul: ['450.00', false, 'history'], Car: ['150.00', true, 'history'] });
    // Confirming the main goal leaves the other what it had: 600 less 450.
    await w.setAside(main.id);
    expect(await now()).toEqual({ Istanbul: ['0.00', false, 'history'], Car: ['150.00', true, 'history'] });
    await w.setAside(car.id, { amount: '150.00' });
    expect((await w.list()).month.left).toBe('0.00');
  });
  it('too little history: each goal’s own amount, and the reason', async () => {
    const w = await world();
    await w.received('2026-11-01', '10000.00');
    await w.expense('2026-11-05', '9999.00');
    await w.goal();
    await w.goal({ name: 'Car' });
    const { goals, month } = await w.list();
    expect(month).toMatchObject({ basis: null, reason: 'THIN_HISTORY', left: null });
    expect(goals.map((g: Loose) => g.thisMonth)).toEqual([1, 2].map(() => ({ setAside: '0.00', done: false, skipped: false, suggested: '450.00', limited: false, basis: 'goal' })));
  });
  it('an approved budget decides instead, with the money planned from the person’s business as income', async () => {
    const w = await world({ budget: true });
    const business = await businessOf(w.h, w.lina);
    const months = (amount: string) => ({ '2026-12': amount });
    const post = async (profile: string, lines: Loose[]) => {
      const res = await w.as(w.lina, w.lina.on(profile))('POST', '/v1/budgets', { fiscalYear: 2026, lines });
      expect(res.status).toBe(201);
      return (await read(res)).budget.id as string;
    };
    await post(business, [{ direction: 'TRANSFER', transferProfileId: w.lina.personalId, currency: 'ILS', amounts: months('9000.00') }]);
    const id = await post(w.lina.personalId, [{ direction: 'OUT', currency: 'ILS', amounts: months('8800.00') }]);
    await w.goal();
    expect((await w.list()).month.basis).toBeNull();
    expect((await w.onYou('POST', `/v1/budgets/${id}/approve`, undefined, 1)).status).toBe(200);
    const { goals, month } = await w.list();
    expect(month).toMatchObject({ basis: 'budget', income: '9000.00', spending: '8800.00', left: '200.00' });
    expect(goals[0].thisMonth).toMatchObject({ suggested: '200.00', limited: true, basis: 'budget' });
  });
  it('a goal in another currency draws on the same money, at the named rate', async () => {
    const w = await world();
    await w.history('9400.00');
    await w.goal({ currency: 'USD', amount: '800.00', opening: '0.00' });
    await w.goal({ name: 'Car' });
    const { goals, month } = await w.list();
    // 100 USD a month is 400 of the 600 left.
    expect(goals.map((g: Loose) => g.thisMonth.suggested)).toEqual(['100.00', '200.00']);
    expect(month.rates).toEqual({ date: '2026-12-09', source: 'ECB', stale: false, rates: [{ currency: 'USD', rate: 0.25 }] });
    const none = await world({ fxRates: null });
    await none.history();
    await none.goal({ currency: 'USD', amount: '800.00', opening: '0.00' });
    expect(await none.list()).toMatchObject({ month: { basis: null, reason: 'NO_RATE' }, goals: [{ thisMonth: { suggested: '100.00', basis: 'goal' } }] });
  });
});

describe('Bought it', () => {
  it('links the real expense, closes the goal, and the money counts once', async () => {
    const w = await world();
    await w.history();
    const { id } = await w.goal({ amount: '3600.00' });
    await w.setAside(id, { kind: 'MONTH', amount: '200.00' });
    const flight = await w.expense('2026-12-10', '4000.00');
    const summary = async () => (await w.onYou('GET', '/v1/summaries/expenses?from=2026-12-01&to=2026-12-31')).text();
    const before = await summary();
    const { goal, month } = await w.ok('POST', `/v1/savings-goals/${id}/bought`, { expenseId: flight }, 1);
    expect(goal).toMatchObject({ state: 'CLOSED', main: false, saved: '3600.00', bought: { expenseId: flight, covered: '3600.00', currency: 'ILS', rate: null }, version: 2 });
    // The expense is real spending and stays in its totals; what remains was lowered when the money was set aside.
    expect(await summary()).toBe(before);
    expect(month).toMatchObject({ setAside: '200.00', left: '1800.00', paidFromGoals: '3600.00' });
    // Next month, December's usual spending is without what the goal paid.
    w.h.setNow(new Date('2027-01-10T09:00:00Z'));
    await w.expense('2026-12-20', '7600.00');
    expect((await w.list()).month).toMatchObject({ monthsUsed: 4, spending: '8000.00' });
  });
  it('is undone', async () => {
    const w = await world();
    const { id } = await w.goal();
    const flight = await w.expense('2026-12-10', '4000.00');
    await w.ok('POST', `/v1/savings-goals/${id}/bought`, { expenseId: flight }, 1);
    expect(await refusal(await w.send('PATCH', `/v1/savings-goals/${id}`, { state: 'ACTIVE' }, 2))).toBe('409 GOAL_BOUGHT');
    expect(await refusal(await w.send('POST', `/v1/savings-goals/${id}/entries`, { kind: 'ADD', amount: '1.00' }))).toBe('409 GOAL_CLOSED');
    expect((await w.ok('DELETE', `/v1/savings-goals/${id}/bought`, undefined, 2)).goal).toMatchObject({ state: 'ACTIVE', main: true, bought: null });
    expect((await w.onYou('GET', `/v1/expenses/${flight}`)).status).toBe(200);
  });
  it('one goal per expense, an expense on You only, at the version read', async () => {
    const w = await world();
    const [a, b] = [await w.goal(), await w.goal()];
    const flight = await w.expense('2026-12-10', '4000.00');
    const business = await businessOf(w.h, w.lina);
    const elsewhere = (await read(await w.as(w.lina, w.lina.on(business))('POST', '/v1/expenses', { occurredOn: '2026-12-01', amount: '9.00', currency: 'ILS', title: 'x' }))).id;
    const buy = (id: string, expenseId: string, version = 1) => w.send('POST', `/v1/savings-goals/${id}/bought`, { expenseId }, version);
    expect(await refusal(await buy(a.id, elsewhere))).toBe('422 NOT_FOUND');
    expect(await refusal(await buy(a.id, flight, 5))).toBe('409 VERSION_MISMATCH');
    expect((await buy(a.id, flight)).status).toBe(200);
    expect(await refusal(await buy(b.id, flight))).toBe('409 EXPENSE_LINKED');
    expect(await refusal(await buy(a.id, flight, 2))).toBe('409 GOAL_BOUGHT');
  });
  it('in another currency, covered at the rate of that day; an expense deleted since covers nothing', async () => {
    const w = await world();
    const { id } = await w.goal();
    const flight = await w.expense('2026-12-10', '1000.00', 'USD');
    expect((await w.ok('POST', `/v1/savings-goals/${id}/bought`, { expenseId: flight }, 1)).goal.bought).toEqual({ expenseId: flight, covered: '850.00', currency: 'USD', rate: { rate: 0.25, source: 'ECB', date: '2026-12-09' } });
    const { version } = await read(await w.onYou('GET', `/v1/expenses/${flight}`));
    expect((await w.onYou('DELETE', `/v1/expenses/${flight}`, undefined, version)).status).toBeLessThan(300);
    expect((await w.list()).goals[0].bought).toMatchObject({ covered: '0.00', currency: null });
  });
});

describe('only the person (ADR-750 d6)', () => {
  it('goals are on You: another profile in the header is 404, even their own business', async () => {
    const w = await world();
    const business = await businessOf(w.h, w.lina);
    await w.goal();
    expect((await w.onYou('GET', '/v1/savings-goals')).status).toBe(200);
    expect((await w.as(w.lina, w.lina.on(business))('GET', '/v1/savings-goals')).status).toBe(404);
  });
  it('a co-owner, staff and an accountant find nothing, by the profile or by the goal', async () => {
    const w = await world({ accountantWrite: true });
    const business = await businessOf(w.h, w.lina);
    const { id } = await w.goal();
    const flight = await w.expense('2026-12-10', '4000.00');
    const accountant = await shared(w.h, w.lina, w.lina.personalId);
    expect((await w.h.app.request('/v1/expenses', { headers: accountant.on(w.lina.personalId) })).status).toBe(200);
    for (const who of [await coOwnerOf(w.h as never, business), await memberAs(w.h as never, business, 'BOOKKEEPER'), await memberAs(w.h as never, business, 'SUBMITTER'), accountant]) {
      const named = w.as(who, who.on(w.lina.personalId));
      const own = w.as(who);
      expect((await named('GET', '/v1/savings-goals')).status).toBe(404);
      expect((await read(await own('GET', '/v1/savings-goals'))).goals).toEqual([]);
      for (const send of [named, own]) {
        expect((await send('GET', `/v1/savings-goals/${id}`)).status).toBe(404);
        expect((await send('PATCH', `/v1/savings-goals/${id}`, { name: 'x' }, 1)).status).toBe(404);
        expect((await send('DELETE', `/v1/savings-goals/${id}`, undefined, 1)).status).toBe(404);
        expect((await send('POST', `/v1/savings-goals/${id}/entries`, { kind: 'ADD', amount: '1.00' })).status).toBe(404);
        expect((await send('POST', `/v1/savings-goals/${id}/bought`, { expenseId: flight }, 1)).status).toBe(404);
      }
    }
    expect((await w.list()).goals).toMatchObject([{ id, name: 'Istanbul', saved: '3400.00', version: 1 }]);
  });
  it('an API key and an agent’s token are 404 on every route, and no agent tool reaches the store', async () => {
    const w = await world();
    const key = await apiKeyOn(w.h as never);
    const agent = { authorization: `Bearer mat_${'a'.repeat(43)}` };
    for (const endpoint of SAVINGS_GOAL_ENDPOINTS) {
      const [method, path] = endpoint.split(' ') as [string, string];
      for (const headers of [key, agent]) expect((await w.as(w.lina, headers)(method, path.replace(/:\w+/g, randomUUID()), method === 'GET' || method === 'DELETE' ? undefined : {}, 1)).status, endpoint).toBe(404);
    }
    expect(Object.keys(STORE_ACCESS.savingsGoals).filter((m) => AGENT_STORE_METHODS.has(`savingsGoals.${m}`))).toEqual([]);
  });
  it('the audit trail names no goal, amount or date', async () => {
    const w = await world();
    const { id } = await w.goal();
    await w.setAside(id);
    await w.ok('PATCH', `/v1/savings-goals/${id}`, { name: 'Secret', amount: '7100.00' }, 1);
    const events = (w.h.store as unknown as { events: Array<{ action: string; metadata: unknown }> }).events.filter((e) => e.action.startsWith('savings_goal.'));
    expect(events.map((e) => [e.action, e.metadata])).toEqual([['savings_goal.created', { kind: 'TRIP' }], ['savings_goal.entry_added', { kind: 'MONTH' }], ['savings_goal.updated', { fields: ['amount', 'name'] }]]);
  });
});

describe('the person’s data', () => {
  it('their records file holds the goals and the entries, as typed', async () => {
    const w = await world();
    const { id } = await w.goal();
    await w.setAside(id, { kind: 'ADD', amount: '100.00', currency: 'USD' });
    const res = await w.onYou('GET', '/v1/records-export');
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('"savingsGoals"');
    for (const kept of [id, 'Istanbul', '0.25000000', '2026-12-09']) expect(text).toContain(kept);
  });
});
