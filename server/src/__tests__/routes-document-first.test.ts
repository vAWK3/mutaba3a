import { describe, expect, it } from 'vitest';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, ADMIN, businessOf, idem, json, person, read, receiptedExpenseOn, shared, signedIn, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1651 (ADR-497, epic MUT-1650): the API behind the document-first money pages. Needs receipt has no start date and
 * is for business profiles only; "No receipt" is set for a whole month with one undo; the Without receipt bucket sums the
 * marked ones per currency and category; the desk's client row carries aggregates, never a row without a receipt.
 */

async function setup() {
  const h = accountantHarness();
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const add = async (over: Record<string, unknown> = {}, headers: Record<string, string> = on) => {
    const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-03', amount: '10.00', currency: 'ILS', title: 'Item', ...over }, { ...headers, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)).id as string;
  };
  const get = (path: string, headers: Record<string, string> = on) => h.app.request(path, { headers });
  const post = (path: string, body: unknown, headers: Record<string, string> = on) => h.app.request(path, json(body, { ...headers, ...idem() }));
  const needs = async (headers: Record<string, string> = on) => ((await read(await get('/v1/expenses/needs-receipt', headers))).groups as Loose[]).flatMap((g) => g.items.map((e: Loose) => e.id as string));
  return { h, owner, profileId, on, add, get, post, needs };
}

describe('D3, D5: Needs receipt without a start date, business profiles only', () => {
  it('lists a business expense of any age that has no receipt, and nothing on a personal profile', async () => {
    const { owner, add, needs } = await setup();
    const old = await add({ occurredOn: '2024-02-10', title: 'Old cash' });
    const fresh = await add({ title: 'Fresh' });
    expect((await needs()).sort()).toEqual([old, fresh].sort());
    const personalOn = owner.on(owner.personalId);
    await add({ title: 'Mine' }, personalOn);
    expect(await needs(personalOn)).toEqual([]);
  });
});

describe('D1: the Expenses list with only documented expenses (MUT-1652)', () => {
  it('receipt=with lists only expenses with a receipt; without it, every expense', async () => {
    const { h, owner, profileId, add, get } = await setup();
    const bare = await add({ title: 'Bare' });
    const documented = await receiptedExpenseOn(h, owner, profileId, 'Documented');
    const ids = async (query: string) => ((await read(await get(`/v1/expenses${query}`))).items as Loose[]).map((e) => e.id as string);
    expect(await ids('?receipt=with')).toEqual([documented]);
    expect((await ids('')).sort()).toEqual([bare, documented].sort());
    expect((await get('/v1/expenses?receipt=without')).status).toBe(422);
  });

  it('MUT-1664: each row carries firstReceipt {id, kind}, null without a receipt', async () => {
    const { h, owner, profileId, add, get } = await setup();
    const bare = await add({ title: 'Bare' });
    const documented = await receiptedExpenseOn(h, owner, profileId, 'Documented');
    const items = (await read(await get('/v1/expenses'))).items as Loose[];
    expect(items.find((e) => e.id === bare)!.firstReceipt).toBeNull();
    const shown = items.find((e) => e.id === documented)!.firstReceipt as { id: string; kind: string | null };
    expect(shown.id).toEqual(expect.any(String));
    expect(shown.kind).toBeNull();
  });
});

describe('D6: No receipt for a whole month, with one undo', () => {
  it('marks every listed row of the month, answers their ids, writes one audit entry, and the undo puts them back', async () => {
    const { h, profileId, add, post, needs } = await setup();
    const nov1 = await add({ occurredOn: '2026-11-03' });
    const nov2 = await add({ occurredOn: '2026-11-20', currency: 'USD' });
    const dec = await add({ occurredOn: '2026-12-01' });

    const waived = await post('/v1/expenses/needs-receipt/waive-month', { profileId, month: '2026-11' });
    expect(waived.status, await waived.clone().text()).toBe(200);
    const { ids } = await read(waived);
    expect([...ids].sort()).toEqual([nov1, nov2].sort());
    expect(await needs()).toEqual([dec]);
    const audit = (await (h.store as MemoryLedgerStore).audit.listByOrganization(profileId, 50)).filter((r) => r.action === 'expense.receipt_waived_month');
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toEqual({ month: '2026-11', count: 2 });

    const undone = await read(await post('/v1/expenses/needs-receipt/unwaive', { ids }));
    expect([...undone.ids].sort()).toEqual([nov1, nov2].sort());
    expect((await needs()).sort()).toEqual([nov1, nov2, dec].sort());
    expect((await (h.store as MemoryLedgerStore).audit.listByOrganization(profileId, 50)).filter((r) => r.action === 'expense.receipt_unwaived')).toHaveLength(1);
    // Nothing to mark and nothing to clear answer an empty list, not an error, and write no audit.
    expect((await read(await post('/v1/expenses/needs-receipt/waive-month', { month: '2030-01' }))).ids).toEqual([]);
  });

  it('refuses a month that is not YYYY-MM, more than 500 ids, no ids, another profile and an unknown field', async () => {
    const { owner, profileId, post } = await setup();
    for (const month of ['2026-13', '2026-1', 'November', '']) expect((await post('/v1/expenses/needs-receipt/waive-month', { month })).status, month).toBe(422);
    expect((await post('/v1/expenses/needs-receipt/waive-month', { month: '2026-11', extra: 1 })).status).toBe(422);
    const mismatch = await post('/v1/expenses/needs-receipt/waive-month', { month: '2026-11', profileId: owner.personalId });
    expect(mismatch.status).toBe(422);
    expect((await read(mismatch)).error.details).toMatchObject({ reason: 'PROFILE_MISMATCH' });
    expect((await post('/v1/expenses/needs-receipt/unwaive', { ids: [] })).status).toBe(422);
    expect((await post('/v1/expenses/needs-receipt/unwaive', { ids: Array.from({ length: 501 }, () => crypto.randomUUID()) })).status).toBe(422);
    expect((await post('/v1/expenses/needs-receipt/unwaive', { ids: Array.from({ length: 500 }, () => crypto.randomUUID()) })).status).toBe(200);
    expect((await post('/v1/expenses/needs-receipt/waive-month', { month: '2026-11', profileId })).status).toBe(200);
  });

  it('a personal profile marks nothing', async () => {
    const { owner, add, post } = await setup();
    const personalOn = owner.on(owner.personalId);
    await add({ title: 'Mine' }, personalOn);
    expect((await read(await post('/v1/expenses/needs-receipt/waive-month', { month: '2026-11' }, personalOn))).ids).toEqual([]);
  });
});

describe('D7, D8: the Without receipt bucket', () => {
  it('answers per currency the total, the count and the category shares (largest first, uncategorised last), and the rows', async () => {
    const { on, h, profileId, add, post, get } = await setup();
    const category = async (name: string) => (await read(await h.app.request('/v1/expense-categories', json({ name }, { ...on, ...idem() })))).id as string;
    const food = await category('Food');
    const fuel = await category('Fuel');
    await add({ amount: '10.00', categoryId: food, occurredOn: '2026-11-02' });
    await add({ amount: '30.00', categoryId: fuel, occurredOn: '2026-11-03' });
    await add({ amount: '60.00', occurredOn: '2026-11-04' });
    await add({ amount: '7.00', currency: 'USD', categoryId: fuel, occurredOn: '2026-11-05' });
    await add({ amount: '99.00', occurredOn: '2026-12-05' });
    await post('/v1/expenses/needs-receipt/waive-month', { profileId, month: '2026-11' });

    const bucket = await read(await get(`/v1/expenses/without-receipt?profileId=${profileId}`));
    expect(bucket.currencies).toEqual([
      {
        currency: 'ILS',
        totalMinor: '10000',
        total: '100.00',
        count: 3,
        categories: [
          { categoryId: fuel, totalMinor: '3000', count: 1, share: 30 },
          { categoryId: food, totalMinor: '1000', count: 1, share: 10 },
          { categoryId: null, totalMinor: '6000', count: 1, share: 60 },
        ],
      },
      { currency: 'USD', totalMinor: '700', total: '7.00', count: 1, categories: [{ categoryId: fuel, totalMinor: '700', count: 1, share: 100 }] },
    ]);
    expect(bucket.items.map((e: Loose) => e.occurredOn)).toEqual(['2026-11-05', '2026-11-04', '2026-11-03', '2026-11-02']);
    const paged = await read(await get('/v1/expenses/without-receipt?limit=3'));
    expect(paged.items).toHaveLength(3);
    expect(paged.nextCursor).toEqual(expect.any(String));
    expect(paged.currencies).toEqual(bucket.currencies);
    const rest = await read(await get(`/v1/expenses/without-receipt?limit=3&cursor=${paged.nextCursor}`));
    expect(rest.items).toHaveLength(1);
    expect(rest.nextCursor).toBeNull();
    const ranged = await read(await get('/v1/expenses/without-receipt?from=2026-11-04&to=2026-11-30'));
    expect(ranged.currencies.map((c: Loose) => [c.currency, c.totalMinor])).toEqual([['ILS', '6000'], ['USD', '700']]);
  });

  it('is empty for a personal profile, refuses a bad range and another profile', async () => {
    const { owner, profileId, add, get } = await setup();
    const personalOn = owner.on(owner.personalId);
    await add({ title: 'Mine' }, personalOn);
    expect(await read(await get('/v1/expenses/without-receipt', personalOn))).toEqual({ currencies: [], items: [], nextCursor: null });
    expect((await get('/v1/expenses/without-receipt?from=2026-11-30&to=2026-11-01')).status).toBe(422);
    expect((await get('/v1/expenses/without-receipt?from=soon')).status).toBe(422);
    expect((await get('/v1/expenses/without-receipt?cursor=nope')).status).toBe(422);
    expect((await get(`/v1/expenses/without-receipt?profileId=${owner.personalId}`)).status).toBe(422);
    expect(profileId).not.toBe(owner.personalId);
  });
});

describe('who may', () => {
  async function firmWithSubmitter() {
    const h: AccountantHarness = accountantHarness();
    const firm = (await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))) as { id: string };
    const member = async (name: string): Promise<Person> => {
      const email = `${name}@firm.ps`;
      const created = await provisionUser(h.app, { email, displayName: name, organizationId: firm.id, locale: 'en' });
      return signedIn(h, email, created.password as string, created.user.id as string, created.personalProfile.id as string);
    };
    const rana = await member('rana');
    const omar = await member('omar');
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, ADMIN, 'PATCH'))).status).toBe(200);
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/${omar.userId}/role`, json({ role: 'SUBMITTER' }, ADMIN, 'PUT'))).status).toBe(200);
    return { h, firm, rana, omar };
  }

  it('a firm’s submitter gets 403 ROLE_NOT_PERMITTED on the month waive, the undo and the bucket', async () => {
    const { h, firm, omar } = await firmWithSubmitter();
    const on = omar.on(firm.id);
    for (const res of [
      await h.app.request('/v1/expenses/needs-receipt/waive-month', json({ month: '2026-11' }, { ...on, ...idem() })),
      await h.app.request('/v1/expenses/needs-receipt/unwaive', json({ ids: [crypto.randomUUID()] }, { ...on, ...idem() })),
      await h.app.request('/v1/expenses/without-receipt', { headers: on }),
    ]) {
      expect(res.status).toBe(403);
      expect((await read(res)).error.code).toBe('ROLE_NOT_PERMITTED');
    }
  });

  it('an accountant can neither mark nor read the bucket’s rows (ADR-258): 403', async () => {
    const { h, owner, profileId, on, add } = await setup();
    await add();
    const accountant = await shared(h, owner, profileId);
    const as = accountant.on(profileId);
    for (const res of [
      await h.app.request('/v1/expenses/needs-receipt/waive-month', json({ month: '2026-11' }, { ...as, ...idem() })),
      await h.app.request('/v1/expenses/needs-receipt/unwaive', json({ ids: [crypto.randomUUID()] }, { ...as, ...idem() })),
      await h.app.request('/v1/expenses/without-receipt', { headers: as }),
    ]) {
      expect(res.status).toBe(403);
    }
    expect(on).toBeDefined();
  });
});

describe('MUT-1656: Needs receipt for an accountant (ADR-258, ADR-512)', () => {
  it('one who only reads gets the counts and no row; the owner still gets the rows', async () => {
    const { h, owner, profileId, add, get, needs } = await setup();
    const bare = await add({ title: 'Cash lunch with Nasser' });
    const accountant = await shared(h, owner, profileId);
    const res = await get('/v1/expenses/needs-receipt', accountant.on(profileId));
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ groups: [], needsInvoice: null, nextCursor: null, counts: { receipts: 1 } });
    expect(JSON.stringify(body)).not.toMatch(/Nasser|2026-11-03/);
    expect(await needs()).toEqual([bare]);
  });
});

describe('D10: the accountant desk carries aggregates, never a row without a receipt', () => {
  it('the client row has the bucket’s totals per currency and category share, and the Needs receipt count', async () => {
    const { h, owner, profileId, add, post } = await setup();
    await receiptedExpenseOn(h, owner, profileId, 'Has a receipt');
    await add({ amount: '40.00', occurredOn: '2026-11-03' });
    await add({ amount: '60.00', occurredOn: '2026-11-04' });
    await add({ amount: '5.00', occurredOn: '2026-12-02' });
    await post('/v1/expenses/needs-receipt/waive-month', { month: '2026-11' });
    const accountant = await shared(h, owner, profileId);
    const body = await read(await h.app.request('/v1/clients', { headers: accountant.auth }));
    const row = (body.items as Loose[]).find((r) => r.profileId === profileId)!;
    expect(row.needsReceiptCount).toBe(1);
    expect(row.withoutReceipt).toEqual([{ currency: 'ILS', totalMinor: '10000', total: '100.00', count: 2, categories: [{ categoryId: null, totalMinor: '10000', count: 2, share: 100 }] }]);
    // Aggregates only: no expense, title or date of a marked expense reaches the accountant.
    expect(JSON.stringify(row)).not.toMatch(/Item|2026-11-03|2026-11-04/);
  });
});
