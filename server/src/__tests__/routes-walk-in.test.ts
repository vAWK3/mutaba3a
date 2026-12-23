import { describe, expect, it } from 'vitest';
import { walkInSalesCustomerIdOf } from '../customers/walk-in.js';
import { businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';
import type { AppDependencies } from '../app.js';

/** MUT-1177: a 320 or 400 for a walk-in buyer: no client record, the VAT and the books whole, the hidden client nowhere. */

const ON = { partnerApps: true, issuingDevices: { on: true, origins: ['https://pos.sondok.example'] }, invoicingForAll: true } satisfies Partial<AppDependencies>;

async function shop() {
  const h = issuingHarness(ON);
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Restaurant');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Shop Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const today = h.now().toISOString().slice(0, 10);
  const sale = (over: Record<string, unknown> = {}) => ({ docType: 'TAX_INVOICE_RECEIPT', documentDate: today, currency: 'ILS', language: 'he', payment: { method: 'CASH', receivedOn: today }, lines: [{ description: 'ארוחה', kind: 'SERVICE', quantity: '1', unitPrice: '118.00', pricesIncludeVat: true }], walkIn: {}, ...over });
  const issue = (body: unknown, key = idem()) => h.app.request('/v1/issued-documents', json(body, { ...on, ...key }));
  const get = async (path: string) => read(await h.app.request(path, { headers: on }));
  return { h, owner, profileId, on, today, sale, issue, get };
}

describe('walk-in sales (MUT-1177)', () => {
  it('issues a 320 with no client: the Owed and Received go to the hidden client, the document names none', async () => {
    const s = await shop();
    const res = await s.issue(s.sale({ walkIn: { name: 'Sami', phone: '0501112222' } }));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ customerId: null, customer: { walkIn: true, name: 'Sami', phone: '0501112222' } });
    const walkInId = walkInSalesCustomerIdOf(s.profileId);
    expect((await s.get('/v1/receivables')).items).toEqual([expect.objectContaining({ customerId: walkInId, walkIn: true, gross: '118.00', vat: '18.00' })]);
    expect((await s.get('/v1/payments')).items).toEqual([expect.objectContaining({ customerId: walkInId, walkIn: true, amount: '118.00' })]);
    // Output VAT is read from Owed rows: the walk-in's is in the period's VAT.
    const vat = await s.get(`/v1/summaries/vat/rows?from=${s.today}&to=${s.today}&currency=ILS&side=output`);
    expect(JSON.stringify(vat)).toContain('18.00');
  });

  it('keeps the hidden client out of every place a person picks or counts clients', async () => {
    const s = await shop();
    expect((await s.issue(s.sale())).status).toBe(201);
    expect((await s.issue(s.sale())).status).toBe(201);
    const walkInId = walkInSalesCustomerIdOf(s.profileId);
    expect((await s.get('/v1/customers')).items).toEqual([]);
    expect((await s.get(`/v1/customers?q=${encodeURIComponent('מזדמן')}`)).items).toEqual([]);
    for (const [method, body] of [['GET', undefined], ['PATCH', { name: 'x' }], ['GET-statement', undefined]] as const) {
      const statement = method === 'GET-statement';
      const path = statement ? `/v1/customers/${walkInId}/statement?currency=ILS` : `/v1/customers/${walkInId}`;
      const res = await s.h.app.request(path, { method: statement ? 'GET' : method, headers: { ...s.on, 'content-type': 'application/json', 'if-match': '1' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      expect(res.status, `${method} ${path}`).toBe(404);
    }
    expect((await s.get(`/v1/summaries/customers/${walkInId}`)).error.code).toBe('NOT_FOUND');
    const summary = await s.get('/v1/summaries/organization');
    for (const block of summary.currencies) expect(block.customers).toEqual([]);
  });

  it('issues a 400: its Received has no client', async () => {
    const s = await shop();
    const res = await s.issue(s.sale({ docType: 'RECEIPT' }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ customerId: null, customer: { walkIn: true } });
    expect((await s.get('/v1/payments')).items).toEqual([expect.objectContaining({ customerId: null })]);
    expect((await s.get('/v1/receivables')).items).toEqual([]);
  });

  it('refuses walkIn with a client, on another type, and a bad number', async () => {
    const s = await shop();
    const customer = await read(await s.h.app.request('/v1/customers', json({ name: 'Rana' }, { ...s.on, ...idem() })));
    for (const over of [{ customerId: customer.id }, { docType: 'TAX_INVOICE', payment: undefined }, { docType: 'PAYMENT_REQUEST', payment: undefined }]) {
      const res = await s.issue(s.sale(over));
      expect(res.status, JSON.stringify(over)).toBe(422);
      expect((await read(res)).error.details).toMatchObject({ field: 'walkIn', reason: 'FIELD_NOT_ALLOWED_FOR_TYPE' });
    }
    const bad = await s.issue(s.sale({ walkIn: { taxId: '123' } }));
    expect((await read(bad)).error.details).toMatchObject({ field: 'walkIn.taxId', reason: 'VAT_ID_INVALID' });
    // A 320 with neither is refused on customerId, as before.
    expect((await read(await s.issue(s.sale({ walkIn: undefined })))).error.details).toMatchObject({ field: 'customerId' });
  });

  it('a buyer with a VAT number at or over the threshold needs an allocation number; without one none is asked', async () => {
    const s = await shop();
    const big = [{ description: 'אירוע', kind: 'SERVICE', quantity: '1', unitPrice: '30000.00' }];
    const res = await s.issue(s.sale({ walkIn: { name: 'Buyer Ltd', taxId: '123456782' }, lines: big, payment: { method: 'BANK', receivedOn: s.today } }));
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALLOCATION_NUMBER_REQUIRED' });
    expect((await s.issue(s.sale({ lines: big, payment: { method: 'BANK', receivedOn: s.today } }))).status).toBe(201);
  });

  it('replays the same key as one sale, and audits it as walk-in', async () => {
    const s = await shop();
    const key = idem();
    const first = await read(await s.issue(s.sale(), key));
    expect((await read(await s.issue(s.sale(), key))).id).toBe(first.id);
    expect((await s.get('/v1/receivables')).items).toHaveLength(1);
    const audit = (await s.h.store.audit.listByOrganization(s.profileId, 50)).filter((e) => e.action === 'issued_document.issued');
    expect(audit).toEqual([expect.objectContaining({ metadata: expect.objectContaining({ walkIn: true }) })]);
  });

  it('a paired device issues a walk-in 320 and 400 (MUT-1176)', async () => {
    const s = await shop();
    await s.h.store.integrations.connect({ organizationId: s.profileId, provider: 'SONDOK', externalTenantId: `sondok-${s.profileId}`, displayName: 'Shop', connectedByApiKeyId: null, at: s.h.now() });
    const started = await read(await s.h.app.request(`/v1/profiles/${s.profileId}/devices`, json({ app: 'SONDOK', name: 'Counter' }, s.owner.auth)));
    const paired = await read(await s.h.app.request('/v1/issuing-device/pair', json({ code: started.code, platform: 'android', appVersion: '1.0.0' })));
    const auth = { authorization: `Bearer ${paired.token}` };
    for (const docType of ['TAX_INVOICE_RECEIPT', 'RECEIPT']) {
      const res = await s.h.app.request('/v1/issuing-device/issued-documents', json(s.sale({ docType }), { ...auth, ...idem() }));
      expect(res.status, await res.clone().text()).toBe(201);
      expect(await read(res)).toMatchObject({ customerId: null, customer: { walkIn: true } });
    }
  });

  it('credits a walk-in sale, refund included: the credit note carries the buyer and names no client', async () => {
    const s = await shop();
    const sold = await read(await s.issue(s.sale({ walkIn: { name: 'Sami' } })));
    const res = await s.issue({ docType: 'CREDIT_NOTE', documentDate: s.today, currency: 'ILS', language: 'he', originalId: sold.id, lines: s.sale().lines, paidPart: { mode: 'REFUND', refundedOn: s.today, method: 'CASH' } });
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ customerId: null, customer: { walkIn: true, name: 'Sami' }, refundId: expect.any(String) });
  });
});
