import { describe, expect, it } from 'vitest';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1866 (epic MUT-566, ADR-544): a client's country, and export of services at 0% VAT on issued documents, behind the
 * owner's `issuing_foreign_currency`.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '777777715', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function profile(h: AccountantHarness, foreign = true) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  if (foreign) expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/issuing_foreign_currency`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const client = async (body: Record<string, unknown>) => {
    const res = await h.app.request('/v1/customers', json(body, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return read(res);
  };
  return { on, profileId, client };
}

const invoice = (customerId: string, over: Record<string, unknown> = {}) => ({
  docType: 'TAX_INVOICE',
  documentDate: '2026-11-05',
  currency: 'ILS',
  language: 'en',
  customerId,
  lines: [{ description: 'App development', kind: 'SERVICE', quantity: '1', unitPrice: '10000.00' }],
  ...over,
});

const issue = (h: AccountantHarness, on: Record<string, string>, body: unknown) => h.app.request('/v1/issued-documents', json(body, { ...on, ...idem() }));
const reasonOf = async (res: Response) => ((await read(res)).error.details as { reason?: string }).reason;

describe('a client\'s country (MUT-1866)', () => {
  it('is stored upper case and read back; a client abroad keeps a free-text tax number, at home the Israeli check applies', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    const abroad = await w.client({ name: 'Acme GmbH', kind: 'BUSINESS', country: 'de', taxId: ' DE811569869 ' });
    expect(abroad).toMatchObject({ country: 'DE', taxId: 'DE811569869', taxIdScheme: 'FOREIGN' });
    const home = await w.client({ name: 'Levant Design Ltd.', taxId: '516123452' });
    expect(home).toMatchObject({ country: null, taxIdScheme: 'IL_TAX_ID' });
    const bad = await h.app.request('/v1/customers', json({ name: 'X', country: 'ZZ' }, { ...w.on, ...idem() }));
    expect(bad.status).toBe(422);
    expect(await reasonOf(bad)).toBe('COUNTRY_INVALID');
    expect(await reasonOf(await h.app.request('/v1/customers', json({ name: 'Y', country: 'IL', taxId: 'DE811569869' }, { ...w.on, ...idem() })))).toBe('TAX_ID_INVALID');
    // Moving the client home with a number that is not an Israeli one is refused; clearing the number with it works.
    const patch = (body: unknown, version: number) => h.app.request(`/v1/customers/${abroad.id}`, json(body, { ...w.on, 'if-match': String(version) }, 'PATCH'));
    expect(await reasonOf(await patch({ country: null }, abroad.version))).toBe('TAX_ID_INVALID');
    const moved = await patch({ country: null, taxId: null }, abroad.version);
    expect(moved.status, await moved.clone().text()).toBe(200);
    expect(await read(moved)).toMatchObject({ country: null, taxId: null, taxIdScheme: 'IL_TAX_ID' });
  });
});

describe('export at 0% VAT (MUT-1866)', () => {
  it('a client abroad gets a zero-rated export invoice by default, with the country on the document; no allocation number', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    const abroad = await w.client({ name: 'Acme GmbH', kind: 'BUSINESS', country: 'DE', taxId: 'DE811569869' });
    const preview = await read(await h.app.request('/v1/issued-documents/preview', json(invoice(abroad.id), w.on)));
    expect(preview).toMatchObject({ vatTreatment: 'ZERO_RATED_EXPORT', vat: '0.00', gross: '10000.00', allocation: null });
    const res = await issue(h, w.on, invoice(abroad.id));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ vatTreatment: 'ZERO_RATED_EXPORT', vatRateBasisPoints: 0, vat: '0.00', allocationNumber: null, customer: { name: 'Acme GmbH', country: 'DE', taxId: 'DE811569869' } });
    expect(doc.lines[0]).toMatchObject({ vatRateBasisPoints: 0, vat: '0.00' });
  });

  it('works in a foreign currency too, and the person may switch to standard VAT', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await h.store.representativeRates.putMany([{ currency: 'USD', publishedOn: '2026-11-04', rate: '3.70000000', source: 'BOI', fetchedAt: new Date() }]);
    const abroad = await w.client({ name: 'Acme Inc.', kind: 'BUSINESS', country: 'US' });
    const usd = await read(await issue(h, w.on, invoice(abroad.id, { currency: 'USD', lines: [{ description: 'Dev', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] })));
    expect(usd).toMatchObject({ currency: 'USD', vatTreatment: 'ZERO_RATED_EXPORT', vat: '0.00', fx: { netBase: '3700.00', vatBase: '0.00', grossBase: '3700.00' } });
    const standard = await read(await issue(h, w.on, invoice(abroad.id, { vatTreatment: 'STANDARD' })));
    expect(standard).toMatchObject({ vatTreatment: 'STANDARD', vat: '1800.00' });
  });

  it('refuses export for a client in Israel, on a receipt, and changes nothing for an Israeli client by default', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    const home = await w.client({ name: 'Levant Design Ltd.', taxId: '516123452' });
    const refused = await issue(h, w.on, invoice(home.id, { vatTreatment: 'ZERO_RATED_EXPORT' }));
    expect(refused.status).toBe(422);
    expect(await reasonOf(refused)).toBe('ZERO_RATED_NEEDS_FOREIGN_CUSTOMER');
    const receipt = { docType: 'RECEIPT', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: home.id, payment: { method: 'BANK', receivedOn: '2026-11-05' }, vatTreatment: 'ZERO_RATED_EXPORT', lines: [{ description: 'Paid', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] };
    expect(await reasonOf(await issue(h, w.on, receipt))).toBe('VAT_TREATMENT_NOT_APPLICABLE');
    const small = await read(await issue(h, w.on, invoice(home.id, { lines: [{ description: 'Dev', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] })));
    expect(small).toMatchObject({ vatTreatment: 'STANDARD', vat: '18.00' });
  });

  it('a credit note keeps its original\'s zero rating', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    const abroad = await w.client({ name: 'Acme GmbH', kind: 'BUSINESS', country: 'DE' });
    const original = await read(await issue(h, w.on, invoice(abroad.id)));
    const credit = { docType: 'CREDIT_NOTE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: abroad.id, originalId: original.id, lines: [{ description: 'Refund', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] };
    const res = await issue(h, w.on, credit);
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ vatTreatment: 'ZERO_RATED_EXPORT', vat: '0.00' });
  });

  it('gate off: no default, the field is refused, and the rules offer standard only', async () => {
    const h = accountantHarness();
    const w = await profile(h, false);
    const abroad = await w.client({ name: 'Acme GmbH', kind: 'BUSINESS', country: 'DE' });
    expect((await read(await h.app.request('/v1/issuing/rules', { headers: w.on }))).rules.vatTreatments).toEqual([{ value: 'STANDARD', legendKey: null }]);
    expect(await read(await issue(h, w.on, invoice(abroad.id, { lines: [{ description: 'Dev', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] })))).toMatchObject({ vatTreatment: 'STANDARD', vat: '18.00' });
    expect(await reasonOf(await issue(h, w.on, invoice(abroad.id, { vatTreatment: 'ZERO_RATED_EXPORT' })))).toBe('FEATURE_OFF');
  });
});
