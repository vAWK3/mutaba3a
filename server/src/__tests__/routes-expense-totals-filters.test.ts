import { describe, expect, it } from 'vitest';
import type { ExpenseCreditInRange } from '../repositories/ports.js';
import { businessOf, idem, issuingHarness, json, person, read, type Loose } from './helpers/accountants.js';
import { withSpendCredits } from '../summaries/spend-credits.js';

/** MUT-2539: the Expenses page's "spent" follows the supplier and category filters; a supplier's credit comes off only its own. */
describe('withSpendCredits by supplier and category (MUT-2539)', () => {
  const credit = (vendorId: string, categoryId: string) => ({ currency: 'ILS', amountMinor: 100n, appliedOn: '2026-11-02', categoryId, customerId: null, projectId: null, vendorId }) as ExpenseCreditInRange;
  const credits = [credit('v1', 'c1'), credit('v2', 'c1'), credit('v1', 'c2')];

  it('keeps the credits the filters keep, all of them without one', () => {
    expect(withSpendCredits([], credits)).toHaveLength(3);
    expect(withSpendCredits([], credits, { vendorId: 'v1' })).toHaveLength(2);
    expect(withSpendCredits([], credits, { vendorId: 'v1', categoryId: 'c1' })).toHaveLength(1);
  });
});

describe('GET /v1/summaries/expenses and /payables by supplier and category (MUT-2539)', () => {
  it('adds up only what the filters keep, and refuses a malformed id', async () => {
    const h = issuingHarness({});
    const owner = await person(h);
    const on = owner.on(await businessOf(h, owner, 'Barmajiyat'));
    const post = async (path: string, body: Loose) => {
      const res = await h.app.request(path, json(body, { ...on, ...idem() }));
      expect(res.status, await res.clone().text()).toBeLessThan(300);
      return read(res);
    };
    const get = async (path: string) => read(await h.app.request(path, { headers: on }));
    const fuel = await post('/v1/expense-categories', { name: 'Fuel' });
    await post('/v1/expenses', { occurredOn: '2026-11-02', amount: '10.00', currency: 'ILS', vendor: 'Paz', categoryId: fuel.id });
    await post('/v1/expenses', { occurredOn: '2026-11-03', amount: '25.00', currency: 'ILS', vendor: 'Paz' });
    await post('/v1/expenses', { occurredOn: '2026-11-03', amount: '7.00', currency: 'ILS', vendor: 'Osem' });
    const paz = (await get('/v1/suppliers/overview')).items.find((s: Loose) => s.name === 'Paz').vendorId as string;
    const spent = async (query: string) => (await get(`/v1/summaries/expenses?from=2026-11-01&to=2026-11-30${query}`)).currencies.map((c: Loose) => c.total);
    expect(await spent('')).toEqual(['42.00']);
    expect(await spent(`&vendorId=${paz}`)).toEqual(['35.00']);
    expect(await spent(`&vendorId=${paz}&categoryId=${fuel.id}`)).toEqual(['10.00']);
    expect((await h.app.request('/v1/summaries/expenses?vendorId=nope', { headers: on })).status).toBe(422);
    expect((await h.app.request('/v1/summaries/payables?vendorId=nope', { headers: on })).status).toBe(422);
  });
});
