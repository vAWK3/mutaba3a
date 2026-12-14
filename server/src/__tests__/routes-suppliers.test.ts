import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, idem, json, person, read, receiptOnExpense, shared, type Loose } from './helpers/accountants.js';

/** MUT-1990 (epic MUT-1986, ADR-562): GET /v1/suppliers. The store rules are in store-contract-list-search.ts. */
async function world() {
  const h = accountantHarness();
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const other = await businessOf(h, owner, 'Other Ltd');
  const add = async (profile: string, vendor: string, occurredOn: string, title = vendor) => {
    const res = await h.app.request('/v1/expenses', json({ occurredOn, amount: '10.00', currency: 'ILS', title, vendor }, { ...owner.on(profile), ...idem() }));
    expect(res.status).toBe(201);
    return (await read(res)) as Loose;
  };
  const get = async (query = '', headers = owner.on(profileId)) => read(await h.app.request(`/v1/suppliers${query}`, { headers }));
  return { h, owner, profileId, other, add, get };
}

describe('GET /v1/suppliers (MUT-1990)', () => {
  it('lists suppliers with count and last date, newest first, paged; another profile never leaks; deleted expenses do not count', async () => {
    const w = await world();
    await w.add(w.profileId, 'Alpha Supplies', '2026-11-01');
    const a2 = await w.add(w.profileId, 'Alpha Supplies', '2026-11-04');
    await w.add(w.profileId, 'Beta Print', '2026-11-03');
    await w.add(w.profileId, 'Gamma Ltd', '2026-11-05');
    await w.add(w.other, 'Foreign Co', '2026-11-05');
    const all = await w.get();
    expect(all.items.map((s: Loose) => [s.name, s.expenseCount, s.lastOccurredOn])).toEqual([
      ['Gamma Ltd', 1, '2026-11-05'],
      ['Alpha Supplies', 2, '2026-11-04'],
      ['Beta Print', 1, '2026-11-03'],
    ]);
    expect(all.nextCursor).toBeNull();
    const first = await w.get('?limit=2');
    expect(first.items).toHaveLength(2);
    const second = await w.get(`?limit=2&cursor=${encodeURIComponent(first.nextCursor)}`);
    expect([...first.items, ...second.items].map((s: Loose) => s.name)).toEqual(['Gamma Ltd', 'Alpha Supplies', 'Beta Print']);
    expect(second.nextCursor).toBeNull();
    const del = await w.h.app.request(`/v1/expenses/${a2.id}`, { method: 'DELETE', headers: { ...w.owner.on(w.profileId), 'if-match': String(a2.version) } });
    expect(del.status).toBeLessThan(300);
    expect((await w.get()).items.find((s: Loose) => s.name === 'Alpha Supplies')).toMatchObject({ expenseCount: 1, lastOccurredOn: '2026-11-01' });
  });

  it('q folds like the typeahead; an empty profile answers an empty page; a bad cursor and an expenses cursor are 422', async () => {
    const w = await world();
    expect(await w.get()).toEqual({ items: [], nextCursor: null });
    await w.add(w.profileId, 'مكتبة الأمل', '2026-11-01');
    await w.add(w.profileId, 'Carmel Print Ltd', '2026-11-02');
    const names = async (q: string) => (await w.get(`?q=${encodeURIComponent(q)}`)).items.map((s: Loose) => s.name);
    expect(await names('مَكْتَبَة')).toEqual(['مكتبة الأمل']);
    expect(await names('carmel print')).toEqual(['Carmel Print Ltd']);
    expect(await names('zzz')).toEqual([]);
    const expenses = await read(await w.h.app.request('/v1/expenses?limit=1', { headers: w.owner.on(w.profileId) }));
    const bad = async (cursor: string) => (await w.h.app.request(`/v1/suppliers?cursor=${encodeURIComponent(cursor)}`, { headers: w.owner.on(w.profileId) })).status;
    expect(await bad('nonsense')).toBe(422);
    expect(await bad(expenses.nextCursor ?? Buffer.from('{"d":"2026-11-01","id":"x"}').toString('base64url'))).toBe(422);
    expect((await w.h.app.request('/v1/suppliers?limit=101', { headers: w.owner.on(w.profileId) })).status).toBe(422);
  });

  it('an accountant counts only expenses with a receipt', async () => {
    const w = await world();
    const a = await w.add(w.profileId, 'Alpha Supplies', '2026-11-01');
    await w.add(w.profileId, 'Alpha Supplies', '2026-11-02');
    await w.add(w.profileId, 'Beta Print', '2026-11-03');
    await receiptOnExpense(w.h, w.owner, w.profileId, a.id);
    const accountant = await shared(w.h, w.owner, w.profileId);
    expect((await w.get('', accountant.on(w.profileId))).items.map((s: Loose) => [s.name, s.expenseCount])).toEqual([['Alpha Supplies', 1]]);
    expect((await w.get()).items.map((s: Loose) => [s.name, s.expenseCount])).toEqual([['Beta Print', 1], ['Alpha Supplies', 2]]);
  });
});
