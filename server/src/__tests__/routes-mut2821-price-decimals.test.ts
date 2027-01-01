import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildViewModel } from '../issuing/pdf/model.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';

/**
 * MUT-2821: a dinar price has three decimals and is the same figure on the price list, the delivery note, the invoice,
 * a quote, a repeat and the paper; a shekel price still refuses a third decimal. KWD exists behind MORE_CURRENCIES.
 */
// The switch is read when money.ts loads, so it is set before the imports above run.
vi.hoisted(() => {
  process.env.MORE_CURRENCIES = 'true';
});
afterAll(() => {
  delete process.env.MORE_CURRENCIES;
});

const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function world() {
  const h = issuingHarness({ store: new MemoryLedgerStore(), savedItems: true, deliveryNotes: true, quotes: true, repeatDocuments: true });
  const owner = await person(h);
  for (const feature of ['invoicing', 'issuing_foreign_currency']) expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/${feature}`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const today = h.now().toISOString().slice(0, 10);
  await h.store.representativeRates.putMany(['JOD'].map((currency) => ({ currency, publishedOn: today, rate: '5', source: 'BOI' as const, fetchedAt: new Date() })));
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme', taxId: '516123452' }, { ...on, ...idem() })));
  const post = (path: string, body: unknown) => h.app.request(path, json(body, { ...on, ...idem() }));
  const get = async (path: string) => read(await h.app.request(path, { headers: on }));
  const issue = (body: Record<string, unknown>) => post('/v1/issued-documents', { documentDate: today, language: 'en', customerId: customer.id, ...body });
  return { h, on, profileId, today, post, get, issue };
}

const line = (unitPrice: string, quantity = '3') => ({ description: 'Bread', kind: 'GOODS', quantity, unitPrice });

describe('MUT-2821: three-decimal prices', () => {
  it('JOD 1.250 is the same from the price list to the delivery note, the invoice and the paper', async () => {
    const currency = 'JOD';
    const w = await world();
    const item = await read(await w.post('/v1/saved-items', { names: { en: 'Bread' }, kind: 'GOODS', unitPrice: '1.250', currency }));
    expect(item.unitPrice).toBe('1.250');
    const noteRes = await w.issue({ docType: 'DELIVERY_NOTE', currency, lines: [line(item.unitPrice)] });
    expect(noteRes.status, await noteRes.clone().text()).toBe(201);
    const note = await read(noteRes);
    expect(note.lines[0]).toMatchObject({ unitPrice: '1.250', net: '3.750' });
    expect(note.gross).toBe('3.750');
    const invoiceRes = await w.issue({ docType: 'TAX_INVOICE', currency, fromDeliveryNote: note.id, lines: [line(note.lines[0].unitPrice)] });
    expect(invoiceRes.status, await invoiceRes.clone().text()).toBe(201);
    const invoice = await read(invoiceRes);
    expect((await w.get(`/v1/issued-documents/${invoice.id}`)).lines[0]).toMatchObject({ unitPrice: '1.250', net: '3.750' });
    for (const id of [note.id, invoice.id]) {
      const stored = (await w.h.store.issuing.getById(w.profileId, id))!;
      expect(stored.lines[0]!.unitPriceMinor).toBe(1250n);
      expect(buildViewModel(stored, '#111111', { mark: 'ORIGINAL', originalNumber: null, logo: null }).lines[0]!.unitPrice).toBe('1.250');
    }
  });

  // Israel's rules never issue KWD, and a country without a layer has no delivery note: its own road is the price list to the invoice.
  it.each([['JO', 'JOD', 'Asia/Amman'], ['KW', 'KWD', 'Asia/Kuwait']] as const)('a business in %s keeps %s 1.250 from the price list to a quote, an invoice and the paper', async (country, currency, timezone) => {
    const h = issuingHarness({ store: new MemoryLedgerStore(), savedItems: true, quotes: true, invoicingJurisdictions: ['IL', 'CORE'] });
    const owner = await person(h);
    await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
    const profileId = (await read(await h.app.request('/v1/profiles', json({ name: 'Bakery', type: 'BUSINESS', defaultCurrency: currency, timezone }, { ...owner.auth, ...idem() })))).id as string;
    const billing = { legalName: 'Bakery', line1: '1 High St', city: 'City', postalCode: '11118', country, taxNumber: '123' };
    expect((await h.app.request(`/v1/profiles/${profileId}/billing-details`, json(billing, owner.auth, 'PUT'))).status).toBe(200);
    // The portal: no x-app-platform.
    const on = Object.fromEntries(Object.entries(owner.on(profileId)).filter(([name]) => !name.startsWith('x-app-')));
    expect((await h.app.request('/v1/issuer', json({ legalName: 'Bakery', address: '1 High St', city: 'City', email: 'a@b.example', country }, on, 'PUT'))).status).toBe(200);
    await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'));
    const post = (path: string, body: unknown) => h.app.request(path, json(body, { ...on, ...idem() }));
    const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme' }, { ...on, ...idem() })));
    const item = await read(await post('/v1/saved-items', { names: { ar: 'خبز' }, kind: 'GOODS', unitPrice: '1.250', currency }));
    expect(item.unitPrice).toBe('1.250');
    for (const docType of ['QUOTE', 'TAX_INVOICE']) {
      const res = await post('/v1/issued-documents', { docType, documentDate: h.now().toISOString().slice(0, 10), currency, language: 'ar', customerId: customer.id, lines: [line(item.unitPrice)] });
      expect(res.status, await res.clone().text()).toBe(201);
      const doc = await read(res);
      expect(doc.lines[0]).toMatchObject({ unitPrice: '1.250', net: '3.750' });
      const stored = (await h.store.issuing.getById(profileId, doc.id))!;
      expect(buildViewModel(stored, '#111111', { mark: 'ORIGINAL', originalNumber: null, logo: null }).lines[0]!.unitPrice).toBe('1.250');
    }
  });

  it('a JOD quote and a repeat of a JOD invoice keep the three decimals', async () => {
    const w = await world();
    const quote = await read(await w.issue({ docType: 'QUOTE', currency: 'JOD', lines: [line('1.255')] }));
    expect(quote.lines[0]).toMatchObject({ unitPrice: '1.255', net: '3.765' });
    const invoice = await read(await w.issue({ docType: 'TAX_INVOICE', currency: 'JOD', lines: [line('1.255')] }));
    const schedule = await read(await w.post('/v1/repeat-schedules', { fromDocumentId: invoice.id, interval: 1, day: 6, firstDate: '2027-12-06', end: { kind: 'none' } }));
    expect(schedule.body.lines[0].unitPrice).toBe('1.255');
  });

  it('a shekel price refuses a third decimal on the price list and on a delivery note', async () => {
    const w = await world();
    for (const unitPrice of ['1.255', '1.250']) {
      const item = await w.post('/v1/saved-items', { names: { en: 'Bread' }, kind: 'GOODS', unitPrice, currency: 'ILS' });
      expect(item.status).toBe(422);
      expect((await read(item)).error.details).toMatchObject({ reason: 'AMOUNT_INVALID', field: 'unitPrice' });
      expect((await w.issue({ docType: 'DELIVERY_NOTE', currency: 'ILS', lines: [line(unitPrice)] })).status).toBe(422);
    }
  });

  it('a saved JOD price cannot become a shekel price with its third decimal', async () => {
    const w = await world();
    const item = await read(await w.post('/v1/saved-items', { names: { en: 'Bread' }, kind: 'GOODS', unitPrice: '1.250', currency: 'JOD' }));
    const patch = (body: Record<string, unknown>) => w.h.app.request(`/v1/saved-items/${item.id}`, json(body, { ...w.on, 'if-match': '1' }, 'PATCH'));
    expect((await patch({ currency: 'ILS' })).status).toBe(422);
    expect((await patch({ currency: 'ILS', unitPrice: '1.250' })).status).toBe(422);
    expect((await w.get('/v1/saved-items')).items[0]).toMatchObject({ unitPrice: '1.250', currency: 'JOD', version: 1 });
  });
});
