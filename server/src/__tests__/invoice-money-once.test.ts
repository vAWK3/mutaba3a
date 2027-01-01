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

  it('the question names the recorded payment and the owed invoice; nothing to ask about another client', async () => {
    const w = await world();
    const invoice = await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    const payment = await w.received('500.00');
    const other = await w.client('Rami Haddad');
    const ask = (query: string) => w.get(`/v1/issuing/recorded-money?${query}`);
    expect(await ask(`documentId=${invoice.id}&amount=500.00`)).toMatchObject({ payments: [{ id: payment.id, amount: '500.00', unapplied: '500.00', receipt: null, samePayment: 'ISSUE_FROM_PAYMENT' }], invoices: [], onInvoice: [] });
    expect(await ask(`customerId=${w.nour.id}&currency=ILS&amount=500.00`)).toMatchObject({ payments: [{ id: payment.id }], invoices: [{ documentId: invoice.id, outstanding: '500.00' }] });
    expect((await ask(`customerId=${w.nour.id}&currency=ILS&amount=600.00`)).invoices).toEqual([]);
    expect(await ask(`customerId=${w.nour.id}&currency=USD`)).toEqual({ payments: [], invoices: [], onInvoice: [] });
    expect(await ask(`customerId=${other.id}&currency=ILS`)).toEqual({ payments: [], invoices: [], onInvoice: [] });
    await w.must(w.h.app.request('/v1/issuing/recorded-money', { headers: w.on }), 422);
  });

  it('"Same payment" for one that has its receipt: the invoice is paid, no second payment or document, and Undo', async () => {
    const w = await world();
    const invoice = await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    const receipt = await w.must(w.issue('RECEIPT', '500.00'), 201);
    const ask = () => w.get(`/v1/issuing/recorded-money?documentId=${invoice.id}`);
    const [found] = (await ask()).payments;
    expect(found).toMatchObject({ receipt: { documentId: receipt.id, number: receipt.number }, samePayment: 'PUT_ON_INVOICE' });
    const path = `/v1/issued-documents/${invoice.id}/recorded-payment`;
    expect((await w.must(w.post(path, { paymentId: found.id, version: found.version + 1 }), 409)).error.details.reason).toBe('VERSION_MISMATCH');
    await w.must(w.post(path, { paymentId: found.id, version: found.version }), 200);
    expect(await w.money()).toEqual({ payments: ['500.00'], owed: ['0.00'] });
    expect(await ask()).toMatchObject({ payments: [], onInvoice: [{ paymentId: found.id, amount: '500.00' }] });
    expect((await w.get('/v1/issued-documents')).items).toHaveLength(2);
    // The same one again is already there: nothing moves.
    await w.must(w.post(path, { paymentId: found.id, version: found.version }), 200);
    expect(await w.money()).toEqual({ payments: ['500.00'], owed: ['0.00'] });

    const undo = () => w.h.app.request(`${path}/${found.id}`, { method: 'DELETE', headers: w.on });
    await w.must(undo(), 200);
    expect(await w.money()).toEqual({ payments: ['500.00'], owed: ['500.00'] });
    expect(await ask()).toMatchObject({ payments: [{ id: found.id }], onInvoice: [] });
    await w.must(undo(), 200);
    expect(await w.money()).toEqual({ payments: ['500.00'], owed: ['500.00'] });
  });

  it('a paid invoice takes no other payment', async () => {
    const w = await world();
    const invoice = await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    await w.must(w.issue('RECEIPT', '500.00', { appliesToDocumentId: invoice.id }), 201);
    const other = await w.received('500.00');
    const put = w.post(`/v1/issued-documents/${invoice.id}/recorded-payment`, { paymentId: other.id, version: other.version });
    expect((await w.must(put, 422)).error.details.reason).toBe('INVOICE_NOT_OWED');
  });

  it('the payment just recorded is asked about however many newer ones can’t be this invoice’s', async () => {
    const w = await world();
    for (let i = 0; i < 201; i += 1) {
      const other = await w.h.store.payments.create({ organizationId: w.on['x-mutaba3a-profile']!, customerId: w.nour.id, projectId: null, currency: 'ILS', amountMinor: 60_000n, receivedOn: '2026-11-06', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, captureSource: null, origin: 'CAPTURE', allocations: [] }, new Date(Date.UTC(2026, 10, 5, 0, 0, i)));
      expect(other.payment.allocatedMinor).toBe(0n);
    }
    const invoice = await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    const payment = await w.received('500.00');
    expect((await w.get(`/v1/issuing/recorded-money?documentId=${invoice.id}`)).payments).toEqual([expect.objectContaining({ id: payment.id })]);
  });

  it('a payment request is paid by a payment recorded already: its invoice-receipt, and no second payment', async () => {
    const w = await world();
    const request = await w.must(w.issue('PAYMENT_REQUEST', '500.00', { payment: undefined }), 201);
    const payment = await w.received('500.00');
    await w.must(w.h.app.request(`/v1/issuing/recorded-money?documentId=${request.id}&amount=500.00`, { headers: w.on }), 404);
    expect((await w.get(`/v1/issuing/recorded-money?customerId=${w.nour.id}&currency=ILS&amount=500.00`)).payments).toMatchObject([{ id: payment.id, samePayment: 'ISSUE_FROM_PAYMENT' }]);
    await w.must(w.issue('TAX_INVOICE_RECEIPT', '500.00', { payment: undefined, fromEntry: { kind: 'received', id: payment.id }, appliesToDocumentId: request.id }), 201);
    expect((await w.get(`/v1/issued-documents/${request.id}`)).paymentRequest).toMatchObject({ status: 'PAID', covered: '500.00' });
    expect(await w.money()).toEqual({ payments: ['500.00'], owed: ['0.00'] });
  });

  it('a payment with no receipt is not put on an invoice without one', async () => {
    const w = await world();
    const invoice = await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    const payment = await w.received('500.00');
    expect((await w.must(w.post(`/v1/issued-documents/${invoice.id}/recorded-payment`, { paymentId: payment.id, version: payment.version }), 422)).error.details.reason).toBe('PAYMENT_NOT_USABLE');
  });

  it('a caller that does not ask issues as before: a receipt or a tax invoice receipt on its own beside an owed invoice', async () => {
    const w = await world();
    await w.must(w.issue('TAX_INVOICE', '500.00'), 201);
    await w.must(w.issue('RECEIPT', '500.00'), 201);
    await w.must(w.issue('TAX_INVOICE_RECEIPT', '500.00'), 201);
    expect((await w.money()).payments).toEqual(['500.00', '500.00']);
  });
});
