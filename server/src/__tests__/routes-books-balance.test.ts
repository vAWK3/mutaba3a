import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2071 (Basel 2026-12-15, option A): GET /v1/summaries/books, the desk band's balances. Receivables start at the
 * tax invoice; transaction-invoice-only money is its own line. Today is 2026-11-06 in this harness.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const line = (amount: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: amount }];
const PERIOD = 'from=2026-11-01&to=2026-11-30';

async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })))) as { id: string };
  const issue = async (over: Record<string, unknown> = {}) => {
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: line('1000.00'), ...over }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  return { owner, profileId, on, issue };
}
const books = async (h: AccountantHarness, headers: Record<string, string>, query = PERIOD) => h.app.request(`/v1/summaries/books?${query}`, { headers });
const paid = { method: 'BANK', receivedOn: '2026-11-05' };

describe('GET /v1/summaries/books (MUT-2071)', () => {
  it('AC1, AC2: one tax invoice and one transaction invoice: only the tax invoice is a receivable, the other is apart', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    await w.issue();
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', lines: line('500.00') });
    const first = await read(await books(h, w.on));
    expect(first.currencies).toEqual([expect.objectContaining({ currency: 'ILS', receivables: '1180.00', billedWithoutTaxInvoice: '590.00', payables: '0.00', inputVat: '0.00', inputVatWithTaxInvoice: '0.00' })]);
    // The VAT lines are the VAT summary's own figures for the period.
    const summary = (await read(await h.app.request(`/v1/summaries/vat?${PERIOD}`, { headers: w.on }))).currencies[0];
    expect(first.currencies[0]).toMatchObject({ outputVat: summary.outputVat, inputVat: summary.inputVat, inputVatWithTaxInvoice: summary.inputVatWithTaxInvoice });
    // Partly paid by a tax invoice/receipt: what is left stays apart; the 320's own money is not a receivable.
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: request.id, payment: paid, lines: line('200.00') });
    expect((await read(await books(h, w.on))).currencies[0]).toMatchObject({ receivables: '1180.00', billedWithoutTaxInvoice: '354.00' });
    // Covered in full: it leaves the line.
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: request.id, payment: paid, lines: line('300.00') });
    expect((await read(await books(h, w.on))).currencies[0]).toMatchObject({ receivables: '1180.00', billedWithoutTaxInvoice: '0.00' });
  });

  it('a receipt on the tax invoice lowers the receivable; a document dated after `to` is not counted', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    const invoice = await w.issue();
    await w.issue({ docType: 'RECEIPT', appliesToDocumentId: invoice.id, payment: paid, lines: line('180.00') });
    expect((await read(await books(h, w.on))).currencies[0]).toMatchObject({ receivables: '1000.00' });
    expect((await read(await books(h, w.on, 'from=2026-10-01&to=2026-10-31'))).currencies).toEqual([]);
  });

  it('AC5: an accountant reads it under the grant; a personal profile answers 409 NOT_A_BUSINESS', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    await w.issue();
    const accountant = await shared(h, w.owner, w.profileId);
    const res = await books(h, accountant.on(w.profileId));
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject({ vatExempt: false, currencies: [expect.objectContaining({ receivables: '1180.00' })] });
    const personal = await books(h, w.owner.on(w.owner.personalId));
    expect(personal.status).toBe(409);
    expect((await read(personal)).error.details.reason).toBe('NOT_A_BUSINESS');
    expect((await books(h, w.on, 'from=2026-11-30&to=2026-11-01')).status).toBe(422);
    // An exempt dealer: the desk shows no VAT lines.
    const exemptId = await businessOf(h, w.owner, 'Small Studio');
    expect((await h.app.request('/v1/issuer', json({ ...ISSUER, dealerType: 'EXEMPT', vatId: '000000018' }, w.owner.on(exemptId), 'PUT'))).status).toBe(200);
    expect(await read(await books(h, w.owner.on(exemptId)))).toMatchObject({ vatExempt: true, currencies: [] });
  });
});
