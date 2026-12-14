import { describe, expect, it } from 'vitest';
import { RegistryLookup } from '../jurisdictions/il/registry.js';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

/** MUT-642: a customer's VAT/company number and address, the registry lookup, and both on issued documents. */
const company = { 'שם חברה': 'אקמי דיגיטל בע״מ', 'שם באנגלית': 'ACME DIGITAL LTD', 'סטטוס חברה': 'פעילה', 'שם רחוב': 'הרצל', 'מספר בית': '5', 'שם עיר': 'חיפה' };

function harness(records: unknown[] | 'down' = [company]) {
  const fetch = async () => (records === 'down' ? Promise.reject(new Error('timeout')) : new Response(JSON.stringify({ success: true, result: { records } }), { status: 200 }));
  const registry = new RegistryLookup({ baseUrl: 'https://data.example/api', companiesResource: 'c', nonprofitsResource: 'n', timeoutMs: 1000, ttlMs: 60_000, fetch });
  return issuingHarness({ registry });
}

async function profile(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  return { owner, profileId, on: owner.on(profileId) };
}

describe('customer VAT number and address (MUT-642)', () => {
  it('saves a valid number normalised to 9 digits, with an address; clears both with null', async () => {
    const h = harness();
    const w = await profile(h);
    const created = await read(await h.app.request('/v1/customers', json({ name: 'Acme', taxId: '51-612345-2', address: '5 Herzl St, Haifa' }, { ...w.on, ...idem() })));
    expect(created).toMatchObject({ taxId: '516123452', address: '5 Herzl St, Haifa' });
    const cleared = await h.app.request(`/v1/customers/${created.id}`, json({ taxId: null, address: null }, { ...w.on, 'if-match': String(created.version) }, 'PATCH'));
    expect(cleared.status, await cleared.clone().text()).toBe(200);
    expect(await read(cleared)).toMatchObject({ taxId: null, address: null });
  });

  it('refuses an all-zero or 10-digit number; a blank one clears the field', async () => {
    const h = harness();
    const w = await profile(h);
    for (const taxId of ['000000000', '0', '1234567890']) {
      expect((await h.app.request('/v1/customers', json({ name: 'Acme', taxId }, { ...w.on, ...idem() }))).status, taxId).toBe(422);
    }
    const created = await read(await h.app.request('/v1/customers', json({ name: 'Acme', taxId: '516123452', address: 'Haifa' }, { ...w.on, ...idem() })));
    const blank = await h.app.request(`/v1/customers/${created.id}`, json({ taxId: '  ', address: ' ' }, { ...w.on, 'if-match': String(created.version) }, 'PATCH'));
    expect(blank.status).toBe(200);
    expect(await read(blank)).toMatchObject({ taxId: null, address: null });
  });

  it('an accountant with a grant cannot change a client’s number', async () => {
    const h = harness();
    const w = await profile(h);
    const created = await read(await h.app.request('/v1/customers', json({ name: 'Acme' }, { ...w.on, ...idem() })));
    const accountant = await shared(h, w.owner, w.profileId);
    const res = await h.app.request(`/v1/customers/${created.id}`, json({ taxId: '516123452' }, { ...accountant.on(w.profileId), 'if-match': String(created.version) }, 'PATCH'));
    expect(res.status).toBe(403);
  });

  it('refuses a number with a wrong check digit', async () => {
    const h = harness();
    const w = await profile(h);
    const res = await h.app.request('/v1/customers', json({ name: 'Acme', taxId: '516123458' }, { ...w.on, ...idem() }));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ field: 'taxId', reason: 'TAX_ID_INVALID' });
  });
});

describe('GET /v1/business-lookup (MUT-642)', () => {
  it('finds an active company with its registered address', async () => {
    const h = harness();
    const w = await profile(h);
    const res = await h.app.request('/v1/business-lookup?number=516123452', { headers: w.on });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ taxId: '516123452', kind: 'company', name: 'אקמי דיגיטל בע״מ', nameEn: 'ACME DIGITAL LTD', status: 'פעילה', active: true, address: 'הרצל 5, חיפה' });
  });

  it('answers 422 for a bad check digit, 404 NOT_IN_REGISTRY for a sole dealer, 502 when the registry is down', async () => {
    const h = harness('down');
    const w = await profile(h);
    expect((await h.app.request('/v1/business-lookup?number=516123458', { headers: w.on })).status).toBe(422);
    const soleDealer = await h.app.request('/v1/business-lookup?number=000000018', { headers: w.on });
    expect(soleDealer.status).toBe(404);
    expect((await read(soleDealer)).error.details).toMatchObject({ reason: 'NOT_IN_REGISTRY' });
    const down = await h.app.request('/v1/business-lookup?number=516123452', { headers: w.on });
    expect(down.status).toBe(502);
    expect((await read(down)).error.code).toBe('REGISTRY_UNAVAILABLE');
  });
});

describe('issued documents carry the customer number and address (MUT-642 AC2)', () => {
  it('snapshots them at issue; a later edit of the customer leaves the document as it was', async () => {
    const h = harness();
    const w = await profile(h);
    expect((await h.app.request(`/admin/v1/users/${w.owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '516123452', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, w.on, 'PUT'))).status).toBe(200);
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, w.on, 'PUT'))).status).toBe(200);
    const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme', taxId: '510000045', address: '5 Herzl St, Haifa' }, { ...w.on, ...idem() })));
    const body = { docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Sprint', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] };
    const doc = await read(await h.app.request('/v1/issued-documents', json(body, { ...w.on, ...idem() })));
    expect(doc.customer).toEqual({ name: 'Acme', taxId: '510000045', address: '5 Herzl St, Haifa' });
    await h.app.request(`/v1/customers/${customer.id}`, json({ address: 'Elsewhere' }, { ...w.on, 'if-match': String(customer.version) }, 'PATCH'));
    expect((await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }))).customer).toEqual({ name: 'Acme', taxId: '510000045', address: '5 Herzl St, Haifa' });
  });
});

/** MUT-1958: the drawer's country question saves the country only; the number is touched only when it changes. */
describe('a country-only update (MUT-1958)', () => {
  it('saves IL on a client with a tax number and audits only `country`', async () => {
    const h = harness();
    const w = await profile(h);
    const created = await read(await h.app.request('/v1/customers', json({ name: 'Acme', kind: 'BUSINESS', taxId: '516123452' }, { ...w.on, ...idem() })));
    const saved = await h.app.request(`/v1/customers/${created.id}`, json({ country: 'IL' }, { ...w.on, 'if-match': String(created.version) }, 'PATCH'));
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect(await read(saved)).toMatchObject({ country: 'IL', taxId: '516123452' });
    const events = (await h.store.audit.list(w.profileId, {}, { limit: 20, cursor: null })).items.filter((e) => e.action === 'customer.updated');
    expect(events[0]?.metadata).toMatchObject({ fields: ['country'] });
  });
});
