import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, idem, json, person, read, shared, type Loose } from './helpers/accountants.js';

/** MUT-2551: GET /v1/suppliers/overview and POST /v1/vendors. */
async function world() {
  const h = accountantHarness();
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const other = await businessOf(h, owner, 'Other Ltd');
  const post = async (path: string, body: unknown, profile = profileId) => h.app.request(path, json(body, { ...owner.on(profile), ...idem() }));
  const spend = async (vendor: string, amount: string, currency = 'ILS', occurredOn = '2026-11-01', profile = profileId) => expect((await post('/v1/expenses', { occurredOn, amount, currency, title: vendor, vendor }, profile)).status).toBe(201);
  const get = async (query = '', headers = owner.on(profileId)) => read(await h.app.request(`/v1/suppliers/overview${query}`, { headers }));
  return { h, owner, profileId, other, post, spend, get };
}

describe('GET /v1/suppliers/overview (MUT-2551)', () => {
  it('lists every supplier, most spent this year first, per currency, with what is left to pay', async () => {
    const w = await world();
    expect(await w.get()).toEqual({ items: [], nextCursor: null, total: 0 });
    await w.spend('Paz', '100.00');
    await w.spend('Paz', '20.00', 'USD');
    await w.spend('Office Depot', '300.00');
    await w.spend('Last Year Co', '900.00', 'ILS', '2025-05-05');
    await w.spend('Foreign Co', '5000.00', 'ILS', '2026-11-01', w.other);
    expect((await w.post('/v1/bills', { vendor: 'Paz', currency: 'ILS', amount: '117.00', issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Fuel' })).status).toBe(201);
    const all = await w.get();
    expect(all.items.map((s: Loose) => [s.name, s.expenseCount, s.spentThisYear, s.toPay])).toEqual([
      ['Office Depot', 1, [{ currency: 'ILS', amount: '300.00' }], []],
      ['Paz', 2, [{ currency: 'ILS', amount: '100.00' }, { currency: 'USD', amount: '20.00' }], [{ currency: 'ILS', amount: '117.00' }]],
      ['Last Year Co', 0, [], []],
    ]);
    expect(all.total).toBe(3);
    const names = async (query: string) => (await w.get(query)).items.map((s: Loose) => s.name);
    expect(await names('?filter=to-pay')).toEqual(['Paz']);
    expect(await names('?q=office')).toEqual(['Office Depot']);
    const first = await w.get('?limit=2');
    expect(first.nextCursor).toBe('2');
    expect((await w.get('?limit=2&cursor=2')).items.map((s: Loose) => s.name)).toEqual(['Last Year Co']);
    expect((await w.h.app.request('/v1/suppliers/overview?limit=101', { headers: w.owner.on(w.profileId) })).status).toBe(422);
  });

  it('shows an accountant only the suppliers with a receipted expense or an open bill', async () => {
    const w = await world();
    await w.spend('No Receipt Co', '100.00');
    expect((await w.post('/v1/bills', { vendor: 'Billed Co', currency: 'ILS', amount: '117.00', issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Fuel' })).status).toBe(201);
    expect((await w.get()).total).toBe(2);
    const accountant = await shared(w.h, w.owner, w.profileId);
    const theirs = await w.get('', accountant.on(w.profileId));
    expect([theirs.total, theirs.items.map((s: Loose) => s.name)]).toEqual([1, ['Billed Co']]);
  });

  it('adds a supplier by hand; the same one again is returned, not doubled; an accountant cannot add', async () => {
    const w = await world();
    const made = await w.post('/v1/vendors', { name: 'Gulf Feed', registrationNo: '515000001', phone: '050-5550142' });
    expect(made.status).toBe(201);
    const again = await w.post('/v1/vendors', { name: 'gulf feed' });
    expect(again.status).toBe(200);
    expect((await read(again)).id).toBe((await read(made)).id);
    expect((await w.get()).total).toBe(1);
    expect((await w.post('/v1/vendors', { name: '---' })).status).toBe(422);
    expect((await w.post('/v1/vendors', { name: '' })).status).toBe(422);
    const accountant = await shared(w.h, w.owner, w.profileId);
    expect((await w.h.app.request('/v1/vendors', json({ name: 'Theirs' }, { ...accountant.on(w.profileId), ...idem() }))).status).toBe(403);
  });
});
