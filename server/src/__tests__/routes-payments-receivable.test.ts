import { describe, expect, it } from 'vitest';
import { accountantHarness, ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/** MUT-883: GET /v1/payments?receivableId= — the payments with a live allocation on one entry. */

async function world(h: AccountantHarness) {
  const owner = await person(h);
  const on = owner.on(await businessOf(h, owner));
  const client = (await read(await h.app.request('/v1/customers', json({ name: 'Rami Haddad' }, { ...on, ...idem() })))) as { id: string };
  const income = async (kind: 'owed' | 'received', amount: string) => {
    const res = await h.app.request('/v1/income', json({ kind, amount, currency: 'ILS', occurredOn: '2026-11-04', customerId: client.id }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  const apply = async (paymentId: string, receivableId: string, amount: string) => {
    const res = await h.app.request(`/v1/payments/${paymentId}/apply`, json({ allocations: [{ receivableId, amount }] }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(200);
  };
  const list = async (query: string) => {
    const res = await h.app.request(`/v1/payments?${query}`, { headers: on });
    expect(res.status, await res.clone().text()).toBe(200);
    return (await read(res)) as { items: Loose[]; nextCursor: string | null };
  };
  return { on, income, apply, list };
}

describe('GET /v1/payments?receivableId= (MUT-883)', () => {
  it('lists the payments on that entry and no others, across pages', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const owed = await w.income('owed', '900.00');
    const other = await w.income('owed', '900.00');
    const paid: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const money = await w.income('received', '100.00');
      await w.apply(money.id, owed.id, '100.00');
      paid.push(money.id);
    }
    const elsewhere = await w.income('received', '100.00');
    await w.apply(elsewhere.id, other.id, '100.00');
    await w.income('received', '100.00'); // applied to nothing

    const all = await w.list(`receivableId=${owed.id}&status=POSTED`);
    // Same date and often the same millisecond, so the order between them is not asserted.
    expect(all.items.map((p) => p.id).sort()).toEqual([...paid].sort());
    expect(all.nextCursor).toBeNull();

    const first = await w.list(`receivableId=${owed.id}&limit=2`);
    const second = await w.list(`receivableId=${owed.id}&limit=2&cursor=${first.nextCursor}`);
    expect([...first.items, ...second.items].map((p) => p.id).sort()).toEqual([...paid].sort());
    expect(second.nextCursor).toBeNull();
  });

  it('another profile’s entry, or an unknown one, is an empty page', async () => {
    const h = accountantHarness();
    const mine = await world(h);
    const theirs = await world(h);
    const owed = await theirs.income('owed', '900.00');
    const money = await theirs.income('received', '100.00');
    await theirs.apply(money.id, owed.id, '100.00');
    await mine.income('received', '100.00');
    expect((await theirs.list(`receivableId=${owed.id}`)).items).toHaveLength(1);
    expect((await mine.list(`receivableId=${owed.id}`)).items).toEqual([]);
    expect((await mine.list('receivableId=00000000-0000-4000-8000-000000000000')).items).toEqual([]);
  });
});

describe('A reversed payment is found, and counts nowhere (MUT-2761)', () => {
  it('is listed for its entry and among the reversed ones; Income’s rows and totals are as before it', async () => {
    const h = issuingHarness();
    const owner = await person(h);
    expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const profileId = await businessOf(h, owner);
    const on = owner.on(profileId);
    const post = async (path: string, body: Loose, status = 201) => {
      const res = await h.app.request(path, json(body, { ...on, ...idem() }));
      expect(res.status, await res.clone().text()).toBe(status);
      return read(res);
    };
    const get = async (path: string, as: Record<string, string> = on) => {
      const res = await h.app.request(path, { headers: as });
      expect(res.status, await res.clone().text()).toBe(200);
      return read(res);
    };
    const client = await post('/v1/customers', { name: 'Rami Haddad' });
    const owed = await post('/v1/income', { kind: 'owed', amount: '500.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: client.id });
    const figures = async () => ({
      all: await get('/v1/income/amounts?list=full&totals=true&rowTotals=true'),
      unpaid: await get('/v1/income/amounts?list=full&rowTotals=true&state=unpaid'),
      paid: await get('/v1/income/amounts?list=full&rowTotals=true&state=paid'),
      count: (await get('/v1/income/amounts?list=full&count=only')).count,
    });
    const before = await figures();
    const settled = await post(`/v1/receivables/${owed.id}/settle`, {});
    const paymentId = settled.payment?.id ?? (await get(`/v1/payments?receivableId=${owed.id}`)).items[0].id;
    await post(`/v1/payments/${paymentId}/reverse`, { reason: 'Wrong job' }, 200);

    expect(await figures()).toEqual(before);
    expect((await get('/v1/payments?status=POSTED')).items).toEqual([]);
    for (const query of [`receivableId=${owed.id}`, 'status=REVERSED']) {
      const { items } = await get(`/v1/payments?${query}`);
      expect(items.map((p: Loose) => [p.id, p.status, p.reversalReason]), query).toEqual([[paymentId, 'REVERSED', 'Wrong job']]);
      expect(items[0].reversedAt).toEqual(expect.any(String));
    }

    // Another business reads none of it, and nobody without access reaches this one.
    const other = await person(h);
    const theirs = other.on(await businessOf(h, other));
    expect((await get('/v1/payments?status=REVERSED', theirs)).items).toEqual([]);
    expect((await get(`/v1/payments?receivableId=${owed.id}`, theirs)).items).toEqual([]);
    const outsider = await h.app.request('/v1/payments?status=REVERSED', { headers: other.on(profileId) });
    expect([403, 404]).toContain(outsider.status);
    await h.store.memberships.grant(other.userId, profileId, h.now());
    await reroleMember(h.store, other.userId, profileId, 'SUBMITTER');
    const submitter = await h.app.request('/v1/payments?status=REVERSED', { headers: other.on(profileId) });
    expect(submitter.status, await submitter.clone().text()).toBe(403);
  });
});
