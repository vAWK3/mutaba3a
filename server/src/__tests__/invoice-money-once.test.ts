import { describe, expect, it } from 'vitest';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read } from './helpers/accountants.js';

/** MUT-2829 and MUT-2828: money for an invoice that is still owed is counted once, however it was recorded. Today is 2026-11-06. */
async function world() {
  const h = accountantHarness();
  const owner = await person(h);
  await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
  const on = owner.on(await businessOf(h, owner, 'Barmajiyat'));
  await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'));
  await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'));
  const must = async (res: Response | Promise<Response>, status: number) => {
    const r = await res;
    expect(r.status, await r.clone().text()).toBe(status);
    return read(r);
  };
  const post = (path: string, body: unknown) => h.app.request(path, json(body, { ...on, ...idem() }));
  const get = async (path: string) => must(h.app.request(path, { headers: on }), 200);
  const client = async (name = 'Nour Design') => (await must(post('/v1/customers', { name }), 201)) as { id: string };
  const nour = await client();
  const line = (amount: string) => [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: amount, pricesIncludeVat: true }];
  const issue = (docType: string, amount: string, more: Record<string, unknown> = {}) =>
    post('/v1/issued-documents', { docType, documentDate: '2026-11-06', currency: 'ILS', language: 'en', pricesIncludeVat: true, customerId: nour.id, lines: line(amount), ...(docType === 'TAX_INVOICE' ? {} : { payment: { method: 'BANK', receivedOn: '2026-11-06' } }), ...more });
  const received = async (amount: string, customerId = nour.id) => (await must(post('/v1/income', { kind: 'received', amount, currency: 'ILS', occurredOn: '2026-11-05', customerId, method: 'BANK' }), 201)) as { id: string; version: number };
  const money = async () => {
    const payments = (await get('/v1/payments?status=POSTED')).items as Array<{ amount: string; unallocated: string }>;
    const owed = (await get('/v1/receivables')).items as Array<{ outstanding: string; status: string }>;
    return { payments: payments.map((p) => p.amount).sort(), owed: owed.map((r) => r.outstanding).sort() };
  };
  return { h, on, must, post, get, client, nour, issue, received, money };
}

type Due = { kind: string; entry: { id: string }; issuable: boolean; appliesToDocumentId: string | null };

describe('money for an invoice that is still owed', () => {
  it('a payment recorded beside the invoice is offered its receipt, which pays it: one payment, nothing owed', async () => {
    const w = await world();
    const invoice = await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    const payment = await w.received('500.00');
    const due = (await w.get('/v1/documents-due')).groups.flatMap((g: { items: Due[] }) => g.items) as Due[];
    expect(due).toEqual([expect.objectContaining({ kind: 'RECEIPT', entry: expect.objectContaining({ id: payment.id }), issuable: true, appliesToDocumentId: invoice.id })]);

    await w.must(w.issue('RECEIPT', '500.00', { payment: undefined, fromEntry: { kind: 'received', id: payment.id }, appliesToDocumentId: invoice.id }), 201);
    expect(await w.money()).toEqual({ payments: ['500.00'], owed: ['0.00'] });
    const again = await w.issue('RECEIPT', '500.00', { appliesToDocumentId: invoice.id });
    expect((await w.must(again, 422)).error.details.reason).toBe('EXCEEDS_OUTSTANDING');
  });

  it('an advance stays possible: a receipt on its own while the invoice is owed', async () => {
    const w = await world();
    await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    await w.must(w.issue('RECEIPT', '200.00'), 201);
    expect(await w.money()).toEqual({ payments: ['200.00'], owed: ['500.00'] });
  });

  it('another client’s owed invoice changes nothing for a payment', async () => {
    const w = await world();
    await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    await w.received('500.00', (await w.client('Rami Haddad')).id);
    const due = (await w.get('/v1/documents-due')).groups.flatMap((g: { items: Due[] }) => g.items) as Due[];
    expect(due.map((d) => d.kind)).toEqual(['TAX_INVOICE_RECEIPT']);
  });
});
