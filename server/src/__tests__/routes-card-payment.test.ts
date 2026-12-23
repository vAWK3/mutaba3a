import { describe, expect, it } from 'vitest';
import { businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';

/** MUT-1273: a 320 or 400 paid by card on the business's own terminal. */

async function shop() {
  const h = issuingHarness({ invoicingForAll: true });
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Restaurant');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Shop Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const today = h.now().toISOString().slice(0, 10);
  const sale = (payment: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ docType: 'TAX_INVOICE_RECEIPT', documentDate: today, currency: 'ILS', language: 'he', payment: { method: 'CARD', receivedOn: today, ...payment }, lines: [{ description: 'ארוחה', kind: 'SERVICE', quantity: '1', unitPrice: '118.00', pricesIncludeVat: true }], walkIn: {}, ...over });
  const issue = (body: unknown) => h.app.request('/v1/issued-documents', json(body, { ...on, ...idem() }));
  const get = async (path: string) => read(await h.app.request(path, { headers: on }));
  return { today, sale, issue, get };
}

const CARD = { last4: '1234', acquirer: 'ISRACARD', dealType: 'INSTALLMENTS', installments: 3, approvalCode: '0455121' };

describe('card as a recorded payment method (MUT-1273)', () => {
  it.each(['TAX_INVOICE_RECEIPT', 'RECEIPT'])('issues a %s with the card’s details; the Received is CARD', async (docType) => {
    const s = await shop();
    const res = await s.issue(s.sale({ card: CARD }, { docType }));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc.paymentDetails).toMatchObject({ method: 'CARD', card: CARD });
    expect(doc.paymentLines).toEqual([expect.objectContaining({ method: 'CARD', cardLast4: '1234', cardIssuer: 'Isracard' })]);
    expect((await s.get('/v1/payments')).items).toEqual([expect.objectContaining({ method: 'CARD' })]);
  });

  it('issues with no details at all', async () => {
    const s = await shop();
    const res = await s.issue(s.sale({}));
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await read(res)).paymentDetails.card).toBeUndefined();
  });

  it('refuses card details with another method', async () => {
    const s = await shop();
    const res = await s.issue(s.sale({ method: 'CASH', card: { last4: '1234' } }));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'payment.card' });
  });

  it.each([
    ['five digits', { last4: '12345' }],
    ['instalments without the deal type', { installments: 3 }],
    ['one instalment', { dealType: 'INSTALLMENTS', installments: 1 }],
    ['a card number as the approval code', { approvalCode: '4580 1234 5678 9012' }],
  ])('refuses %s', async (_name, card) => {
    const s = await shop();
    const res = await s.issue(s.sale({ card }));
    expect(res.status).toBe(422);
    expect((await s.get('/v1/issued-documents')).items).toEqual([]);
  });
});

describe('a card refund (MUT-1273)', () => {
  it('takes CARD on a credit note that reaches into money already received', async () => {
    const s = await shop();
    const sold = await read(await s.issue(s.sale({ card: CARD })));
    const res = await s.issue({ docType: 'CREDIT_NOTE', documentDate: s.today, currency: 'ILS', language: 'he', originalId: sold.id, lines: [{ description: 'ארוחה', kind: 'SERVICE', quantity: '1', unitPrice: '118.00', pricesIncludeVat: true }], paidPart: { mode: 'REFUND', refundedOn: s.today, method: 'CARD' } });
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ customerId: null, customer: { walkIn: true }, refundId: expect.any(String) });
  });
});
