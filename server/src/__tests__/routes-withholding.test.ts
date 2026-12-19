import { describe, expect, it } from 'vitest';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1322 (ADR-705): withholding tax (ניכוי במקור). The client keeps part of a payment and passes it to the Tax
 * Authority: the payment's whole amount settles, the money that came in is the rest. Today is 2026-11-06 in this harness.
 */
async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const client = async (name: string, documentsPreference?: string) => {
    const c = (await read(await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() })))) as { id: string; version: number };
    if (documentsPreference) expect((await h.app.request(`/v1/customers/${c.id}`, json({ documentsPreference }, { ...on, 'if-match': String(c.version) }, 'PATCH'))).status).toBe(200);
    return c;
  };
  return { on, rami: await client('Rami Haddad', 'TAX_INVOICE_FIRST'), nour: await client('Nour Design') };
}
type World = Awaited<ReturnType<typeof world>>;

const owedOf = async (h: AccountantHarness, w: World, amount: string, customerId: string) =>
  (await read(await h.app.request('/v1/income', json({ kind: 'owed', amount, currency: 'ILS', occurredOn: '2026-11-04', customerId }, { ...w.on, ...idem() })))) as { id: string };
const invoiceFor = async (h: AccountantHarness, w: World, owedId: string, customerId: string, amount: string) =>
  read(await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId, fromEntry: { kind: 'owed', id: owedId }, pricesIncludeVat: true, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: amount, pricesIncludeVat: true }] }, { ...w.on, ...idem() })));
const settleAndIssue = (h: AccountantHarness, w: World, receivableId: string, body: Record<string, unknown>) => h.app.request(`/v1/receivables/${receivableId}/settle-and-issue`, json(body, { ...w.on, ...idem() }));
const issue = (h: AccountantHarness, w: World, body: Record<string, unknown>) =>
  h.app.request('/v1/issued-documents', json({ documentDate: '2026-11-06', currency: 'ILS', language: 'en', pricesIncludeVat: true, ...body }, { ...w.on, ...idem() }));

describe('withholding tax (MUT-1322)', () => {
  it('AC1: a 10,000 tax invoice paid 9,500 with 500 withheld (5%) is settled; the receipt shows 10,000 / 500 / 9,500', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const owed = await owedOf(h, w, '10000.00', w.rami.id);
    const invoice = await invoiceFor(h, w, owed.id, w.rami.id, '10000.00');
    const res = await settleAndIssue(h, w, invoice.receivableId, { amount: '10000.00', paidAt: '2026-11-05', method: 'BANK', withholding: { percent: '5' } });
    expect(res.status, await res.clone().text()).toBe(201);
    const body = await read(res);
    expect(body.receivable).toMatchObject({ outstanding: '0.00', status: 'PAID' });
    expect(body.payment).toMatchObject({ amount: '10000.00', withheld: '500.00', withholdingPercent: '5' });
    expect(body.issue.document).toMatchObject({ docType: 'RECEIPT', gross: '10000.00', withheld: '500.00', withholdingPercent: '5', paymentLines: [{ method: 'BANK', amount: '9500.00' }] });
    const invoiceNow = await read(await h.app.request(`/v1/issued-documents/${invoice.id}`, { headers: w.on }));
    expect(invoiceNow).toMatchObject({ settlement: 'PAID' });
  });

  it('settle (record only) on an Owed a person recorded: an amount withheld settles in full', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const owed = await owedOf(h, w, '2000.00', w.nour.id);
    const res = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ method: 'BANK', withholding: { amount: '200.00' } }, { ...w.on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ receivable: { outstanding: '0.00' }, payment: { amount: '2000.00', withheld: '200.00', withholdingPercent: null } });
  });

  it('settle and issue on an On payment client: the invoice-receipt takes the payment’s withholding', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const owed = await owedOf(h, w, '1180.00', w.nour.id);
    const body = await read(await settleAndIssue(h, w, owed.id, { method: 'CASH', withholding: { percent: '10' } }));
    expect(body.issue).toMatchObject({ status: 'issued', document: { docType: 'TAX_INVOICE_RECEIPT', gross: '1180.00', withheld: '118.00', withholdingPercent: '10', paymentLines: [{ amount: '1062.00' }] } });
  });

  it('issuing a receipt with lines: they hold gross − withheld; else 422 PAYMENT_LINES_TOTAL', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const lines = [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00', pricesIncludeVat: true }];
    const ok = await issue(h, w, { docType: 'RECEIPT', customerId: w.nour.id, lines, withholding: { percent: '5' }, payment: { method: 'BANK', receivedOn: '2026-11-06' } });
    expect(ok.status, await ok.clone().text()).toBe(201);
    expect(await read(ok)).toMatchObject({ gross: '1000.00', withheld: '50.00', paymentLines: [{ amount: '950.00' }] });
    const payments = [{ method: 'BANK', amount: '1000.00', receivedOn: '2026-11-06' }];
    const wrong = await issue(h, w, { docType: 'RECEIPT', customerId: w.nour.id, lines, withholding: { percent: '5' }, payments });
    expect(wrong.status).toBe(422);
    expect((await read(wrong)).error.details).toMatchObject({ reason: 'PAYMENT_LINES_TOTAL' });
  });

  it('refuses withholding on other document types, with an entry, or out of range', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const lines = [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00', pricesIncludeVat: true }];
    const reason = async (res: Response) => ((await read(res)).error?.details as { reason?: string } | undefined)?.reason;
    expect(await reason(await issue(h, w, { docType: 'TAX_INVOICE', customerId: w.nour.id, lines, withholding: { percent: '5' } }))).toBe('FIELD_NOT_ALLOWED_FOR_TYPE');
    for (const withholding of [{ percent: '0' }, { percent: '100' }, { percent: '5.555' }, { amount: '1000.00' }]) {
      expect(await reason(await issue(h, w, { docType: 'RECEIPT', customerId: w.nour.id, lines, withholding, payment: { method: 'CASH', receivedOn: '2026-11-06' } }))).toBe('WITHHOLDING_INVALID');
    }
    const owed = await owedOf(h, w, '1000.00', w.nour.id);
    const res = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ withholding: { percent: '150' } }, { ...w.on, ...idem() }));
    expect(res.status).toBe(422);
  });

  it('AC2: the period report lists the withheld total per client', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const a = await owedOf(h, w, '10000.00', w.nour.id);
    const b = await owedOf(h, w, '2000.00', w.nour.id);
    const c = await owedOf(h, w, '3000.00', w.rami.id);
    for (const [id, withholding] of [[a.id, { percent: '5' }], [b.id, { amount: '100.00' }]] as const) {
      expect((await h.app.request(`/v1/receivables/${id}/settle`, json({ withholding }, { ...w.on, ...idem() }))).status).toBe(201);
    }
    expect((await h.app.request(`/v1/receivables/${c.id}/settle`, json({}, { ...w.on, ...idem() }))).status).toBe(201);
    const res = await h.app.request('/v1/summaries/withholding?from=2026-01-01&to=2026-12-31', { headers: w.on });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toEqual({ from: '2026-01-01', to: '2026-12-31', rows: [{ customerId: w.nour.id, customerName: 'Nour Design', currency: 'ILS', withheld: '600.00', settled: '12000.00', payments: 2 }] });
    // Defaults to this year.
    expect((await read(await h.app.request('/v1/summaries/withholding', { headers: w.on }))).from).toBe('2026-01-01');
  });

  it('WITHHOLDING_TAX on names withholding_tax in /v1/me; off (the default) does not', async () => {
    const on = accountantHarness({ withholdingTax: true });
    expect((await read(await on.app.request('/v1/me', { headers: (await world(on)).on }))).user.features).toContain('withholding_tax');
    const off = accountantHarness();
    expect((await read(await off.app.request('/v1/me', { headers: (await world(off)).on }))).user.features).not.toContain('withholding_tax');
  });

  it('while WITHHOLDING_TAX is off, `withholding` on settle, settle-and-issue and issue is 422 WITHHOLDING_UNAVAILABLE and records nothing; no withholding still works', async () => {
    const h = accountantHarness();
    const w = await world(h);
    const owed = await owedOf(h, w, '2000.00', w.nour.id);
    const refused = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ method: 'BANK', withholding: { percent: '5' } }, { ...w.on, ...idem() }));
    expect(refused.status).toBe(422);
    expect((await read(refused)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'WITHHOLDING_UNAVAILABLE', field: 'withholding' } });
    const settled = await settleAndIssue(h, w, owed.id, { method: 'BANK', withholding: { amount: '100.00' } });
    expect(settled.status).toBe(422);
    expect((await read(settled)).error.details.reason).toBe('WITHHOLDING_UNAVAILABLE');
    const lines = [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00', pricesIncludeVat: true }];
    const issued = await issue(h, w, { docType: 'RECEIPT', customerId: w.nour.id, lines, withholding: { percent: '5' }, payment: { method: 'CASH', receivedOn: '2026-11-06' } });
    expect(issued.status).toBe(422);
    expect((await read(issued)).error.details.reason).toBe('WITHHOLDING_UNAVAILABLE');
    // The owed is still open, and a payment without withholding still settles.
    const plain = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ method: 'BANK' }, { ...w.on, ...idem() }));
    expect(plain.status, await plain.clone().text()).toBe(201);
    expect(await read(plain)).toMatchObject({ payment: { amount: '2000.00', withheld: '0.00' } });
  });
});
