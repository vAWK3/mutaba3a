import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2076 (Basel 2026-12-15): output VAT counts from the tax invoice, or from the receipt (or tax invoice/receipt) when
 * payment comes first; never from a transaction invoice. One loader (`vat-load.ts`), so the VAT summary, its rows and the
 * desk's books band agree. 18% VAT: a 500.00 line is 90.00 VAT, 590.00 gross.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const line = (amount: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: amount }];
const NOVEMBER = 'from=2026-11-01&to=2026-11-30';

async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })))) as { id: string };
  const issue = async (over: Record<string, unknown> = {}) => {
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: line('500.00'), ...over }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  const vat = async (query = NOVEMBER) => ((await read(await h.app.request(`/v1/summaries/vat?${query}`, { headers: on }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
  const rows = async (query = NOVEMBER) => (await read(await h.app.request(`/v1/summaries/vat/rows?${query}&currency=ILS&side=output`, { headers: on }))).items as Array<{ id: string; date: string; vat: string }>;
  const books = async (query = NOVEMBER) => ((await read(await h.app.request(`/v1/summaries/books?${query}`, { headers: on }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
  return { on, issue, vat, rows, books };
}
const pay = (receivedOn: string) => ({ method: 'BANK', receivedOn });

describe('output VAT follows the tax event (MUT-2076)', () => {
  it('a transaction invoice alone adds no output VAT; the VAT summary, its rows and the books band agree', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    await w.issue({ docType: 'PAYMENT_REQUEST' });
    expect(await w.vat()).toBe('0.00');
    expect(await w.rows()).toEqual([]);
    expect(await w.books()).toBe('0.00');
  });

  it('issuing the tax invoice adds it on the tax invoice\'s date', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-10-20' });
    expect(await w.vat('from=2026-10-01&to=2026-10-31')).toBe('0.00');
    // The tax invoice/receipt that settles the request, in full, in November.
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' });
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-04', appliesToDocumentId: request.id, payment: pay('2026-11-04') });
    expect(await w.vat()).toBe('90.00');
    expect(await w.vat('from=2026-11-01&to=2026-11-03')).toBe('0.00');
    expect((await w.rows()).map((r) => [r.date, r.vat])).toEqual([['2026-11-04', '90.00']]);
    expect(await w.books()).toBe('90.00');
    // A plain tax invoice counts on its own date, as before.
    await w.issue({ documentDate: '2026-11-05' });
    expect(await w.vat()).toBe('180.00');
    expect(await w.vat('from=2026-11-05&to=2026-11-30')).toBe('90.00');
  });

  it('a receipt that comes before any tax invoice adds it on the payment date; a tax invoice/receipt after it does not double count', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' });
    await w.issue({ docType: 'RECEIPT', documentDate: '2026-11-03', appliesToDocumentId: request.id, payment: pay('2026-11-03'), lines: line('295.00') });
    expect((await w.rows()).map((r) => [r.date, r.vat])).toEqual([['2026-11-03', '45.00']]);
    expect(await w.vat('from=2026-11-01&to=2026-11-02')).toBe('0.00');
    // The tax invoice/receipt for the rest: the whole Owed's VAT is 90.00 and is counted once.
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', appliesToDocumentId: request.id, payment: pay('2026-11-05'), lines: line('250.00') });
    expect(await w.vat()).toBe('90.00');
    expect((await w.rows()).map((r) => [r.date, r.vat]).sort()).toEqual([['2026-11-03', '45.00'], ['2026-11-05', '45.00']]);
    expect(await w.books()).toBe('90.00');
  });
});
