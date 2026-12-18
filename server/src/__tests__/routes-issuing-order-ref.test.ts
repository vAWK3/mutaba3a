import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2056 (epic MUT-2005): the customer's own order (PO) number on quotes and issued documents: which types take it,
 * the credit note's copy, the conversion's start, the document read, the search and the printed row.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const LINES = [{ description: 'Website', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }];

async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const post = (path: string, body: Record<string, unknown>) => h.app.request(path, json(body, { ...on, ...idem() }));
  const body = (over: Record<string, unknown> = {}) => ({ docType: 'TAX_INVOICE', documentDate: '2026-11-06', currency: 'ILS', language: 'en', customerId: customer.id, lines: LINES, ...over });
  return { on, post, body, customerId: customer.id as string };
}

const harness = () => issuingHarness({ store: new MemoryLedgerStore(), quotes: true });

describe('the customer order number (MUT-2056)', () => {
  it('is kept, trimmed, on every type that takes it, and null when empty', async () => {
    const h = harness();
    const w = await world(h);
    for (const docType of ['QUOTE', 'TAX_INVOICE', 'PAYMENT_REQUEST'] as const) {
      const doc = await read(await w.post('/v1/issued-documents', w.body({ docType, customerOrderRef: '  PO-7781  ' })));
      expect(doc.customerOrderRef, docType).toBe('PO-7781');
    }
    const plain = await read(await w.post('/v1/issued-documents', w.body({ customerOrderRef: '   ' })));
    expect(plain.customerOrderRef).toBeNull();
    const none = await read(await w.post('/v1/issued-documents', w.body()));
    expect(none.customerOrderRef).toBeNull();
  });

  it('refuses more than 40 characters, and refuses it on a receipt', async () => {
    const h = harness();
    const w = await world(h);
    expect((await w.post('/v1/issued-documents', w.body({ customerOrderRef: 'x'.repeat(41) }))).status).toBe(422);
    const invoice = await read(await w.post('/v1/issued-documents', w.body()));
    const receipt = await read(
      await w.post('/v1/issued-documents', w.body({ docType: 'RECEIPT', appliesToDocumentId: invoice.id, payment: { method: 'BANK', reference: null, receivedOn: '2026-11-06' }, customerOrderRef: 'PO-1', lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '1180.00' }] })),
    );
    expect(receipt.error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'customerOrderRef' });
  });

  it('a credit note copies its tax invoice’s number and refuses one of its own', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await read(await w.post('/v1/issued-documents', w.body({ customerOrderRef: 'PO-42' })));
    const credit = (over: Record<string, unknown> = {}) => w.post('/v1/issued-documents', w.body({ docType: 'CREDIT_NOTE', originalId: invoice.id, lines: [{ description: 'Refund', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }], ...over }));
    expect((await read(await credit({ customerOrderRef: 'PO-43' }))).error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'customerOrderRef' });
    expect((await read(await credit())).customerOrderRef).toBe('PO-42');
  });

  it('a conversion starts with the quote’s number, may change it, and keeps it when the request says nothing', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.post('/v1/issued-documents', w.body({ docType: 'QUOTE', customerOrderRef: 'PO-9' })));
    const begin = await read(await h.app.request(`/v1/issued-documents/${quote.id}/convert-start?docType=TAX_INVOICE&mode=FULL`, { headers: w.on }));
    expect(begin.start.customerOrderRef).toBe('PO-9');
    const convert = (over: Record<string, unknown> = {}) => w.post('/v1/issued-documents', w.body({ fromQuote: { id: quote.id, share: { mode: 'FULL' } }, lines: begin.start.lines, ...over }));
    expect((await read(await convert({ customerOrderRef: 'PO-9B' }))).customerOrderRef).toBe('PO-9B');
    const quote2 = await read(await w.post('/v1/issued-documents', w.body({ docType: 'QUOTE', customerOrderRef: 'PO-10' })));
    const kept = await read(await w.post('/v1/issued-documents', w.body({ fromQuote: { id: quote2.id, share: { mode: 'FULL' } }, lines: begin.start.lines })));
    expect(kept.customerOrderRef).toBe('PO-10');
  });

  it('is searched with the list’s q, and nothing matches a term it does not hold', async () => {
    const h = harness();
    const w = await world(h);
    await w.post('/v1/issued-documents', w.body({ customerOrderRef: 'PO-7781' }));
    await w.post('/v1/issued-documents', w.body());
    const find = async (q: string) => (await read(await h.app.request(`/v1/issued-documents?q=${encodeURIComponent(q)}`, { headers: w.on }))).items;
    expect(await find('po-7781')).toHaveLength(1);
    expect(await find('PO-0000')).toHaveLength(0);
  });
});

describe('the order number suggestion (MUT-2217)', () => {
  // Epic MUT-2005 (dark): the prefill ships with the price list, behind saved_items.
  const harness = () => issuingHarness({ store: new MemoryLedgerStore(), quotes: true, savedItems: true });

  it('404 while saved_items is off for the person (no flag, no grant)', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore(), quotes: true });
    const w = await world(h);
    expect((await h.app.request(`/v1/issuing/order-ref-suggestion?customerId=${w.customerId}`, { headers: w.on })).status).toBe(404);
  });

  it('is the customer’s newest order number, null before any, and another customer’s never leaks', async () => {
    const h = harness();
    const w = await world(h);
    const ask = async (customerId: string) => read(await h.app.request(`/v1/issuing/order-ref-suggestion?customerId=${customerId}`, { headers: w.on }));
    expect(await ask(w.customerId)).toEqual({ customerOrderRef: null });
    await read(await w.post('/v1/issued-documents', w.body({ customerOrderRef: 'PO-1' })));
    h.setNow(new Date(h.now().getTime() + 60_000));
    await read(await w.post('/v1/issued-documents', w.body()));
    expect(await ask(w.customerId)).toEqual({ customerOrderRef: 'PO-1' });
    h.setNow(new Date(h.now().getTime() + 60_000));
    await read(await w.post('/v1/issued-documents', w.body({ customerOrderRef: 'PO-2' })));
    expect(await ask(w.customerId)).toEqual({ customerOrderRef: 'PO-2' });
    const other = await read(await h.app.request('/v1/customers', json({ name: 'Galilee Services' }, { ...w.on, ...idem() })));
    expect(await ask(other.id)).toEqual({ customerOrderRef: null });
  });

  it('404 for a customer outside the profile, 422 without one', async () => {
    const h = harness();
    const w = await world(h);
    expect((await h.app.request('/v1/issuing/order-ref-suggestion?customerId=11111111-1111-4111-8111-111111111111', { headers: w.on })).status).toBe(404);
    expect((await h.app.request('/v1/issuing/order-ref-suggestion', { headers: w.on })).status).toBe(422);
  });
});
