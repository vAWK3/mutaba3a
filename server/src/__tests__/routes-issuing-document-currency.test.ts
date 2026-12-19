import { describe, expect, it } from 'vitest';
import { ADMIN, issuingHarness, idem, json, person, read } from './helpers/accountants.js';

/**
 * MUT-1955 (epic MUT-566, plan S1-S3): the currency is chosen on the document itself. Every money-bearing type is issued
 * in USD with no income first; what it creates (the Owed, the Received of an invoice-receipt or receipt, a cheque) is in
 * that currency; the allocation threshold stays in shekels (MUT-667's test); an entry keeps its own currency
 * (ENTRY_MISMATCH, mismatch currency); and the customer read carries the currency of its last document (`lastCurrency`).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const CHEQUE = { number: '501', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2026-12-20' };

async function world(options: { foreign?: boolean } = {}) {
  const h = issuingHarness({ cheques: true, paymentLines: true, quotes: true });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  if (options.foreign ?? true) expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/issuing_foreign_currency`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const created = await h.app.request('/v1/profiles', json({ name: 'Barmajiyat', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...owner.auth, ...idem() }));
  const profileId = (await read(created)).id as string;
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const today = h.now().toISOString().slice(0, 10);
  await h.store.representativeRates.putMany(['USD', 'EUR', 'JOD'].map((currency) => ({ currency, publishedOn: today, rate: '3.5', source: 'BOI' as const, fetchedAt: new Date() })));
  const customerId = (await read(await h.app.request('/v1/customers', json({ name: 'Mira Export Ltd.', kind: 'BUSINESS', taxId: '516123452' }, { ...on, ...idem() })))).id as string;
  const lines = (unitPrice: string) => [{ description: 'Website design', kind: 'SERVICE', quantity: '1', unitPrice }];
  const issue = (body: Record<string, unknown>) => h.app.request('/v1/issued-documents', json({ documentDate: today, currency: 'USD', language: 'en', customerId, ...body }, { ...on, ...idem() }));
  const reason = async (res: Response) => {
    const body = (await read(res)) as Loose;
    return { status: res.status, reason: body.error?.details?.reason as string | undefined, mismatch: body.error?.details?.mismatch as string | undefined };
  };
  const getCustomer = async (id = customerId) => (await read(await h.app.request(`/v1/customers/${id}`, { headers: on }))) as Loose;
  return { h, on, profileId, today, customerId, lines, issue, reason, getCustomer };
}

describe('MUT-1955: a document in another currency, straight from the drawer', () => {
  it('every money-bearing type issues in USD with no entry first, and keeps its dollars beside the shekel figures', async () => {
    const w = await world();
    const bodies: Array<Record<string, unknown>> = [
      { docType: 'TAX_INVOICE', lines: w.lines('100.00') },
      { docType: 'PAYMENT_REQUEST', lines: w.lines('100.00') },
      { docType: 'QUOTE', lines: w.lines('100.00') },
      { docType: 'TAX_INVOICE_RECEIPT', lines: w.lines('100.00'), payment: { method: 'BANK', reference: 'SW-1', receivedOn: w.today } },
      { docType: 'RECEIPT', lines: w.lines('100.00'), payment: { method: 'BANK', reference: 'SW-2', receivedOn: w.today } },
    ];
    for (const body of bodies) {
      const res = await w.issue(body);
      expect(res.status, `${body.docType as string}: ${await res.clone().text()}`).toBe(201);
      const doc = (await read(res)) as Loose;
      expect(doc.currency, body.docType as string).toBe('USD');
      // A quote is not a money document: it carries no shekel figures (MUT-1975).
      if (body.docType === 'QUOTE') expect(doc.fx).toBeNull();
      else expect(doc.fx, body.docType as string).toMatchObject({ baseCurrency: 'ILS', rate: '3.50000000', source: 'BOI' });
    }
  });

  it('a USD quote reads no rate: it issues with none published, and an own rate on it is refused', async () => {
    const w = await world();
    // Ten days back: the only rate is today's, so no official rate is in force on the document's date.
    const tenDaysBack = new Date(w.h.now().getTime() - 10 * 86_400_000).toISOString().slice(0, 10);
    const quote = { docType: 'QUOTE', currency: 'EUR', documentDate: tenDaysBack, lines: w.lines('100.00') };
    const res = await w.issue(quote);
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await w.reason(await w.issue({ ...quote, fxRateOverride: { rate: '3.9' } }))).toMatchObject({ status: 422, reason: 'FX_RATE_NOT_APPLICABLE' });
    // The same date has no EUR rate for an invoice.
    expect(await w.reason(await w.issue({ ...quote, docType: 'TAX_INVOICE' }))).toMatchObject({ status: 422, reason: 'FX_RATE_UNAVAILABLE' });
  });

  it('the Owed of a tax invoice and the Received of an invoice-receipt are in the document\'s currency', async () => {
    const w = await world();
    const invoice = (await read(await w.issue({ docType: 'TAX_INVOICE', lines: w.lines('1000.00') }))) as Loose;
    const owed = await w.h.store.receivables.getById(w.profileId, invoice.receivableId);
    expect(owed).toMatchObject({ currency: 'USD', grossMinor: 118_000n });
    const paid = (await read(await w.issue({ docType: 'TAX_INVOICE_RECEIPT', lines: w.lines('100.00'), payment: { method: 'BANK', reference: null, receivedOn: w.today } }))) as Loose;
    const received = await w.h.store.payments.getById(w.profileId, paid.paymentId);
    expect(received).toMatchObject({ currency: 'USD', amountMinor: 11_800n });
  });

  it('Q4: a receipt paid in USD by card and by cheque issues; the cheque is recorded in dollars', async () => {
    const w = await world();
    const res = await w.issue({
      docType: 'RECEIPT',
      lines: w.lines('300.00'),
      payments: [
        { method: 'CARD', amount: '100.00', receivedOn: w.today, cardLast4: '4242', cardIssuer: 'Visa' },
        { method: 'CHEQUE', amount: '200.00', receivedOn: w.today, cheque: CHEQUE },
      ],
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const cheques = await w.h.store.cheques.list(w.profileId, {}, { limit: 10, cursor: null });
    expect(cheques.items).toHaveLength(1);
    expect(cheques.items[0]).toMatchObject({ currency: 'USD', amountMinor: 20_000n });
    const payments = (await w.h.store.payments.list(w.profileId, {}, { limit: 10, cursor: null })).items;
    expect(payments.map((p) => p.currency)).toEqual(['USD', 'USD']);
  });

  it('a document for a recorded entry keeps the entry\'s currency: ENTRY_MISMATCH with mismatch currency', async () => {
    const w = await world();
    const received = (await read(await w.h.app.request('/v1/income', json({ kind: 'received', amount: '500.00', currency: 'USD', occurredOn: w.today, method: 'BANK', customerId: w.customerId }, { ...w.on, ...idem() })))) as Loose;
    const entry = { docType: 'RECEIPT', lines: w.lines('500.00'), fromEntry: { kind: 'received', id: received.id } };
    expect(await w.reason(await w.issue({ ...entry, currency: 'ILS' }))).toMatchObject({ status: 422, reason: 'ENTRY_MISMATCH', mismatch: 'currency' });
    const res = await w.issue(entry);
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await read(res)).currency).toBe('USD');
  });

  it('a currency outside the rules is refused: one the pack never issues in, and any foreign one with the gate off', async () => {
    const w = await world();
    expect(await w.reason(await w.issue({ docType: 'TAX_INVOICE', currency: 'GBP', lines: w.lines('100.00') }))).toMatchObject({ status: 422 });
    const off = await world({ foreign: false });
    expect(await off.reason(await off.issue({ docType: 'QUOTE', lines: off.lines('100.00') }))).toMatchObject({ status: 422, reason: 'CURRENCY_NOT_SUPPORTED' });
  });
});

describe('MUT-1955 (S2, option C): the customer read carries the currency of its last document', () => {
  it('null before any document; then the latest document\'s currency', async () => {
    const w = await world();
    expect((await w.getCustomer()).lastCurrency).toBeNull();
    expect((await w.issue({ docType: 'TAX_INVOICE', lines: w.lines('100.00') })).status).toBe(201);
    expect((await w.getCustomer()).lastCurrency).toBe('USD');
    w.h.setNow(new Date(w.h.now().getTime() + 60_000));
    expect((await w.issue({ docType: 'TAX_INVOICE', currency: 'EUR', lines: w.lines('100.00') })).status).toBe(201);
    expect((await w.getCustomer()).lastCurrency).toBe('EUR');
  });

  it('the list read leaves it out (one read per customer opened, never per row)', async () => {
    const w = await world();
    expect((await w.issue({ docType: 'TAX_INVOICE', lines: w.lines('100.00') })).status).toBe(201);
    const list = (await read(await w.h.app.request('/v1/customers', { headers: w.on }))) as Loose;
    expect(list.items[0].lastCurrency).toBeUndefined();
  });
});
