import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { REGULAR_ITEM_ENDPOINTS } from '../regular-items/access.js';
import { accountantHarness, idem, json, person, read, type Loose, type Person } from './helpers/accountants.js';
import { apiKeyOn } from './helpers/payroll.js';

/** MUT-2462 (epic MUT-2447, ADR-777): regular items over the routes, at 10 December 2026. */
const DECEMBER = new Date('2026-12-10T09:00:00Z');
const RENT = { kind: 'COST', name: 'Rent', currency: 'ILS', amount: '4200.00', intervalMonths: 1, startMonth: '2026-12' };

async function world(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ yourYear: true, ...over });
  h.setNow(DECEMBER);
  const lina = await person(h, { displayName: 'Lina' });
  const as = (who: Person, headers: Record<string, string> = who.auth) => async (method: string, path: string, body?: unknown, version?: number): Promise<Response> => {
    const all = { ...headers, ...idem(), 'accept-language': 'en', ...(version ? { 'if-match': String(version) } : {}) };
    return h.app.request(path, body === undefined ? { method, headers: all } : json(body, all, method));
  };
  const send = as(lina);
  const ok = async (method: string, path: string, body?: unknown, version?: number): Promise<Loose> => {
    const res = await send(method, path, body, version);
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return read(res);
  };
  const add = async (body: Record<string, unknown> = {}) => (await ok('POST', '/v1/regular-items', { ...RENT, ...body })).item as Loose;
  const list = () => ok('GET', '/v1/regular-items');
  const onYou = as(lina, lina.on(lina.personalId));
  const expense = async (occurredOn: string, amount: string, vendor = 'Landlord') => expect((await onYou('POST', '/v1/expenses', { occurredOn, amount, currency: 'ILS', title: 'x', vendor })).status).toBe(201);
  const received = async (occurredOn: string, amount: string) => expect((await onYou('POST', '/v1/income', { kind: 'received', amount, currency: 'ILS', occurredOn })).status).toBe(201);
  const history = async () => {
    for (const m of ['2026-09', '2026-10', '2026-11']) {
      await expense(`${m}-01`, '4200.00');
      await received(`${m}-05`, '9000.00');
    }
  };
  return { h, lina, as, send, ok, add, list, expense, received, history };
}
const refusal = async (res: Response) => { const { error } = await read(res); return `${res.status} ${error.details?.reason ?? error.code}`; };

describe('who reaches it', () => {
  it('off: 404 everywhere, and /v1/me does not name it; on: it does', async () => {
    const off = await world({ yourYear: false });
    for (const endpoint of REGULAR_ITEM_ENDPOINTS) {
      const [method, path] = endpoint.split(' ') as [string, string];
      expect((await off.send(method, path.replace(/:\w+/g, randomUUID()), method === 'GET' || method === 'DELETE' ? undefined : {})).status, endpoint).toBe(404);
    }
    expect((await off.ok('GET', '/v1/me')).user.features).not.toContain('your_year');
    expect((await (await world()).ok('GET', '/v1/me')).user.features).toContain('your_year');
  });

  it('their own You only: another person, a business and an API key find nothing', async () => {
    const w = await world();
    const item = await w.add();
    const omar = await person(w.h, { displayName: 'Omar' });
    expect((await read(await w.as(omar)('GET', '/v1/regular-items'))).items).toEqual([]);
    expect((await w.as(omar)('DELETE', `/v1/regular-items/${item.id}`, undefined, 1)).status).toBe(404);
    expect((await w.as(omar, omar.on(w.lina.personalId))('GET', '/v1/regular-items')).status).toBe(404);
    const key = await apiKeyOn(w.h as never);
    expect((await w.h.app.request('/v1/regular-items', { headers: key })).status).toBe(404);
  });
});

describe('suggestions', () => {
  it('come from three months, named and explained, and go once added', async () => {
    const w = await world();
    await w.history();
    const { suggestions } = await w.list();
    expect(suggestions).toMatchObject([
      { kind: 'COST', name: 'Landlord', amount: '4200.00', upTo: null, intervalMonths: 1, startMonth: '2026-12', basedOn: { kind: 'SUPPLIER', months: ['2026-09', '2026-10', '2026-11'] } },
      { kind: 'INCOME', name: null, amount: '9000.00', basedOn: { kind: 'RECEIVED' } },
    ]);
    const { key, basedOn, ...rent } = suggestions[0];
    expect(basedOn).toBeDefined();
    const body = { ...rent, suggestionKey: key };
    const { item } = await w.ok('POST', '/v1/regular-items', body);
    expect(item).toMatchObject({ name: 'Landlord', thisMonth: { logged: null } });
    expect((await w.list()).suggestions.map((s: Loose) => s.kind)).toEqual(['INCOME']);
    expect(await refusal(await w.send('POST', '/v1/regular-items', body))).toBe('409 ALREADY_ADDED');
    // Paid this month: what was logged stands in place of the plan.
    await w.expense('2026-12-02', '4250.00');
    expect((await w.list()).items[0].thisMonth).toEqual({ logged: '4250.00' });
  });

  it('put away stay away, also after their item is removed, and can be brought back', async () => {
    const w = await world();
    await w.history();
    const [cost, income] = (await w.list()).suggestions;
    await w.ok('PUT', '/v1/regular-items/dismissed', { key: income.key, dismissed: true });
    const { key, basedOn, ...facts } = cost;
    expect(basedOn).toBeDefined();
    const { item } = await w.ok('POST', '/v1/regular-items', { ...facts, suggestionKey: key });
    await w.ok('DELETE', `/v1/regular-items/${item.id}`, undefined, 1);
    expect((await w.list()).suggestions).toEqual([]);
    await w.ok('PUT', '/v1/regular-items/dismissed', { key: income.key, dismissed: false });
    expect((await w.list()).suggestions.map((s: Loose) => s.key)).toEqual([income.key]);
    expect((await w.send('PUT', '/v1/regular-items/dismissed', { key: 'anything', dismissed: true })).status).toBe(422);
  });

  it('the same cost typed by hand is not suggested again', async () => {
    const w = await world();
    await w.history();
    const [cost] = (await w.list()).suggestions;
    await w.add({ vendorId: cost.vendorId });
    expect((await w.list()).suggestions.map((s: Loose) => s.kind)).toEqual(['INCOME']);
  });

  it('yearly costs carry a name and no amount, and may be added without one', async () => {
    const w = await world();
    const { yearly } = await w.list();
    expect(yearly).toContainEqual({ key: 'yearly:car', name: 'Car insurance and test' });
    expect(yearly.every((y: Loose) => Object.keys(y).join() === 'key,name')).toBe(true);
    const item = await w.add({ name: 'Car insurance and test', amount: null, intervalMonths: 12, startMonth: '2027-03', suggestionKey: 'yearly:car' });
    expect(item).toMatchObject({ amount: null, nextMonth: '2027-03', thisMonth: null });
    expect((await w.list()).yearly.map((y: Loose) => y.key)).not.toContain('yearly:car');
  });
});

describe('writing', () => {
  it('refuses a bad schedule and bad amounts', async () => {
    const w = await world();
    const post = async (body: Record<string, unknown>) => refusal(await w.send('POST', '/v1/regular-items', { ...RENT, ...body }));
    expect(await post({ endMonth: '2026-11' })).toBe('422 END_BEFORE_START');
    for (const bad of [{ intervalMonths: 5 }, { intervalMonths: 0 }, { startMonth: '2026-13' }]) expect(await post(bad)).toMatch(/^422/);
    for (const bad of [{ amount: '0.00' }, { amount: '-5.00' }, { amount: '1.234' }, { amount: '900.00', upTo: '900.00' }, { amount: null, upTo: '900.00' }]) expect(await post(bad), JSON.stringify(bad)).toBe('422 INVALID_AMOUNT');
    expect(await post({ kind: 'INCOME', amount: null })).toBe('422 AMOUNT_REQUIRED');
    expect(await post({ categoryId: randomUUID() })).toBe('404 NOT_FOUND');
    expect((await w.list()).items).toEqual([]);
  });

  it('changes an item at the version read; a range may start at 0', async () => {
    const w = await world();
    const item = await w.add({ kind: 'INCOME', name: 'Design work', amount: '0.00', upTo: '6000.00' });
    const path = `/v1/regular-items/${item.id}`;
    expect((await w.ok('PATCH', path, { amount: '5000.00', upTo: null, endMonth: '2027-06' }, 1)).item).toMatchObject({ amount: '5000.00', upTo: null, endMonth: '2027-06', version: 2 });
    expect(await refusal(await w.send('PATCH', path, { amount: '1.00' }, 1))).toBe('409 VERSION_MISMATCH');
    expect(await refusal(await w.send('PATCH', path, { startMonth: '2027-07' }, 2))).toBe('422 END_BEFORE_START');
    expect((await w.send('PATCH', path, {}, 2)).status).toBe(422);
  });
});
