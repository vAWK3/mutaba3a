import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';

/** MUT-2836: what a closed month reported as output VAT stays, whatever happens to the money later. 500.00 net is 90.00 VAT. Today is 2026-11-06. */
async function world() {
  const h = issuingHarness({ store: new MemoryLedgerStore(), cheques: true, documentFlow: true });
  const owner = await person(h);
  await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'));
  await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'));
  const must = async (path: string, body: unknown, status: number) => {
    const res = await h.app.request(path, json(body, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(status);
    return read(res);
  };
  const customer = await must('/v1/customers', { name: 'Acme Digital Ltd.' }, 201);
  const issue = (docType: string, documentDate: string, over: Record<string, unknown> = {}) =>
    must('/v1/issued-documents', { docType, documentDate, currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: docType === 'RECEIPT' ? '590.00' : '500.00' }], ...(docType === 'RECEIPT' ? { payment: { method: 'BANK', receivedOn: documentDate } } : {}), ...over }, 201);
  const vat = async (from: string, to: string) => ((await read(await h.app.request(`/v1/summaries/vat?from=${from}&to=${to}`, { headers: on }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
  const months = async () => ({ september: await vat('2026-09-01', '2026-09-30'), october: await vat('2026-10-01', '2026-10-31'), november: await vat('2026-11-01', '2026-11-30') });
  return { h, on, profileId, must, issue, months, close: (month: string) => must('/v1/close', { month }, 200) };
}

describe('output VAT of a closed month (MUT-2836)', () => {
  it('a cheque that bounces later leaves the month its receipt was reported in', async () => {
    const w = await world();
    const request = await w.issue('PAYMENT_REQUEST', '2026-10-01');
    await w.issue('RECEIPT', '2026-10-20', { appliesToDocumentId: request.id, payment: { method: 'CHEQUE', receivedOn: '2026-10-20', cheque: { number: '000123', bankCode: '12', branch: '600', account: '123456', maturityOn: '2026-11-01' } } });
    expect(await w.months()).toEqual({ september: '0.00', october: '90.00', november: '0.00' });
    await w.close('2026-10');
    const [cheque] = (await read(await w.h.app.request('/v1/cheques', { headers: w.on }))).items;
    const res = await w.h.app.request(`/v1/cheques/${cheque.id}/bounce`, json({ returnedOn: '2026-11-06', returnReasonCode: 'OTHER', returnReasonNote: 'No funds' }, { ...w.on, ...idem(), 'if-match': `"${cheque.version}"` }));
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await w.months()).toMatchObject({ october: '90.00', november: '-90.00' });
  });

  it('a credit note that keeps the money for the client leaves the months of the receipt and the invoice', async () => {
    const w = await world();
    const receipt = await w.issue('RECEIPT', '2026-09-20');
    const invoice = await w.issue('TAX_INVOICE', '2026-10-10');
    const [payment] = (await read(await w.h.app.request(`/v1/issuing/recorded-money?documentId=${invoice.id}`, { headers: w.on }))).payments;
    expect(payment.receipt.documentId).toBe(receipt.id);
    await w.must(`/v1/issued-documents/${invoice.id}/recorded-payment`, { paymentId: payment.id, version: payment.version }, 200);
    const reported = await w.months();
    expect(reported).toEqual({ september: '90.00', october: '0.00', november: '0.00' });
    await w.close('2026-10');
    await w.issue('CREDIT_NOTE', '2026-11-05', { originalId: invoice.id, paidPart: { mode: 'KEEP' } });
    expect(await w.months()).toEqual({ ...reported, november: '-90.00' });
  });

  it('MUT-2835: the unused rest of a receipt asks for its tax invoice, for what is left, and counts on that invoice\'s date', async () => {
    const w = await world();
    const lines = (unitPrice: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice }];
    const receipt = await w.issue('RECEIPT', '2026-09-20', { lines: lines('1180.00') });
    const invoice = await w.issue('TAX_INVOICE', '2026-10-10');
    const step = async () => (await read(await w.h.app.request(`/v1/issued-documents/${receipt.id}`, { headers: w.on }))).nextSteps.main;
    expect(await step()).toMatchObject({ docType: 'TAX_INVOICE', amount: '1180.00' });
    const [payment] = (await read(await w.h.app.request(`/v1/issuing/recorded-money?documentId=${invoice.id}`, { headers: w.on }))).payments;
    await w.must(`/v1/issued-documents/${invoice.id}/recorded-payment`, { paymentId: payment.id, version: payment.version }, 200);
    expect(await step()).toMatchObject({ docType: 'TAX_INVOICE', amount: '590.00', appliesToDocumentId: receipt.id });
    const reported = await w.months();
    await w.close('2026-10');
    const rest = await w.issue('TAX_INVOICE', '2026-11-05', { appliesToDocumentId: receipt.id, pricesIncludeVat: true, lines: lines('590.00') });
    expect(await read(await w.h.app.request(`/v1/issued-documents/${rest.id}`, { headers: w.on }))).toMatchObject({ settlement: 'PAID', outstanding: '0.00', originalId: receipt.id });
    expect(await w.months()).toEqual({ ...reported, november: '90.00' });
    expect(await step()).toBeNull();
  });
});
