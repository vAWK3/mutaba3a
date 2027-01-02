import { describe, expect, it } from 'vitest';
import { readerFor } from '../general-ledger/reader.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-667 (epic MUT-566, ADR-544): documents in USD, EUR and JOD carry their shekel equivalent at the Bank of Israel
 * representative rate published on or before their date, frozen at issue, behind the owner's `issuing_foreign_currency`.
 * The harness has no BOI_RATES_URL: rates come from the store, seeded here (the fetch is covered by representative-rate.test).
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
  const business = await read(await h.app.request('/v1/customers', json({ name: 'Levant Design Ltd.', taxId: '516123452' }, { ...on, ...idem() })));
  return { on, profileId, business: business.id as string };
}

async function rates(h: AccountantHarness, rows: Array<[currency: string, publishedOn: string, rate: string]>) {
  await h.store.representativeRates.putMany(rows.map(([currency, publishedOn, rate]) => ({ currency, publishedOn, rate, source: 'BOI' as const, fetchedAt: new Date() })));
}

const invoice = (customerId: string, over: Record<string, unknown> = {}) => ({
  docType: 'TAX_INVOICE',
  documentDate: '2026-11-05',
  currency: 'USD',
  language: 'en',
  customerId,
  lines: [{ description: 'App development', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }],
  ...over,
});

const issue = (h: AccountantHarness, on: Record<string, string>, body: unknown) => h.app.request('/v1/issued-documents', json(body, { ...on, ...idem() }));
const preview = (h: AccountantHarness, on: Record<string, string>, body: unknown) => h.app.request('/v1/issued-documents/preview', json(body, on));
const reasonOf = async (res: Response) => ((await read(res)).error.details as { reason?: string }).reason;

describe('issuing in a foreign currency (MUT-667)', () => {
  it('gate off: the rules list ILS only and a USD document is refused as before; an ILS document has no fx', async () => {
    const h = accountantHarness();
    const w = await profile(h, false);
    await rates(h, [['USD', '2026-11-04', '3.7']]);
    expect((await read(await h.app.request('/v1/issuing/rules', { headers: w.on }))).rules.currency).toEqual({ base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: null });
    const refused = await issue(h, w.on, invoice(w.business));
    expect(refused.status).toBe(422);
    expect(await reasonOf(refused)).toBe('CURRENCY_NOT_SUPPORTED');
    const ils = await issue(h, w.on, invoice(w.business, { currency: 'ILS' }));
    expect(ils.status, await ils.clone().text()).toBe(201);
    expect(await read(ils)).toMatchObject({ currency: 'ILS', net: '1000.00', fx: null, vatTreatment: 'STANDARD' });
  });

  it('a USD invoice keeps its dollars and freezes the shekel equivalent at the rate published on or before its date', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    expect((await read(await h.app.request('/v1/issuing/rules', { headers: w.on }))).rules.currency).toEqual({ base: 'ILS', issuing: ['ILS', 'USD', 'EUR', 'JOD'], foreign: ['USD', 'EUR', 'JOD'], rateSource: 'BOI' });
    // Published on the 3rd and the 4th; the 6th is after the document's date and is never taken.
    await rates(h, [['USD', '2026-11-03', '3.69'], ['USD', '2026-11-04', '3.7'], ['USD', '2026-11-06', '3.9']]);
    const shown = await read(await preview(h, w.on, invoice(w.business)));
    expect(shown).toMatchObject({ net: '1000.00', vat: '180.00', gross: '1180.00', fx: { rate: '3.70000000', rateDate: '2026-11-04', source: 'BOI', netBase: '3700.00', vatBase: '666.00', grossBase: '4366.00', proposed: null } });
    const res = await issue(h, w.on, invoice(w.business));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ currency: 'USD', net: '1000.00', vat: '180.00', gross: '1180.00', fx: { baseCurrency: 'ILS', rate: '3.70000000', rateDate: '2026-11-04', source: 'BOI', netBase: '3700.00', vatBase: '666.00', grossBase: '4366.00' } });
    expect(await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }))).toMatchObject({ fx: doc.fx });
  });

  it('every new column is written at insert, and the line nets add up to the shekel subtotal', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await rates(h, [['EUR', '2026-11-04', '3.9012']]);
    const body = invoice(w.business, { currency: 'EUR', discount: '10.00', lines: [{ description: 'A', kind: 'SERVICE', quantity: '3', unitPrice: '333.33' }, { description: 'B', kind: 'GOODS', quantity: '1', unitPrice: '0.01' }] });
    const doc = await read(await issue(h, w.on, body));
    const row = (await h.store.issuing.getById(w.profileId, doc.id))!;
    for (const column of ['baseCurrency', 'fxRate', 'fxRateDate', 'fxRateSource', 'netBaseMinor', 'vatBaseMinor', 'grossBaseMinor'] as const) expect(row[column], column).not.toBeNull();
    expect(row.fxRateProposed).toBeNull();
    // 999.99 + 0.01 = €1,000.00 subtotal × 3.9012 = ₪3,901.20, spread over the lines.
    expect(row.lines.map((l) => l.netBaseMinor)).toEqual([390_116n, 4n]);
    expect(row.netBaseMinor).toBe(386_219n); // €990.00 × 3.9012 = 3862.188 → 3862.19
  });

  it('JOD amounts take three decimals', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await rates(h, [['JOD', '2026-11-05', '5.1234']]);
    const doc = await read(await issue(h, w.on, invoice(w.business, { currency: 'JOD', lines: [{ description: 'Design', kind: 'SERVICE', quantity: '1', unitPrice: '100.500' }] })));
    // 100.500 JOD × 5.1234 = ₪514.90 (514.9017); VAT 18% of it = ₪92.68.
    expect(doc).toMatchObject({ currency: 'JOD', net: '100.500', vat: '18.090', fx: { rate: '5.12340000', netBase: '514.90', vatBase: '92.68', grossBase: '607.58' } });
  });

  it('no rate within a week: 422 FX_RATE_UNAVAILABLE and nothing is numbered', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await rates(h, [['USD', '2026-10-20', '3.6']]);
    const refused = await issue(h, w.on, invoice(w.business));
    expect(refused.status).toBe(422);
    expect(await reasonOf(refused)).toBe('FX_RATE_UNAVAILABLE');
    expect(await reasonOf(await preview(h, w.on, invoice(w.business)))).toBe('FX_RATE_UNAVAILABLE');
    expect((await read(await issue(h, w.on, invoice(w.business, { currency: 'ILS' })))).number).toBe(1);
  });

  it('the person\'s own rate replaces the official one and keeps it beside; also with no official rate', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await rates(h, [['USD', '2026-11-04', '3.7']]);
    const own = await read(await issue(h, w.on, invoice(w.business, { fxRateOverride: { rate: '3.8' } })));
    expect(own.fx).toMatchObject({ rate: '3.80000000', rateDate: '2026-11-05', source: 'ISSUER', proposed: { rate: '3.70000000', rateDate: '2026-11-04', source: 'BOI' }, netBase: '3800.00', vatBase: '684.00' });
    const eur = await issue(h, w.on, invoice(w.business, { currency: 'EUR', fxRateOverride: { rate: '4.0001' } }));
    expect(eur.status, await eur.clone().text()).toBe(201);
    expect((await read(eur)).fx).toMatchObject({ rate: '4.00010000', source: 'ISSUER', proposed: null });
    // The preview takes it too.
    expect((await read(await preview(h, w.on, invoice(w.business, { fxRateOverride: { rate: '3.8' } })))).fx).toMatchObject({ source: 'ISSUER', netBase: '3800.00' });
  });

  it('refuses a malformed rate, a rate on an ILS document, and a rate on a credit note (which keeps its original\'s)', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await rates(h, [['USD', '2026-11-04', '3.7']]);
    for (const bad of ['0', '-1', '1.23456', '1234567', 'x']) expect(await reasonOf(await issue(h, w.on, invoice(w.business, { fxRateOverride: { rate: bad } }))), bad).toBe('FX_RATE_INVALID');
    expect(await reasonOf(await issue(h, w.on, invoice(w.business, { currency: 'ILS', fxRateOverride: { rate: '3.7' } })))).toBe('FX_RATE_NOT_APPLICABLE');
    const original = await read(await issue(h, w.on, invoice(w.business, { fxRateOverride: { rate: '3.6' } })));
    await rates(h, [['USD', '2026-11-05', '4.2']]);
    const credit = { docType: 'CREDIT_NOTE', documentDate: '2026-11-05', currency: 'USD', language: 'en', customerId: w.business, originalId: original.id, lines: [{ description: 'Refund', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] };
    expect(await reasonOf(await issue(h, w.on, { ...credit, fxRateOverride: { rate: '4' } }))).toBe('FX_RATE_FIXED_BY_ORIGINAL');
    const res = await issue(h, w.on, credit);
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await read(res)).fx).toMatchObject({ rate: '3.60000000', rateDate: '2026-11-05', source: 'ISSUER', proposed: { rate: '3.70000000' }, netBase: '360.00' });
  });

  it('MUT-1952: a credit note in another currency than its original is refused CURRENCY_MISMATCH, in either direction', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await rates(h, [['USD', '2026-11-04', '3.7']]);
    const dollars = await read(await issue(h, w.on, invoice(w.business)));
    const shekels = await read(await issue(h, w.on, invoice(w.business, { currency: 'ILS' })));
    const credit = (originalId: string, currency: string) => ({ docType: 'CREDIT_NOTE', documentDate: '2026-11-05', currency, language: 'en', customerId: w.business, originalId, lines: [{ description: 'Refund', kind: 'SERVICE', quantity: '1', unitPrice: '10.00' }] });
    expect(await reasonOf(await issue(h, w.on, credit(dollars.id, 'ILS')))).toBe('CURRENCY_MISMATCH');
    expect(await reasonOf(await issue(h, w.on, credit(shekels.id, 'USD')))).toBe('CURRENCY_MISMATCH');
    expect((await issue(h, w.on, credit(shekels.id, 'ILS'))).status).toBe(201);
  });

  it('the allocation threshold is in shekels, and the person\'s own rate is the one measured', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await rates(h, [['USD', '2026-11-04', '3.5']]);
    // $1,400 at 3.5 = ₪4,900: under the ₪5,000 threshold.
    const under = invoice(w.business, { lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1400.00' }] });
    expect((await read(await preview(h, w.on, under))).allocation).toBeNull();
    // At the person's 3.6 it is ₪5,040: the number is needed, and the panel shows the shekel net.
    const over = { ...under, fxRateOverride: { rate: '3.6' } };
    expect((await read(await preview(h, w.on, over))).allocation).toMatchObject({ mode: 'MANUAL', net: '5040.00' });
    const refused = await issue(h, w.on, over);
    expect(refused.status).toBe(409);
    expect(await reasonOf(refused)).toBe('ALLOCATION_NUMBER_REQUIRED');
    expect((await issue(h, w.on, under)).status).toBe(201);
  });

  it('MUT-2873: money refunded on a dollar credit note is in the journal in shekels, at the note\'s own rate', async () => {
    const h = accountantHarness();
    const w = await profile(h);
    await rates(h, [['USD', '2026-11-04', '3.7'], ['USD', '2026-11-06', '3.9']]);
    const paid = await read(await issue(h, w.on, invoice(w.business, { docType: 'TAX_INVOICE_RECEIPT', payment: { method: 'BANK', receivedOn: '2026-11-05' } })));
    const credit = async (unitPrice: string) => {
      const res = await issue(h, w.on, { docType: 'CREDIT_NOTE', documentDate: '2026-11-05', currency: 'USD', language: 'en', customerId: w.business, originalId: paid.id, lines: [{ description: 'Refund', kind: 'SERVICE', quantity: '1', unitPrice }], paidPart: { mode: 'REFUND', refundedOn: '2026-11-06', method: 'BANK' } });
      expect(res.status, await res.clone().text()).toBe(201);
    };
    // $118 of the $1,180 paid, then the rest.
    await credit('100.00');
    await credit('900.00');
    const { entries } = await readerFor(h.store).entries(w.profileId, '2026-11-01', '2026-11-30', null);
    const notes = entries.filter((e) => e.ref.type === 330);
    // Each note's entry ends with the money going back: the customer's debit and the bank's credit, in agorot.
    expect(notes.map((e) => e.lines.slice(-2).map((l) => [l.side, l.minor]))).toEqual([
      [['D', 43_660n], ['C', 43_660n]],
      [['D', 392_940n], ['C', 392_940n]],
    ]);
  });
});
