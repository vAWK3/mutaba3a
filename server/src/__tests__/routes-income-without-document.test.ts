import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, setIssuesElsewhere, shared, type Loose } from './helpers/accountants.js';

/**
 * MUT-1651 (ADR-495, D9): Income's Without document bucket (money received marked not for invoice, per currency) and the
 * To attach list of a profile that issues its invoices in another system. Attaching an outside invoice (MUT-647,
 * MUT-1294) takes the row or the item off.
 */
const PDF = new TextEncoder().encode('%PDF-1.4\n% an invoice issued elsewhere\n%%EOF');

async function setup() {
  const h = issuingHarness({ attachments: new MemoryAttachmentStorage(), attachmentUrlTtlSeconds: 600 });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Rami Haddad' }, { ...on, ...idem() })))).id as string;
  const income = async (kind: 'owed' | 'received', amount: string, occurredOn: string, currency = 'ILS') => {
    const res = await h.app.request('/v1/income', json({ kind, amount, currency, occurredOn, customerId: customer }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)).id as string;
  };
  const mark = async (id: string) => expect((await h.app.request('/v1/documents-due/not-for-invoice', json({ items: [{ kind: 'received', id }], value: true }, { ...on, ...idem() }))).status).toBe(200);
  const attach = (kind: 'OWED' | 'RECEIVED', entryId: string) =>
    h.app.request(`/v1/issuing/external-invoices?${new URLSearchParams({ entryKind: kind, entryId, number: '3381', documentDate: '2026-11-15', filename: 'i.pdf' })}`, { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF });
  const bucket = async (query = '') => read(await h.app.request(`/v1/income/without-document${query}`, { headers: on }));
  return { h, owner, profileId, on, income, mark, attach, bucket };
}

describe('D9: Income’s Without document bucket', () => {
  it('sums the money received marked not for invoice per currency (never across), newest first, and attaching an outside invoice takes a row off', async () => {
    const { profileId, income, mark, attach, bucket } = await setup();
    const a = await income('received', '100.00', '2026-11-02');
    const b = await income('received', '250.50', '2026-11-04');
    const usd = await income('received', '30.00', '2026-11-05', 'USD');
    const unmarked = await income('received', '999.00', '2026-11-06');
    await income('owed', '777.00', '2026-11-07');
    for (const id of [a, b, usd]) await mark(id);

    const body = await bucket(`?profileId=${profileId}`);
    expect(body.currencies).toEqual([
      { currency: 'ILS', totalMinor: '35050', total: '350.50', count: 2, categories: [] },
      { currency: 'USD', totalMinor: '3000', total: '30.00', count: 1, categories: [] },
    ]);
    expect(body.items.map((i: Loose) => [i.id, i.date, i.amount, i.currency])).toEqual([[usd, '2026-11-05', '30.00', 'USD'], [b, '2026-11-04', '250.50', 'ILS'], [a, '2026-11-02', '100.00', 'ILS']]);
    expect(body.items.map((i: Loose) => i.id)).not.toContain(unmarked);

    const attached = await attach('RECEIVED', b);
    expect(attached.status, await attached.clone().text()).toBe(201);
    const after = await bucket();
    expect(after.currencies[0]).toMatchObject({ currency: 'ILS', totalMinor: '10000', count: 1 });
    expect(after.items.map((i: Loose) => i.id)).toEqual([usd, a]);
  });

  it('pages by day then id, bounds by from and to, and refuses a bad range, a bad cursor and another profile', async () => {
    const { owner, income, mark, bucket, h, on } = await setup();
    const ids = [await income('received', '1.00', '2026-11-01'), await income('received', '2.00', '2026-11-02'), await income('received', '3.00', '2026-11-03')];
    for (const id of ids) await mark(id);
    const first = await bucket('?limit=2');
    expect(first.items.map((i: Loose) => i.id)).toEqual([ids[2], ids[1]]);
    expect(first.currencies[0]).toMatchObject({ totalMinor: '600', count: 3 });
    const second = await bucket(`?limit=2&cursor=${first.nextCursor}`);
    expect(second.items.map((i: Loose) => i.id)).toEqual([ids[0]]);
    expect(second.nextCursor).toBeNull();
    expect((await bucket('?from=2026-11-02&to=2026-11-02')).currencies[0]).toMatchObject({ totalMinor: '200', count: 1 });
    for (const q of ['?from=2026-11-05&to=2026-11-01', '?cursor=nope', `?profileId=${owner.personalId}`]) expect((await h.app.request(`/v1/income/without-document${q}`, { headers: on })).status, q).toBe(422);
  });

  it('is 404 without invoicing, and an accountant of the profile reads it (money, never an expense row)', async () => {
    const { h, owner, profileId, income, mark } = await setup();
    await mark(await income('received', '5.00', '2026-11-02'));
    const accountant = await shared(h, owner, profileId);
    const res = await h.app.request('/v1/income/without-document', { headers: accountant.on(profileId) });
    expect(res.status).toBe(200);
    expect((await read(res)).currencies[0]).toMatchObject({ totalMinor: '500' });
    const plain = await person(h);
    const other = await businessOf(h, plain);
    expect((await h.app.request('/v1/income/without-document', { headers: plain.on(other) })).status).toBe(404);
  });
});

describe('D9: To attach for a profile that issues elsewhere', () => {
  it('the To issue item carries ATTACH, and attaching the outside invoice clears it', async () => {
    const { h, owner, profileId, on, income, attach } = await setup();
    const owed = await income('owed', '1500.00', '2026-11-05');
    const paid = await income('received', '400.00', '2026-11-06');
    const list = async () => read(await h.app.request('/v1/documents-due', { headers: on }));
    const ids = (body: Loose) => body.groups.flatMap((g: Loose) => g.items.map((i: Loose) => [i.entry.id, i.action]));
    expect(ids(await list())).toEqual([[paid, 'ISSUE']]);

    await setIssuesElsewhere(h, owner, profileId, true);
    expect(ids(await list())).toEqual([[paid, 'ATTACH']]);
    expect((await read(await h.app.request('/v1/documents-due/count', { headers: on }))).total).toBe(1);

    const attached = await attach('RECEIVED', paid);
    expect(attached.status, await attached.clone().text()).toBe(201);
    expect(ids(await list())).toEqual([]);
    expect((await read(await h.app.request('/v1/documents-due/count', { headers: on }))).total).toBe(0);
    expect(owed).toBeTruthy();
  });
});
