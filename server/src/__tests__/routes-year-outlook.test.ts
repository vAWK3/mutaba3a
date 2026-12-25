import { describe, expect, it } from 'vitest';
import { CachedFxRates } from '../fx-rates.js';
import { accountantHarness, idem, json, person, read, type Loose } from './helpers/accountants.js';

/** MUT-2463 (ADR-778): the outlook over the routes, at 10 December 2026. */
const DECEMBER = new Date('2026-12-10T09:00:00Z');
const RATES = new CachedFxRates({ source: { latest: async () => ({ rateDate: '2026-12-09', perEur: { USD: 1, ILS: 4 } }) }, ttlMs: 60_000, now: () => DECEMBER });

async function world(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ yourYear: true, savingsGoals: true, ownWithdrawals: true, fxRates: RATES, ...over });
  h.setNow(DECEMBER);
  const lina = await person(h, { displayName: 'Lina' });
  const send = async (method: string, path: string, body?: unknown, headers: Record<string, string> = lina.auth): Promise<Loose> => {
    const res = await h.app.request(path, body === undefined ? { method, headers: { ...headers, ...idem() } } : json(body, { ...headers, ...idem() }, method));
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return read(res);
  };
  const you = lina.on(lina.personalId);
  const expense = (occurredOn: string, amount: string) => send('POST', '/v1/expenses', { occurredOn, amount, currency: 'ILS', title: 'x' }, you);
  return { h, lina, send, expense, year: () => send('GET', '/v1/year-outlook') };
}

describe('GET /v1/year-outlook', () => {
  it('nothing logged: 200, twelve months and the reasons', async () => {
    const w = await world();
    const o = await w.year();
    expect(o).toMatchObject({ currency: 'ILS', reasons: ['NO_HISTORY', 'NO_INCOME'], monthsUsed: 0, needed: { month: { from: '0.00', to: null } }, payYourself: null, rates: null });
    expect(o.months).toHaveLength(12);
    expect(o.months[0]).toMatchObject({ month: '2027-01', tight: false, base: { comesIn: null, left: null } });
  });

  it('adds spending, yearly costs and goals, converts with a dated rate, and follows an edited entry', async () => {
    const w = await world();
    const ids: string[] = [];
    for (const m of ['2026-09', '2026-10', '2026-11']) ids.push((await w.expense(`${m}-05`, '8200.00')).id);
    const cost = { kind: 'COST', name: 'School', currency: 'USD', amount: '1000.00', intervalMonths: 12, startMonth: '2027-09' };
    const { item } = await w.send('POST', '/v1/regular-items', cost);
    await w.send('POST', '/v1/regular-items', { kind: 'INCOME', name: 'Salary', currency: 'ILS', amount: '9000.00', intervalMonths: 1, startMonth: '2026-12' });
    const { goal } = await w.send('POST', '/v1/savings-goals', { name: 'Istanbul', kind: 'TRIP', currency: 'ILS', amount: '7000.00', opening: '3400.00', targetDate: '2027-08-15' });
    const o = await w.year();
    expect(o.reasons).toEqual([]);
    // December still asks for its 450, so the year holds the other seven.
    expect(o.needed.base).toMatchObject({ everyday: { from: '98400.00', to: '98400.00' }, yearly: { from: '4000.00' }, goals: { from: '3150.00' }, total: { from: '105550.00' } });
    expect(o.rates).toMatchObject({ date: '2026-12-09', source: 'ECB', rates: [{ currency: 'USD', rate: 0.25 }] });
    expect(o.months.filter((m: Loose) => m.tight).map((m: Loose) => [m.month, m.costs.map((c: Loose) => c.itemId)])).toEqual([['2027-09', [item.id]]]);
    expect(o.months[7].goalsDue).toEqual([goal.id]);

    await w.h.app.request(`/v1/expenses/${ids[2]}`, { method: 'DELETE', headers: { ...w.lina.on(w.lina.personalId), ...idem(), 'if-match': '1' } });
    expect((await w.year()).reasons).toContain('IRREGULAR_SPENDING');
  });

  it('is their own only, and off with the switch', async () => {
    const w = await world();
    const omar = await person(w.h, { displayName: 'Omar' });
    expect((await w.h.app.request('/v1/year-outlook', { headers: omar.on(w.lina.personalId) })).status).toBe(404);
    const off = await world({ yourYear: false });
    expect((await off.h.app.request('/v1/year-outlook', { headers: off.lina.auth })).status).toBe(404);
  });
});
