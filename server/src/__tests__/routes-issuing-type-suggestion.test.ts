import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2151 (epic MUT-2132, ADR-637): GET /v1/issuing/type-suggestion on the memory store. The client's preference, then the
 * last opening document issued to the client, then the business's last, then the pack's default; read-only.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const LINES = [{ description: 'Website', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00' }];

const harness = (quotes = false) => issuingHarness({ store: new MemoryLedgerStore(), quotes });

async function world(h: AccountantHarness, issuer: Record<string, unknown> = ISSUER) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(issuer, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = async (name: string) => read(await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() })));
  const acme = await customer('Acme Digital Ltd.');
  const other = await customer('Galilee Services');
  let minute = 0;
  const issue = async (docType: string, customerId: string | null, over: Record<string, unknown> = {}) => {
    h.setNow(new Date(Date.UTC(2026, 10, 6, 9, ++minute)));
    const res = await h.app.request('/v1/issued-documents', json({ docType, documentDate: '2026-11-06', currency: 'ILS', language: 'ar', customerId, lines: LINES, ...over }, { ...on, ...idem() }));
    expect(res.status, JSON.stringify(res.status === 201 ? '' : await res.clone().text())).toBe(201);
    return read(res);
  };
  const ask = async (customerId?: string) => read(await h.app.request(`/v1/issuing/type-suggestion${customerId ? `?customerId=${customerId}` : ''}`, { headers: on }));
  const prefer = async (c: { id: string; version: number }, documentsPreference: string | null) =>
    expect((await h.app.request(`/v1/customers/${c.id}`, json({ documentsPreference }, { ...on, 'if-match': String(c.version) }, 'PATCH'))).status).toBe(200);
  return { owner, profileId, on, acme, other, issue, ask, prefer };
}

describe('GET /v1/issuing/type-suggestion (MUT-2151)', () => {
  it('a profile with no history opens on the pack default, cacheable for 30 seconds', async () => {
    const h = harness();
    const w = await world(h);
    const res = await h.app.request(`/v1/issuing/type-suggestion?customerId=${w.acme.id}`, { headers: w.on });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, max-age=30');
    expect(await read(res)).toEqual({ docType: 'TAX_INVOICE_RECEIPT', source: 'PROFILE_PREFERENCE' });
    expect(await w.ask()).toEqual({ docType: 'TAX_INVOICE_RECEIPT', source: 'PROFILE_PREFERENCE' });
  });

  it('the profile\'s default preference comes after the history; NO_DOCUMENT there leaves the pack default', async () => {
    const h = harness();
    const w = await world(h);
    const issuer = await read(await h.app.request('/v1/issuer', { headers: w.on }));
    const defaults = { documentStyle: issuer.documentStyle, ink: issuer.ink, defaultLanguage: issuer.defaultLanguage, pricesIncludeVat: issuer.pricesIncludeVat, paymentTermsDays: null, bankDetails: null, footerNote: null };
    const setDefault = async (defaultDocumentsPreference: string, version: number) => expect((await h.app.request('/v1/issuer/defaults', json({ ...defaults, defaultDocumentsPreference }, { ...w.on, 'if-match': String(version) }, 'PUT'))).status).toBe(200);
    await setDefault('PAYMENT_REQUEST_FIRST', issuer.version);
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'PROFILE_PREFERENCE' });
    await w.issue('TAX_INVOICE', w.other.id);
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'TAX_INVOICE', source: 'LAST_BY_BUSINESS' });
    await w.prefer(w.acme, 'PAYMENT_REQUEST_FIRST');
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'PREFERENCE' });
    // NO_DOCUMENT as the profile default suggests nothing: a profile with no history gets the pack default.
    const bare = await world(h);
    const bareIssuer = await read(await h.app.request('/v1/issuer', { headers: bare.on }));
    expect((await h.app.request('/v1/issuer/defaults', json({ ...defaults, defaultDocumentsPreference: 'NO_DOCUMENT' }, { ...bare.on, 'if-match': String(bareIssuer.version) }, 'PUT'))).status).toBe(200);
    expect(await bare.ask()).toEqual({ docType: 'TAX_INVOICE', source: 'DEFAULT' });
  });

  it('the client\'s last opening document, then the business\'s last for anyone else and for no client', async () => {
    const h = harness();
    const w = await world(h);
    await w.issue('PAYMENT_REQUEST', w.acme.id);
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_TO_CLIENT' });
    expect(await w.ask(w.other.id)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_BY_BUSINESS' });
    expect(await w.ask()).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_BY_BUSINESS' });
    await w.issue('TAX_INVOICE', w.other.id);
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_TO_CLIENT' });
    expect(await w.ask(w.other.id)).toEqual({ docType: 'TAX_INVOICE', source: 'LAST_TO_CLIENT' });
    expect(await w.ask()).toEqual({ docType: 'TAX_INVOICE', source: 'LAST_BY_BUSINESS' });
  });

  it('the client\'s preference wins; NO_DOCUMENT hands over to the history', async () => {
    const h = harness();
    const w = await world(h);
    await w.issue('PAYMENT_REQUEST', w.acme.id);
    await w.prefer(w.acme, 'ON_PAYMENT');
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'TAX_INVOICE_RECEIPT', source: 'PREFERENCE' });
    const fresh = await read(await h.app.request(`/v1/customers/${w.acme.id}`, { headers: w.on }));
    await w.prefer(fresh, 'TAX_INVOICE_FIRST');
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'TAX_INVOICE', source: 'PREFERENCE' });
    const again = await read(await h.app.request(`/v1/customers/${w.acme.id}`, { headers: w.on }));
    await w.prefer(again, 'NO_DOCUMENT');
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_TO_CLIENT' });
  });

  it('credit notes, documents issued against another and cancelled documents do not open anything', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await w.issue('TAX_INVOICE', w.acme.id);
    await w.issue('CREDIT_NOTE', w.acme.id, { originalId: invoice.id, lines: [{ description: 'Refund', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] });
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'TAX_INVOICE', source: 'LAST_TO_CLIENT' });
    const request = await w.issue('PAYMENT_REQUEST', w.acme.id);
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_TO_CLIENT' });
    expect((await h.app.request(`/v1/issued-documents/${request.id}/cancel`, json({}, { ...w.on, ...idem() }))).status).toBe(200);
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'TAX_INVOICE', source: 'LAST_TO_CLIENT' });
    expect(await h.store.issuing.openingTypeHistory(w.profileId, w.acme.id, 20)).toEqual([{ docType: 'TAX_INVOICE' }]);
  });

  it('a document issued from a quote does not open anything; the quote counts only while QUOTES is on', async () => {
    const h = harness(true);
    const w = await world(h);
    await w.issue('PAYMENT_REQUEST', w.acme.id);
    const quote = await w.issue('QUOTE', w.acme.id);
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'QUOTE', source: 'LAST_TO_CLIENT' });
    const converted = await w.issue('TAX_INVOICE', w.acme.id, { fromQuote: { id: quote.id, share: { mode: 'FULL' } } });
    expect(converted.fromQuote).not.toBeNull();
    expect(await h.store.issuing.openingTypeHistory(w.profileId, w.acme.id, 20)).toEqual([{ docType: 'QUOTE' }, { docType: 'PAYMENT_REQUEST' }]);
    // The same data, QUOTES off: the quote is skipped.
    const off = issuingHarness({ store: h.store as MemoryLedgerStore, quotes: false });
    const res = await off.app.request(`/v1/issuing/type-suggestion?customerId=${w.acme.id}`, { headers: w.on });
    expect(await read(res)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_TO_CLIENT' });
  });

  it('an exempt dealer is never suggested a tax invoice', async () => {
    const h = harness();
    const w = await world(h, { ...ISSUER, dealerType: 'EXEMPT', vatId: '039337423' });
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'RECEIPT', source: 'PROFILE_PREFERENCE' });
    await w.prefer(w.acme, 'TAX_INVOICE_FIRST');
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'PAYMENT_REQUEST', source: 'PREFERENCE' });
    const fresh = await read(await h.app.request(`/v1/customers/${w.acme.id}`, { headers: w.on }));
    await w.prefer(fresh, 'ON_PAYMENT');
    expect(await w.ask(w.acme.id)).toEqual({ docType: 'RECEIPT', source: 'PREFERENCE' });
  });

  it('another profile\'s customer and an unknown one are 404; an accountant reads; a stranger does not', async () => {
    const h = harness();
    const w = await world(h);
    const other = await world(h);
    expect((await h.app.request(`/v1/issuing/type-suggestion?customerId=${other.acme.id}`, { headers: w.on })).status).toBe(404);
    expect((await h.app.request('/v1/issuing/type-suggestion?customerId=00000000-0000-4000-8000-000000000000', { headers: w.on })).status).toBe(404);
    expect((await h.app.request('/v1/issuing/type-suggestion?customerId=nope', { headers: w.on })).status).toBe(422);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await h.app.request(`/v1/issuing/type-suggestion?customerId=${w.acme.id}`, { headers: acc.on(w.profileId) })).status).toBe(200);
    const stranger = await person(h);
    expect((await h.app.request('/v1/issuing/type-suggestion', { headers: stranger.on(w.profileId) })).status).toBeGreaterThanOrEqual(403);
  });

  it('writes nothing', async () => {
    const h = harness();
    const w = await world(h);
    await w.issue('TAX_INVOICE', w.acme.id);
    const before = await h.store.issuing.counters(w.profileId);
    await w.ask(w.acme.id);
    expect(await h.store.issuing.counters(w.profileId)).toEqual(before);
  });
});
