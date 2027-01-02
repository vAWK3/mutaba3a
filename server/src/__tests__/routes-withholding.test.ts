import { describe, expect, it } from 'vitest';
import { MALAFAT_REQUIRED_SCOPES, SCOPES } from '../auth/scopes.js';
import { carriedWithholding, sameEntries } from '../payments/correct.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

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
  return { owner, profileId, on, rami: await client('Rami Haddad', 'TAX_INVOICE_FIRST'), nour: await client('Nour Design') };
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
    const summary = await read(res);
    expect(summary).toMatchObject({ from: '2026-01-01', to: '2026-12-31', rows: [{ customerId: w.nour.id, customerName: 'Nour Design', currency: 'ILS', withheld: '600.00', settled: '12000.00', payments: 2 }] });
    expect(summary.rows).toHaveLength(1);
    // MUT-2763 AC5: the payments behind the row add up to it, and the rows to the total of their currency.
    expect(summary.rows[0].items.map((i: { amount: string; withheld: string }) => [i.amount, i.withheld]).sort()).toEqual([['10000.00', '500.00'], ['2000.00', '100.00']]);
    expect(summary.totals).toEqual([{ currency: 'ILS', withheld: '600.00', settled: '12000.00' }]);
    // Defaults to this year.
    expect((await read(await h.app.request('/v1/summaries/withholding', { headers: w.on }))).from).toBe('2026-01-01');
  });

  it('MUT-2763: the report lists single payments, so a key needs payments:read beside summaries:read', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const org = await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    for (const missing of ['payments:read', 'summaries:read']) {
      const key = await read(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Narrow', scopes: MALAFAT_REQUIRED_SCOPES.filter((s) => s !== missing) }, ADMIN)));
      const refused = await h.app.request('/v1/summaries/withholding', { headers: { authorization: `Bearer ${key.secret as string}` } });
      expect([refused.status, (await read(refused)).error.details.required]).toEqual([403, missing]);
    }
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

describe('tax withheld set on a payment already recorded (MUT-2763)', () => {
  const settled = async (h: AccountantHarness, w: World, amount: string, body: Record<string, unknown>) => {
    const owed = await owedOf(h, w, amount, w.nour.id);
    const res = await h.app.request(`/v1/receivables/${owed.id}/settle`, json(body, { ...w.on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return { owed, payment: (await read(res)).payment as { id: string; version: number; number: string } };
  };
  const set = (h: AccountantHarness, w: World, p: { id: string; version: number }, body: Record<string, unknown>) =>
    h.app.request(`/v1/payments/${p.id}/withholding`, json(body, { ...w.on, ...idem(), 'if-match': String(p.version) }, 'PUT'));
  const withheldTotal = async (h: AccountantHarness, w: World) => (await read(await h.app.request('/v1/summaries/withholding?from=2026-01-01&to=2026-12-31', { headers: w.on }))).rows;
  const reasonOf = async (res: Response) => (await read(res)).error.details.reason;

  it('AC1, AC2: recorded at what reached the bank, then raised with 194.70 withheld: nothing is owed', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const { owed, payment } = await settled(h, w, '3894.00', { amount: '3699.30', method: 'BANK', paidAt: '2026-11-05' });
    expect(await withheldTotal(h, w)).toEqual([]);
    const res = await set(h, w, payment, { amount: '3894.00', withholding: { amount: '194.70' } });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(body.reversed).toMatchObject({ id: payment.id, status: 'REVERSED' });
    expect(body.payment).toMatchObject({ amount: '3894.00', withheld: '194.70', withholdingPercent: null, receivedOn: '2026-11-05', allocations: [{ receivableId: owed.id, amount: '3894.00' }] });
    expect(await read(await h.app.request(`/v1/receivables/${owed.id}`, { headers: w.on }))).toMatchObject({ outstanding: '0.00' });
    // AC6: the total follows the payment that stands.
    expect(await withheldTotal(h, w)).toEqual([expect.objectContaining({ withheld: '194.70', currency: 'ILS' })]);
  });

  it('changes and removes it; the entry stays paid in full', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const { owed, payment } = await settled(h, w, '2000.00', { method: 'BANK', withholding: { percent: '10' } });
    const changed = (await read(await set(h, w, payment, { withholding: { percent: '5' } }))).payment;
    expect(changed).toMatchObject({ amount: '2000.00', withheld: '100.00', withholdingPercent: '5' });
    expect(await reasonOf(await set(h, w, changed, { withholding: { percent: '5' } }))).toBe('NOTHING_TO_CORRECT');
    const removed = (await read(await set(h, w, changed, { withholding: null }))).payment;
    expect(removed).toMatchObject({ amount: '2000.00', withheld: '0.00' });
    expect(await withheldTotal(h, w)).toEqual([]);
    expect(await read(await h.app.request(`/v1/receivables/${owed.id}`, { headers: w.on }))).toMatchObject({ outstanding: '0.00' });
  });

  it('refuses all of it withheld, an old version, a payment with a receipt, and anything while the feature is off', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const { payment } = await settled(h, w, '2000.00', { method: 'BANK' });
    expect(await reasonOf(await set(h, w, payment, { withholding: { amount: '2000.00' } }))).toBe('WITHHOLDING_INVALID');
    expect((await set(h, w, { ...payment, version: payment.version + 5 }, { withholding: { percent: '5' } })).status).toBe(409);
    const owed = await owedOf(h, w, '1180.00', w.rami.id);
    const invoice = await invoiceFor(h, w, owed.id, w.rami.id, '1180.00');
    const issued = (await read(await settleAndIssue(h, w, invoice.receivableId, { amount: '1180.00', paidAt: '2026-11-05', method: 'BANK' }))).payment;
    expect(await reasonOf(await set(h, w, issued, { withholding: { percent: '5' } }))).toBe('HAS_DOCUMENT');

    const off = accountantHarness({});
    const v = await world(off);
    const plain = await settled(off, v, '2000.00', { method: 'BANK' });
    expect(await reasonOf(await set(off, v, plain.payment, { withholding: { percent: '5' } }))).toBe('WITHHOLDING_UNAVAILABLE');
  });

  it('MUT-2763: correcting only the date or the notes keeps what was withheld, and the Owed stays settled', async () => {
    // POST …/correct is the API key's (and Malafat's) route; a person corrects through PUT …/withholding.
    const h = accountantHarness({ withholdingTax: true });
    const org = (await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))) as { id: string };
    const key = (await read(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, ADMIN)))) as { secret: string };
    const auth = { authorization: `Bearer ${key.secret}` };
    const ok = async (res: Response | Promise<Response>) => {
      const r = await res;
      expect(r.status, await r.clone().text()).toBeLessThan(300);
      return read(r);
    };
    await ok(h.app.request('/v1/settings/vat', json({ rateBasisPoints: 1800, effectiveFrom: '2015-01-01' }, auth, 'PUT')));
    const customer = await ok(h.app.request('/v1/customers', json({ name: 'Haddad' }, { ...auth, ...idem() })));
    const project = await ok(h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Lawsuit', currency: 'ILS' }, { ...auth, ...idem() })));
    const agreement = { projectId: project.id, amount: '3894.00', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: '2026-10-01', paymentTerms: 'EOM', installments: [{ label: 'I1', amount: '3894.00', trigger: { type: 'IMMEDIATE' }, dueDate: '2026-11-01' }] };
    const terms = await ok(h.app.request('/v1/agreements/preview', json(agreement, auth)));
    await ok(h.app.request('/v1/agreements', json({ ...agreement, previewToken: terms.previewToken }, { ...auth, ...idem() })));
    const owed = ((await ok(h.app.request(`/v1/receivables?projectId=${project.id}`, { headers: auth }))).items as Array<{ id: string }>)[0]!;
    const money = { customerId: customer.id, currency: 'ILS', amount: '3894.00', allocations: [{ receivableId: owed.id, amount: '3894.00' }], withholding: { amount: '194.70' } };
    const allocation = await ok(h.app.request('/v1/allocations/preview', json(money, auth)));
    const recorded = await ok(h.app.request('/v1/payments', json({ ...money, receivedOn: '2026-11-05', method: 'BANK', previewToken: allocation.previewToken }, { ...auth, ...idem() })));
    const payment = (recorded.payment ?? recorded) as { id: string; withheld: string };
    expect(payment.withheld).toBe('194.70');
    const correct = async (id: string, over: Record<string, unknown>) => {
      const body = { amount: '3894.00', receivedOn: '2026-11-05', method: 'BANK', allocations: money.allocations, ...over };
      const preview = await ok(h.app.request(`/v1/payments/${id}/correct/preview`, json(body, auth)));
      return (await ok(h.app.request(`/v1/payments/${id}/correct`, json({ ...body, previewToken: preview.previewToken, reasonCode: 'ENTERED_BY_MISTAKE' }, { ...auth, ...idem() })))).payment as { id: string };
    };
    const dated = await correct(payment.id, { receivedOn: '2026-11-04' });
    expect(dated).toMatchObject({ receivedOn: '2026-11-04', amount: '3894.00', withheld: '194.70' });
    const noted = await correct(dated.id, { receivedOn: '2026-11-04', notes: 'Certificate received' });
    expect(noted).toMatchObject({ notes: 'Certificate received', withheld: '194.70' });
    expect(await read(await h.app.request(`/v1/receivables/${owed.id}`, { headers: auth }))).toMatchObject({ outstanding: '0.00' });
  });

  it('money left on account stays there', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const owed = await owedOf(h, w, '1000.00', w.nour.id);
    const received = await read(await h.app.request('/v1/income', json({ kind: 'received', amount: '1000.00', currency: 'ILS', occurredOn: '2026-11-05', customerId: w.nour.id, method: 'BANK' }, { ...w.on, ...idem() })));
    const applied = await h.app.request(`/v1/payments/${received.id}/apply`, json({ allocations: [{ receivableId: owed.id, amount: '600.00' }], issue: false }, { ...w.on, ...idem() }));
    expect(applied.status, await applied.clone().text()).toBeLessThan(300);
    const now = await read(await h.app.request(`/v1/payments/${received.id}`, { headers: w.on }));
    const res = await set(h, w, now, { withholding: { percent: '5' } });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).payment).toMatchObject({ amount: '1000.00', withheld: '50.00', unallocated: '400.00', allocations: [{ receivableId: owed.id, amount: '600.00' }] });
  });

  it('is refused, with nothing changed, once an invoice was issued for what the payment paid', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const { owed, payment } = await settled(h, w, '1180.00', { method: 'BANK' });
    await invoiceFor(h, w, owed.id, w.nour.id, '1180.00');
    const now = await read(await h.app.request(`/v1/payments/${payment.id}`, { headers: w.on }));
    const res = await set(h, w, now, { withholding: { percent: '5' } });
    expect([res.status, await reasonOf(res)]).toEqual([409, 'HAS_DOCUMENT']);
    expect(await read(await h.app.request(`/v1/payments/${payment.id}`, { headers: w.on }))).toMatchObject({ status: 'POSTED', withheld: '0.00', version: now.version });
  });

  it('is not the profile’s accountant’s to set', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const { payment } = await settled(h, w, '2000.00', { method: 'BANK' });
    const accountant = await shared(h, w.owner, w.profileId);
    const res = await set(h, { ...w, on: accountant.on(w.profileId) }, payment, { withholding: { percent: '5' } });
    expect(res.status).toBe(403);
    expect(await withheldTotal(h, w)).toEqual([]);
  });

  it('is not another person’s to set', async () => {
    const h = accountantHarness({ withholdingTax: true });
    const w = await world(h);
    const { payment } = await settled(h, w, '2000.00', { method: 'BANK' });
    const stranger = await world(h);
    expect((await set(h, stranger, payment, { withholding: { percent: '5' } })).status).toBe(404);
  });
});

describe('the withheld part of a correction (MUT-2763)', () => {
  const parse = (t: string) => BigInt(Math.round(Number(t) * 100));
  const original = { amountMinor: 200_000n, withheldMinor: 10_000n, withholdingRateBp: 500 };
  it('AC3: left out keeps it, and its percent only while the amount stays', () => {
    expect(carriedWithholding(undefined, original, 200_000n, parse)).toEqual({ withheldMinor: 10_000n, rateBasisPoints: 500 });
    expect(carriedWithholding(undefined, original, 210_000n, parse)).toEqual({ withheldMinor: 10_000n, rateBasisPoints: null });
    expect(() => carriedWithholding(undefined, original, 9_000n, parse)).toThrow();
  });
  it('null removes it; a value replaces it', () => {
    expect(carriedWithholding(null, original, 200_000n, parse)).toBeNull();
    expect(carriedWithholding({ percent: '10' }, original, 200_000n, parse)).toEqual({ withheldMinor: 20_000n, rateBasisPoints: 1000 });
  });
  it('keeps the money on the same entries: more tops them up, less leaves the last short', () => {
    const released = [{ receivableId: 'a', amountMinor: 100n }, { receivableId: 'b', amountMinor: 50n }];
    const capacity = new Map([['a', 120n], ['b', 80n]]);
    expect(sameEntries(150n, 150n, released, capacity)).toEqual(released);
    expect(sameEntries(180n, 150n, released, capacity)).toEqual([{ receivableId: 'a', amountMinor: 120n }, { receivableId: 'b', amountMinor: 60n }]);
    expect(sameEntries(120n, 150n, released, capacity)).toEqual([{ receivableId: 'a', amountMinor: 100n }, { receivableId: 'b', amountMinor: 20n }]);
    expect(sameEntries(500n, 150n, released, capacity)).toEqual([{ receivableId: 'a', amountMinor: 120n }, { receivableId: 'b', amountMinor: 80n }]);
    expect(sameEntries(500n, 500n, [], capacity)).toEqual([]);
    // 50 left on account stays there; only the 10 added is placed.
    expect(sameEntries(200n, 200n, released, capacity)).toEqual(released);
    expect(sameEntries(210n, 200n, released, capacity)).toEqual([{ receivableId: 'a', amountMinor: 110n }, { receivableId: 'b', amountMinor: 50n }]);
  });
});
