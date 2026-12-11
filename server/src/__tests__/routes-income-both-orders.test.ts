import { describe, expect, it } from 'vitest';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1414 (epic MUT-1401): a document before or after the money, proven not to count twice. Document first: what each
 * type posts (ADR-260 d4). Income first: the recorded entry is taken over or linked through `fromEntry` (ADR-260 d9,
 * MUT-660) and the Owed and Received counts and amounts stay what they were. The portal's Income header, the offer after
 * saving, the row's next step and To issue all issue through these same calls. Allocation numbers (MUT-566) are
 * numbered by the same issuing path on both orders.
 */
async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Rami Haddad' }, { ...on, ...idem() })))) as { id: string };
  return { profileId, on, customerId: customer.id };
}
type World = Awaited<ReturnType<typeof world>>;

const GROSS = '1180.00';
const income = async (h: AccountantHarness, w: World, kind: 'owed' | 'received', method?: string) =>
  (await read(await h.app.request('/v1/income', json({ kind, amount: GROSS, currency: 'ILS', occurredOn: '2026-11-04', customerId: w.customerId, ...(method ? { method } : {}) }, { ...w.on, ...idem() })))) as { id: string };
const doc = (w: World, docType: string, over: Record<string, unknown> = {}) => ({
  docType,
  documentDate: '2026-11-04',
  currency: 'ILS',
  language: 'en',
  customerId: w.customerId,
  pricesIncludeVat: true,
  lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: GROSS, pricesIncludeVat: true }],
  ...over,
});
const issue = (h: AccountantHarness, w: World, body: unknown) => h.app.request('/v1/issued-documents', json(body, { ...w.on, ...idem() }));
const counts = async (h: AccountantHarness, w: World) => {
  const owed = await read(await h.app.request('/v1/receivables?limit=100', { headers: w.on }));
  const received = await read(await h.app.request('/v1/payments?limit=100', { headers: w.on }));
  return { owed: (owed.items as unknown[]).length, received: (received.items as unknown[]).length };
};

describe('document first (AC 1)', () => {
  it.each([
    ['TAX_INVOICE', {}, { owed: 1, received: 0 }],
    ['TAX_INVOICE_RECEIPT', { payment: { method: 'BANK', receivedOn: '2026-11-04' } }, { owed: 1, received: 1 }],
    ['RECEIPT', { payment: { method: 'CASH', receivedOn: '2026-11-04' } }, { owed: 0, received: 1 }],
    ['PAYMENT_REQUEST', { dueDate: '2026-12-04' }, { owed: 1, received: 0 }],
  ])('a %s for a client posts exactly its money', async (docType, over, expected) => {
    const h = accountantHarness();
    const w = await world(h);
    const res = await issue(h, w, doc(w, docType, over));
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await counts(h, w)).toEqual(expected);
  });
});

describe('income first (AC 2, 3)', () => {
  it('an Owed taken over by a tax invoice stays the one Owed and carries the document', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const owed = await income(h, w, 'owed');
    expect(await counts(h, w)).toEqual({ owed: 1, received: 0 });
    const res = await issue(h, w, doc(w, 'TAX_INVOICE', { fromEntry: { kind: 'owed', id: owed.id } }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await read(res)).receivableId).toBe(owed.id);
    expect(await counts(h, w)).toEqual({ owed: 1, received: 0 });
  });

  it('a Received taken over by a receipt stays the one Received and posts no Owed', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const received = await income(h, w, 'received', 'CASH');
    const res = await issue(h, w, doc(w, 'RECEIPT', { fromEntry: { kind: 'received', id: received.id }, payment: { method: 'CASH', receivedOn: '2026-11-04' } }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await read(res)).paymentId).toBe(received.id);
    expect(await counts(h, w)).toEqual({ owed: 0, received: 1 });
  });

  it('a Received taken over by an invoice-receipt stays the one Received; the Owed the invoice needs is paid by it, so nothing counts twice', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const received = await income(h, w, 'received', 'BANK');
    const res = await issue(h, w, doc(w, 'TAX_INVOICE_RECEIPT', { fromEntry: { kind: 'received', id: received.id }, payment: { method: 'BANK', receivedOn: '2026-11-04' } }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await read(res)).paymentId).toBe(received.id);
    expect(await counts(h, w)).toEqual({ owed: 1, received: 1 });
    const owed = await read(await h.app.request('/v1/receivables?limit=100', { headers: w.on }));
    expect(owed.items[0]).toMatchObject({ outstanding: '0.00' });
  });

  it('an Owed that was paid first (receipt first, tax invoice later) takes the tax invoice with no second Owed', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const owed = await income(h, w, 'owed');
    const paid = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ amount: GROSS, paidAt: '2026-11-05', method: 'BANK' }, { ...w.on, ...idem() }));
    expect(paid.status, await paid.clone().text()).toBe(201);
    const before = await counts(h, w);
    const res = await issue(h, w, doc(w, 'TAX_INVOICE', { fromEntry: { kind: 'owed', id: owed.id } }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await counts(h, w)).toEqual(before);
  });

  it('an income with no document is on To issue; issuing it takes it off', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const received = await income(h, w, 'received', 'CASH');
    const due = async () => (await read(await h.app.request('/v1/documents-due/count', { headers: w.on }))).total as number;
    expect(await due()).toBe(1);
    expect((await issue(h, w, doc(w, 'RECEIPT', { fromEntry: { kind: 'received', id: received.id }, payment: { method: 'CASH', receivedOn: '2026-11-04' } }))).status).toBe(201);
    expect(await due()).toBe(0);
  });

  it('numbers by the same sequence on both orders: the second document continues the first', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const first = await read(await issue(h, w, doc(w, 'TAX_INVOICE')));
    const owed = await income(h, w, 'owed');
    const second = await read(await issue(h, w, doc(w, 'TAX_INVOICE', { fromEntry: { kind: 'owed', id: owed.id } })));
    expect(second.number).toBe(first.number + 1);
  });
});

describe('Card (AC 6)', () => {
  it('a Received by card takes a receipt that prints Card', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const received = await income(h, w, 'received', 'CARD');
    const res = await issue(h, w, doc(w, 'RECEIPT', { fromEntry: { kind: 'received', id: received.id }, payment: { method: 'CARD', receivedOn: '2026-11-04' } }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect(JSON.stringify(await read(res))).toContain('CARD');
    expect(await counts(h, w)).toEqual({ owed: 0, received: 1 });
  });
});
