import { describe, expect, it } from 'vitest';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1966 (MUT-1951, ADR-555): the preview says when a tax invoice or invoice-receipt would need an allocation number
 * but none will be requested, because the customer has no number at all or there is no customer. The issue drawer
 * shows one line before Issue from it. Issue itself is unchanged.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '777777715', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function profile(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/issuing_foreign_currency`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const client = async (body: Record<string, unknown>) => {
    const res = await h.app.request('/v1/customers', json(body, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)).id as string;
  };
  return {
    on,
    privateNoNumber: await client({ name: 'Nour Haddad' }),
    businessNoNumber: await client({ name: 'Galilee Bakery', kind: 'BUSINESS' }),
    business: await client({ name: 'Levant Design Ltd.', kind: 'BUSINESS', taxId: '516123452' }),
    personWithId: await client({ name: 'Sami Khoury', kind: 'PERSON', taxId: '516123452' }),
    abroad: await client({ name: 'Acme GmbH', kind: 'BUSINESS', country: 'DE' }),
  };
}

const invoice = (customerId: string | null, price: string, over: Record<string, unknown> = {}) => ({
  docType: 'TAX_INVOICE',
  documentDate: '2026-11-05',
  currency: 'ILS',
  language: 'ar',
  ...(customerId ? { customerId } : {}),
  lines: [{ description: 'تطوير تطبيق', kind: 'SERVICE', quantity: '1', unitPrice: price }],
  ...over,
});

const preview = async (h: AccountantHarness, on: Record<string, string>, body: unknown) => {
  const res = await h.app.request('/v1/issued-documents/preview', json(body, on));
  expect(res.status, await res.clone().text()).toBe(200);
  return read(res);
};

describe('allocationSkipped on the preview (MUT-1966)', () => {
  it('a tax invoice above the threshold to a customer with no number says no number will be requested', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    const p = await preview(h, w.on, invoice(w.privateNoNumber, '10000.00'));
    expect(p.allocationSkipped).toEqual({ reason: 'CUSTOMER_NO_NUMBER' });
    expect(p.allocation).toBeNull();
    // A business with no number too (TAX_DETAILS_REQUIRED off here: the preview is never refused for it anyway).
    expect((await preview(h, w.on, invoice(w.businessNoNumber, '10000.00'))).allocationSkipped).toEqual({ reason: 'CUSTOMER_NO_NUMBER' });
    // An invoice-receipt as well.
    expect((await preview(h, w.on, invoice(w.privateNoNumber, '10000.00', { docType: 'TAX_INVOICE_RECEIPT', payment: { method: 'BANK', receivedOn: '2026-11-05' } }))).allocationSkipped).toEqual({ reason: 'CUSTOMER_NO_NUMBER' });
  });

  it('is null at or above the threshold when the customer has a number: a business, or a person with a 9-digit ID (D4)', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    const business = await preview(h, w.on, invoice(w.business, '10000.00'));
    expect(business.allocationSkipped).toBeNull();
    expect(business.allocation).toMatchObject({ mode: 'MANUAL' });
    const personWithId = await preview(h, w.on, invoice(w.personWithId, '10000.00'));
    expect(personWithId.allocationSkipped).toBeNull();
    expect(personWithId.allocation).toMatchObject({ mode: 'MANUAL', customerTaxId: '516123452' });
  });

  it('is null under the threshold, on receipts and credit-free types, for a client abroad and for zero-rated export', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    expect((await preview(h, w.on, invoice(w.privateNoNumber, '4999.99'))).allocationSkipped).toBeNull();
    expect((await preview(h, w.on, invoice(w.privateNoNumber, '10000.00', { docType: 'RECEIPT', payment: { method: 'BANK', receivedOn: '2026-11-05' } }))).allocationSkipped).toBeNull();
    expect((await preview(h, w.on, invoice(w.abroad, '10000.00'))).allocationSkipped).toBeNull();
    expect((await preview(h, w.on, invoice(w.abroad, '10000.00', { vatTreatment: 'STANDARD' }))).allocationSkipped).toBeNull();
  });

  it('the boundary is the allocation threshold for the document date (₪5,000 net from 2026-06-01, ₪10,000 before)', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    expect((await preview(h, w.on, invoice(w.privateNoNumber, '5000.00'))).allocationSkipped).toEqual({ reason: 'CUSTOMER_NO_NUMBER' });
    expect((await preview(h, w.on, invoice(w.privateNoNumber, '9000.00', { documentDate: '2026-05-31' }))).allocationSkipped).toBeNull();
  });

  it('issuing is unchanged: the same invoice issues with no allocation number and no refusal', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    const res = await h.app.request('/v1/issued-documents', json(invoice(w.privateNoNumber, '10000.00'), { ...w.on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ allocationNumber: null, allocationSource: null });
  });
});
