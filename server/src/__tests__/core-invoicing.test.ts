import { describe, expect, it } from 'vitest';
import { composeDocument, type ComposeInput } from '../issuing/compose.js';
import { buildViewModel } from '../issuing/pdf/model.js';
import { coreRules, packFor } from '../jurisdictions/index.js';
import { smsDocumentText } from '../issuing/sms-text.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';

/**
 * MUT-2419 (ADR-785): a business whose confirmed billing country has no layer issues quotes, invoices, receipts and credit
 * notes under the core rules, with its own tax and a rate per line. Dark behind CORE_INVOICING; Israel's rules never apply.
 */
const BILLING = { legalName: 'Olive Ltd', line1: '1 High St', city: 'Leeds', postalCode: 'LS1 1AA', country: 'GB', taxNumber: 'GB 12' };
const ISSUER = { legalName: 'Olive Ltd', address: '1 High St', city: 'Leeds', email: 'hi@olive.example', tax: { name: 'VAT', rateBasisPoints: 2000 } };
const LINES = [
  { description: 'Design', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' },
  { description: 'Books', kind: 'GOODS', quantity: '2', unitPrice: '30.00', taxRateBasisPoints: 0 },
  { description: 'Heating', kind: 'SERVICE', quantity: '1', unitPrice: '50.00', taxRateBasisPoints: 500 },
];
const ISRAEL = /חשבונית מס|עוסק|ח\.פ|ע\.מ|הקצאה|Allocation|Tax invoice|Company no|dealer/i;

async function world(options: { on?: boolean; confirm?: boolean; issuer?: Record<string, unknown> } = {}) {
  const h = issuingHarness({ quotes: true, invoicingJurisdictions: options.on === false ? ['IL'] : ['IL', 'CORE'] });
  const owner = await person(h);
  await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
  const id = await businessOf(h, owner, 'Olive');
  // With the switch off the door refuses this country, so the address is one confirmed while it was on.
  if (options.confirm !== false && options.on === false) {
    const { line1, ...details } = BILLING;
    await h.store.billingDetails.save({ organizationId: id, details: { ...details, addressLine1: line1 }, expectedVersion: 0, userId: owner.userId, at: h.now() });
  } else if (options.confirm !== false) expect((await h.app.request(`/v1/profiles/${id}/billing-details`, json(BILLING, owner.auth, 'PUT'))).status).toBe(200);
  // The portal: no x-app-platform.
  const on = Object.fromEntries(Object.entries(owner.on(id)).filter(([name]) => !name.startsWith('x-app-')));
  const saved = await h.app.request('/v1/issuer', json({ ...ISSUER, country: 'GB', ...options.issuer }, on, 'PUT'));
  const post = (path: string, body: Record<string, unknown>, headers: Record<string, string> = {}) => h.app.request(path, json(body, { ...on, ...idem(), ...headers }));
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme', ...(options.confirm === false ? {} : { taxId: 'DE 99' }) }, { ...on, ...idem() })));
  const body = (over: Record<string, unknown> = {}) => ({ docType: 'TAX_INVOICE', documentDate: '2026-11-06', currency: 'USD', language: 'en', customerId: customer.id, lines: LINES, ...over });
  if (saved.status === 200) await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'));
  const reason = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason });
  return { h, owner, id, on, saved, post, body, reason, customerId: customer.id as string };
}

describe('issuing under the core rules (MUT-2419)', () => {
  it('saves the details with no dealer type or number asked, and the business’s own tax', async () => {
    const { saved, h, on } = await world();
    expect(saved.status).toBe(200);
    expect(await read(saved)).toMatchObject({ country: 'GB', vatId: 'GB 12', dealerType: 'COMPANY', defaultLanguage: 'en', tax: { name: 'VAT', rateBasisPoints: 2000 } });
    const rules = await read(await h.app.request('/v1/issuing/rules', { headers: on }));
    expect(rules).toMatchObject({ country: 'GB', live: true, rulesVersion: 'core-1.0.0', rules: { vat: { setByBusiness: true }, clearance: null } });
    expect(rules.rules.dealerTypes[0].issues.sort()).toEqual(['CREDIT_NOTE', 'QUOTE', 'RECEIPT', 'TAX_INVOICE']);
    expect((await read(await h.app.request('/v1/issuing/setup', { headers: on }))).liveJurisdictions).toEqual(['IL', 'GB']);
  });

  it('issues an invoice with a rate per line, then its receipt and credit note, each stamped GB and core', async () => {
    const { post, body, h, id } = await world();
    const preview = await read(await post('/v1/issued-documents/preview', body()));
    expect(preview).toMatchObject({ net: '210.00', vat: '22.50', gross: '232.50', allocation: null });
    const res = await post('/v1/issued-documents', body());
    expect(res.status).toBe(201);
    const invoice = await read(res);
    expect(invoice).toMatchObject({ net: '210.00', vat: '22.50', gross: '232.50', vatRateBasisPoints: 2000, jurisdiction: 'GB', jurisdictionPackVersion: 'core-1.0.0', allocationNumber: null, hasIqr: false });
    expect(invoice.lines.map((l: { vatRateBasisPoints: number; vat: string }) => [l.vatRateBasisPoints, l.vat])).toEqual([[2000, '20.00'], [0, '0.00'], [500, '2.50']]);

    const receipt = await post('/v1/issued-documents', body({ docType: 'RECEIPT', appliesToDocumentId: invoice.id, payment: { method: 'BANK', receivedOn: '2026-11-06' }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '232.50' }] }));
    expect(receipt.status).toBe(201);
    const paid = await read(receipt);
    expect(paid).toMatchObject({ gross: '232.50', vat: '0.00', jurisdiction: 'GB' });
    expect(buildViewModel((await h.store.issuing.getById(id, paid.id))!, '#111111', { mark: 'ORIGINAL', originalNumber: null, logo: null }).totals).toEqual([]);

    const other = await read(await post('/v1/issued-documents', body()));
    const credit = await post('/v1/issued-documents', body({ docType: 'CREDIT_NOTE', originalId: other.id, lines: [{ ...LINES[0], taxRateBasisPoints: 2000 }] }));
    expect(credit.status).toBe(201);
    expect(await read(credit)).toMatchObject({ gross: '120.00', issuer: { taxName: 'VAT' } });

    const stored = (await h.store.issuing.getById(id, invoice.id))!;
    for (const language of ['en', 'ar', 'he'] as const) {
      const vm = buildViewModel({ ...stored, language }, '#111111', { mark: 'ORIGINAL', originalNumber: null, logo: null });
      expect(JSON.stringify([vm.title, vm.legalTitle, vm.issuer, vm.customer, vm.meta, vm.totals, vm.lines])).not.toMatch(ISRAEL);
      expect(vm.legalTitle).toBeNull();
    }
    const vm = buildViewModel(stored, '#111111', { mark: 'ORIGINAL', originalNumber: null, logo: null });
    expect(vm.title).toBe('Invoice');
    expect(vm.issuer.idLine).toBe('Tax no. GB 12');
    expect(vm.totals.map((t) => `${t.label} ${t.value}`)).toEqual(['Total before VAT $210.00', 'VAT 20% $20.00', 'VAT 5% $2.50', 'VAT 0% $0.00']);
    expect(vm.lines.map((l) => l.tax)).toEqual(['VAT 20%', 'VAT 0%', 'VAT 5%']);
    expect(smsDocumentText({ language: 'en', businessName: 'Olive', docType: 'TAX_INVOICE', number: 1, rulesVersion: 'core-1.0.0', link: 'x' })).toContain('Invoice 1');
  });

  it('MUT-2419: two documents of one type take consecutive numbers, and an issued one can be neither changed nor deleted', async () => {
    const { post, body, h, on, id } = await world();
    const first = await read(await post('/v1/issued-documents', body()));
    const second = await read(await post('/v1/issued-documents', body()));
    expect(second.number).toBe(first.number + 1);
    const read1 = async () => read(await h.app.request(`/v1/issued-documents/${first.id}`, { headers: on }));
    const before = await read1();
    const stored = { ...(await h.store.issuing.getById(id, first.id))! };
    for (const method of ['PATCH', 'PUT', 'DELETE']) {
      const res = await h.app.request(`/v1/issued-documents/${first.id}`, json({ ...body(), documentDate: '2026-11-07', lines: [LINES[0]] }, { ...on, ...idem(), 'if-match': '1' }, method));
      expect([404, 405], method).toContain(res.status);
    }
    expect(await read1()).toEqual(before);
    expect(await h.store.issuing.getById(id, first.id)).toEqual(stored);
  });

  it('turns a mixed-rate quote into an invoice with the same rates, whole or by share', async () => {
    const { post, body, h, on } = await world();
    const quote = await read(await post('/v1/issued-documents', body({ docType: 'QUOTE' })));
    expect(quote).toMatchObject({ displayNumber: 'QT-0001', gross: '232.50' });
    const start = async (query: string) => (await read(await h.app.request(`/v1/issued-documents/${quote.id}/convert-start?docType=TAX_INVOICE&${query}`, { headers: on }))).start;
    const half = await start('mode=PERCENT&percent=50');
    expect(half.lines.map((l: { taxRateBasisPoints: number }) => l.taxRateBasisPoints)).toEqual([2000, 500, 0]);
    const whole = await start('mode=FULL');
    const converted = await post('/v1/issued-documents', body({ lines: whole.lines, pricesIncludeVat: whole.pricesIncludeVat, fromQuote: { id: quote.id, share: { mode: 'FULL' } } }));
    expect(converted.status).toBe(201);
    expect(await read(converted)).toMatchObject({ gross: '232.50', vat: '22.50', fromQuote: { outcome: 'AS_QUOTED' } });
  });

  it('charges no tax when the business set none, and refuses a rate until it does', async () => {
    const { post, body, reason, h, id } = await world({ issuer: { tax: null, vatId: '' } });
    expect(await reason(await post('/v1/issued-documents', body()))).toEqual({ status: 422, reason: 'TAX_NOT_SET' });
    const plain = await read(await post('/v1/issued-documents', body({ lines: [LINES[0]] })));
    expect(plain).toMatchObject({ gross: '100.00', vat: '0.00', vatRateBasisPoints: 0 });
    const vm = buildViewModel((await h.store.issuing.getById(id, plain.id))!, '#111111', { mark: 'ORIGINAL', originalNumber: null, logo: null });
    expect([vm.totals, vm.issuer.idLine]).toEqual([[], null]);
  });

  it('a credit note keeps its invoice’s rates', async () => {
    const { post, body, reason } = await world();
    const invoice = await read(await post('/v1/issued-documents', body()));
    const credit = (line: Record<string, unknown>) => post('/v1/issued-documents', body({ docType: 'CREDIT_NOTE', originalId: invoice.id, lines: [line] }));
    expect(await reason(await credit(LINES[0]!))).toEqual({ status: 422, reason: 'TAX_RATE_REQUIRED' });
    expect(await reason(await credit({ ...LINES[0], taxRateBasisPoints: 1700 }))).toEqual({ status: 422, reason: 'TAX_RATE_NOT_ON_ORIGINAL' });
  });

  it('MUT-2743: credit notes give back no more at a rate than the invoice charged at it', async () => {
    const { post, body } = await world();
    // 120.00 at 20%, 60.00 at 0%, 52.50 at 5%.
    const invoice = await read(await post('/v1/issued-documents', body()));
    const credit = async (unitPrice: string, taxRateBasisPoints: number) => {
      const res = await post('/v1/issued-documents', body({ docType: 'CREDIT_NOTE', originalId: invoice.id, lines: [{ description: 'Back', kind: 'SERVICE', quantity: '1', unitPrice, taxRateBasisPoints }] }));
      return { status: res.status, details: (await read(res)).error?.details };
    };
    expect(await credit('150.00', 2000)).toMatchObject({ status: 422, details: { reason: 'CREDIT_EXCEEDS_ORIGINAL', maximum: '12000', taxRateBasisPoints: 2000 } });
    expect((await credit('60.00', 2000)).status).toBe(201);
    expect(await credit('60.00', 2000)).toMatchObject({ status: 422, details: { maximum: '4800', taxRateBasisPoints: 2000 } });
    expect((await credit('40.00', 2000)).status).toBe(201);
    expect((await credit('50.00', 500)).status).toBe(201);
    expect((await credit('60.00', 0)).status).toBe(201);
  });

  it('refuses the document types that belong to a country, and withholding', async () => {
    const { post, body, reason } = await world();
    for (const docType of ['TAX_INVOICE_RECEIPT', 'PAYMENT_REQUEST']) {
      const payment = docType === 'TAX_INVOICE_RECEIPT' ? { payment: { method: 'CASH', receivedOn: '2026-11-06' } } : {};
      expect(await reason(await post('/v1/issued-documents', body({ docType, ...payment })))).toEqual({ status: 422, reason: 'DOCUMENT_TYPE_NOT_AVAILABLE' });
    }
  });

  it('is off without the switch, and needs the confirmed billing address', async () => {
    const off = await world({ on: false });
    expect(await off.reason(off.saved)).toEqual({ status: 422, reason: 'JURISDICTION_NOT_LIVE' });
    const unconfirmed = await world({ confirm: false });
    expect(await unconfirmed.reason(unconfirmed.saved)).toEqual({ status: 409, reason: 'BILLING_COUNTRY_REQUIRED' });
  });

  it('a phone build that doesn’t know these documents is told to update', async () => {
    const { post, body } = await world();
    const res = await post('/v1/issued-documents', body(), { 'x-app-platform': 'ios', 'x-app-build': '9999' });
    expect((await read(res)).error.code).toBe('APP_UPDATE_REQUIRED');
  });

  const SAVED_AS_ISRAELI = { confirm: false, issuer: { country: 'IL', vatId: '515251312', dealerType: 'COMPANY', tax: undefined } };

  it('MUT-2743: a business with Israeli documents can’t confirm another country', async () => {
    const w = await world(SAVED_AS_ISRAELI);
    expect((await w.post('/v1/issued-documents', w.body({ currency: 'ILS', lines: [LINES[0]] }))).status).toBe(201);
    expect(await w.reason(await w.h.app.request(`/v1/profiles/${w.id}/billing-details`, json(BILLING, w.owner.auth, 'PUT')))).toEqual({ status: 409, reason: 'COUNTRY_LOCKED' });
    expect((await w.h.app.request(`/v1/profiles/${w.id}/billing-details`, json({ ...BILLING, country: 'IL', taxNumber: null }, w.owner.auth, 'PUT'))).status).toBe(200);
  });

  it('details saved as Israeli are to do again once the billing address is elsewhere, and nothing is issued until then', async () => {
    const w = await world(SAVED_AS_ISRAELI);
    expect(w.saved.status).toBe(200);
    const setup = async () => read(await w.h.app.request('/v1/issuing/setup', { headers: w.on }));
    expect(await setup()).toMatchObject({ canIssue: true, steps: { details: 'done' } });
    expect((await w.h.app.request(`/v1/profiles/${w.id}/billing-details`, json(BILLING, w.owner.auth, 'PUT'))).status).toBe(200);
    expect(await setup()).toMatchObject({ canIssue: false, missing: ['DETAILS'], steps: { details: 'todo' } });
    expect(await w.reason(await w.post('/v1/issued-documents', w.body({ lines: [LINES[0]] })))).toEqual({ status: 409, reason: 'ISSUING_SETUP_INCOMPLETE' });
    const version = (await w.h.store.issuing.getIssuer(w.id))!.version;
    const moved = await w.h.app.request('/v1/issuer', json(ISSUER, { ...w.on, 'if-match': `"${version}"` }, 'PUT'));
    expect(moved.status).toBe(200);
    expect(await read(moved)).toMatchObject({ country: 'GB', vatId: 'GB 12' });
    expect(await setup()).toMatchObject({ canIssue: true, missing: [] });
    expect((await w.post('/v1/issued-documents', w.body())).status).toBe(201);
  });

  it('Israel takes no rate from a line or a business', async () => {
    const w = await world({ confirm: false, issuer: { country: 'IL', vatId: '515251312', dealerType: 'COMPANY', tax: undefined } });
    expect(await w.reason(await w.post('/v1/issued-documents', w.body({ currency: 'ILS' })))).toEqual({ status: 422, reason: 'TAX_RATE_SET_BY_COUNTRY' });
    const version = (await w.h.store.issuing.getIssuer(w.id))!.version;
    const taxed = await w.h.app.request('/v1/issuer', json({ ...ISSUER, vatId: '515251312', dealerType: 'COMPANY' }, { ...w.on, 'if-match': `"${version}"` }, 'PUT'));
    expect(await w.reason(taxed)).toEqual({ status: 422, reason: 'FIELD_NOT_FOR_COUNTRY' });
  });
});

describe('composing with a rate per line', () => {
  const core = coreRules('GB', { timezone: 'UTC', defaultCurrency: 'USD' });
  const line = (unitPriceMinor: bigint, over: Partial<ComposeInput['lines'][number]> = {}) => ({ description: 'x', kind: 'SERVICE' as const, quantityMilli: 1_000n, unitPriceMinor, discountMinor: 0n, ...over });
  const compose = (over: Partial<ComposeInput>) =>
    composeDocument({ pack: core, docType: 'TAX_INVOICE', currency: 'USD', documentDate: '2026-11-06', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, vatRateBasisPoints: 2000, lines: [], ...over });

  it('an all-inclusive document totals what was typed, less its discount', () => {
    const doc = compose({ pricesIncludeVat: true, documentDiscountMinor: 1_000n, lines: [line(12_000n), line(10_500n, { taxRateBasisPoints: 500 }), line(3_333n, { taxRateBasisPoints: 0 })] });
    expect(doc.grossMinor).toBe(24_833n);
    expect(doc.lines.reduce((s, l) => s + l.vatMinor, 0n)).toBe(doc.vatMinor);
  });

  it('gives exactly Israel’s figures when every line has one rate', () => {
    const israel = packFor('IL');
    const rate = israel.vat.rateOn('2026-11-06');
    for (const pricesIncludeVat of [false, true]) {
      const lines = [line(3_333n), line(777n, { pricesIncludeVat: !pricesIncludeVat }), line(9_999n, { vatExempt: true }), line(101n)];
      const same = { currency: 'ILS', pricesIncludeVat, documentDiscountMinor: 457n, lines };
      expect(compose({ ...same, vatRateBasisPoints: rate })).toEqual(compose({ ...same, pack: israel, vatRateBasisPoints: rate }));
    }
  });
});
