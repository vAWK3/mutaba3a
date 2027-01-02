import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2167 (ADR-642, flow-map question 1, Basel 2026-12-17): a registered business's receipt with no tax document gets a
 * tax invoice (305) for its amount. The receipt's money is the income: the 305 posts nothing, so income is counted once,
 * and the VAT counts once, from the 305, on the 305's date (the receipt carries none). 18% VAT: 590.00 = 500.00 + 90.00.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const EXEMPT = { ...ISSUER, dealerType: 'EXEMPT', vatId: '039337423' };
const line = (amount: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: amount }];
const paid = (receivedOn = '2026-11-03') => ({ method: 'BANK', receivedOn });
const NOVEMBER = 'from=2026-11-01&to=2026-11-30';

const harness = (flow = true) => issuingHarness({ store: new MemoryLedgerStore(), quotes: true, documentFlow: flow });

async function world(h: AccountantHarness, issuer: Record<string, unknown> = ISSUER) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(issuer, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const newCustomer = async (name: string) => ((await read(await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() })))) as { id: string }).id;
  const customerId = await newCustomer('Acme Digital Ltd.');
  const post = (body: Record<string, unknown>) =>
    h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId, lines: line('500.00'), ...body }, { ...on, ...idem() }));
  const issue = async (body: Record<string, unknown>) => {
    const res = await post(body);
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string; docType: string; number: number; receivableId: string | null; paymentId: string | null; settlement: string };
  };
  const receipt = (over: Record<string, unknown> = {}) => issue({ docType: 'RECEIPT', documentDate: '2026-11-03', payment: paid(), lines: line('590.00'), ...over });
  /** The tax invoice for a receipt: 590.00 with VAT in it. */
  const forReceipt = (receiptId: string, over: Record<string, unknown> = {}) => post({ appliesToDocumentId: receiptId, pricesIncludeVat: true, lines: line('590.00'), ...over });
  const get = async (id: string) => read(await h.app.request(`/v1/issued-documents/${id}`, { headers: on }));
  const vat = async () => ((await read(await h.app.request(`/v1/summaries/vat?${NOVEMBER}`, { headers: on }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
  const vatRows = async () => ((await read(await h.app.request(`/v1/summaries/vat/rows?${NOVEMBER}&currency=ILS&side=output`, { headers: on }))).items as Array<{ date: string; vat: string }>).map((r) => [r.date, r.vat]);
  const books = async () => ((await read(await h.app.request(`/v1/summaries/books?${NOVEMBER}`, { headers: on }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
  /** Every money figure the profile shows: the period, the organization, the client. */
  const money = async () => ({
    period: await read(await h.app.request(`/v1/summaries/period?${NOVEMBER}`, { headers: on })),
    organization: await read(await h.app.request('/v1/summaries/organization', { headers: on })),
    customer: await read(await h.app.request(`/v1/summaries/customers/${customerId}`, { headers: on })),
  });
  return { on, customerId, newCustomer, post, issue, receipt, forReceipt, get, vat, vatRows, books, money };
}

const reasonOf = async (res: Response) => ((await read(res)) as { error: { details?: { reason?: string } } }).error.details?.reason;

describe('a tax invoice for a receipt (MUT-2167)', () => {
  it('posts no second income: every money figure is the same before and after it; it reads paid and links the receipt\'s Received', async () => {
    const h = harness();
    const w = await world(h);
    const receipt = await w.receipt();
    const before = await w.money();
    const res = await w.forReceipt(receipt.id);
    expect(res.status, await res.clone().text()).toBe(201);
    const invoice = (await read(res)) as { id: string; receivableId: string | null; paymentId: string | null; grossMinor?: string };
    expect(invoice.receivableId).toBeNull();
    expect(invoice.paymentId).toBe(receipt.paymentId);
    expect(await w.money()).toEqual(before);
    expect(await w.get(invoice.id)).toMatchObject({ docType: 'TAX_INVOICE', settlement: 'PAID', outstanding: '0.00', originalId: receipt.id });
  });

  it('counts the VAT once, from the tax invoice, on its own date; the receipt alone counted none', async () => {
    const h = harness();
    const w = await world(h);
    const receipt = await w.receipt();
    expect(await w.vat()).toBe('0.00');
    expect((await w.forReceipt(receipt.id, { documentDate: '2026-11-06' })).status).toBe(201);
    expect(await w.vat()).toBe('90.00');
    expect(await w.vatRows()).toEqual([['2026-11-06', '90.00']]);
    expect(await w.books()).toBe('90.00');
  });

  it('one per receipt: a second one is 409 RECEIPT_ALREADY_DOCUMENTED and the VAT stays counted once', async () => {
    const h = harness();
    const w = await world(h);
    const receipt = await w.receipt();
    expect((await w.forReceipt(receipt.id)).status).toBe(201);
    const again = await w.forReceipt(receipt.id);
    expect(again.status).toBe(409);
    expect(await reasonOf(again)).toBe('RECEIPT_ALREADY_DOCUMENTED');
    expect(await w.vat()).toBe('90.00');
  });

  it('is for the receipt\'s amount, client and currency only', async () => {
    const h = harness();
    const w = await world(h);
    const receipt = await w.receipt();
    const short = await w.forReceipt(receipt.id, { lines: line('500.00') });
    expect(short.status).toBe(422);
    expect(await reasonOf(short)).toBe('AMOUNT_MISMATCH');
    const other = await w.newCustomer('Other Ltd.');
    expect((await w.forReceipt(receipt.id, { customerId: other })).status).toBe(404);
    const usd = await w.forReceipt(receipt.id, { currency: 'USD' });
    expect(usd.status).toBeGreaterThanOrEqual(400);
    expect(await w.vat()).toBe('0.00');
  });

  it('refuses a receipt that pays an invoice (its VAT counts through that invoice), and a receipt with no client', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await w.issue({});
    const pays = await w.receipt({ appliesToDocumentId: invoice.id });
    const res = await w.forReceipt(pays.id);
    expect(res.status).toBe(422);
    expect(await reasonOf(res)).toBe('RECEIPT_PAYS_INVOICE');
    const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
    const paysRequest = await w.receipt({ appliesToDocumentId: request.id });
    expect(await reasonOf(await w.forReceipt(paysRequest.id))).toBe('RECEIPT_PAYS_INVOICE');
    const anonymous = await w.receipt({ customerId: undefined, skipCustomer: true });
    expect((await w.forReceipt(anonymous.id)).status).toBe(404);
  });

  it('names a receipt only: not a tax invoice, and never with an entry or a due date', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await w.issue({});
    expect((await w.forReceipt(invoice.id)).status).toBe(404);
    const receipt = await w.receipt();
    const due = await w.forReceipt(receipt.id, { dueDate: '2026-12-05' });
    expect(due.status).toBe(422);
    expect(await reasonOf(due)).toBe('FIELD_NOT_ALLOWED_FOR_TYPE');
  });

  it('is refused while DOCUMENT_FLOW is off', async () => {
    const h = harness(false);
    const w = await world(h);
    const receipt = await w.receipt();
    const res = await w.forReceipt(receipt.id);
    expect(res.status).toBe(422);
    expect(await reasonOf(res)).toBe('FIELD_NOT_ALLOWED_FOR_TYPE');
  });

  it('is never for an exempt dealer (who issues no tax invoice)', async () => {
    const h = harness();
    const w = await world(h, EXEMPT);
    const receipt = await w.receipt();
    expect((await w.forReceipt(receipt.id)).status).toBe(422);
    expect((await w.get(receipt.id)).nextSteps).toEqual({ main: null, others: [] });
  });
});

describe('what a receipt’s tax invoice is refused for (MUT-2167, MUT-2168)', () => {
  it('MUT-2167: a receipt whose Received was reversed is 422 RECEIPT_REVERSED, and no number is used', async () => {
    // The money behind an issued receipt is never reversed by hand (409 HAS_DOCUMENT); a bounced cheque is how it goes back.
    const h = issuingHarness({ store: new MemoryLedgerStore(), quotes: true, documentFlow: true, cheques: true });
    const w = await world(h);
    const cheque = { number: '000123', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2026-11-05' };
    const receipt = await w.receipt({ payment: undefined, payments: [{ method: 'CHEQUE', amount: '590.00', receivedOn: '2026-11-03', cheque }] });
    const recorded = ((await read(await h.app.request('/v1/cheques', { headers: w.on }))) as { items: Array<{ id: string; version: number }> }).items[0]!;
    const bounced = await h.app.request(`/v1/cheques/${recorded.id}/bounce`, { method: 'POST', headers: { ...w.on, 'if-match': String(recorded.version) } });
    expect(bounced.status, await bounced.clone().text()).toBe(200);
    const refused = await w.forReceipt(receipt.id);
    expect(refused.status).toBe(422);
    expect(await reasonOf(refused)).toBe('RECEIPT_REVERSED');
    expect((await w.issue({})).number).toBe(1);
  });

  it('MUT-2167: a receipt’s tax invoice over the threshold for a business client asks for an allocation number like any other', async () => {
    const h = harness();
    const w = await world(h);
    const business = ((await read(await h.app.request('/v1/customers', json({ name: 'Acme Holdings Ltd.', taxId: '516123452' }, { ...w.on, ...idem() })))) as { id: string }).id;
    const receipt = await w.receipt({ customerId: business, lines: line('7080.00') });
    const invoiceFor = (over: Record<string, unknown> = {}) => w.forReceipt(receipt.id, { customerId: business, lines: line('7080.00'), ...over });
    const plain = await w.post({ customerId: business, lines: line('6000.00') });
    const ofReceipt = await invoiceFor();
    for (const res of [plain, ofReceipt]) {
      expect(res.status).toBe(409);
      expect(await reasonOf(res)).toBe('ALLOCATION_NUMBER_REQUIRED');
    }
    const entered = await invoiceFor({ manualAllocation: { number: '123456789', forNumber: 1 } });
    expect(entered.status, await entered.clone().text()).toBe(201);
    expect(await read(entered)).toMatchObject({ number: 1, allocationNumber: '123456789' });
  });

  it('MUT-2167: a receipt that has a tax invoice is not cancelled, and nothing changes', async () => {
    const h = harness();
    const w = await world(h);
    const receipt = await w.receipt();
    const invoice = (await read(await w.forReceipt(receipt.id))) as { id: string };
    const snapshot = async () => ({ receipt: await w.get(receipt.id), invoice: await w.get(invoice.id), money: await w.money(), vat: await w.vat() });
    const before = await snapshot();
    const refused = await h.app.request(`/v1/issued-documents/${receipt.id}/cancel`, json({ reason: 'Wrong' }, { ...w.on, ...idem() }));
    expect(refused.status, await refused.clone().text()).toBe(422);
    expect(await reasonOf(refused)).toBe('NOT_A_PAYMENT_REQUEST');
    expect(await snapshot()).toEqual(before);
  });

  it('MUT-2168: a tax invoice against a cancelled transaction invoice is refused and uses no number', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
    const cancelled = await h.app.request(`/v1/issued-documents/${request.id}/cancel`, json({ reason: 'Wrong' }, { ...w.on, ...idem() }));
    expect(cancelled.status, await cancelled.clone().text()).toBe(200);
    const refused = await w.post({ appliesToDocumentId: request.id, pricesIncludeVat: true, lines: line('590.00') });
    expect(refused.status, await refused.clone().text()).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    expect(await w.vat()).toBe('0.00');
    expect((await w.issue({})).number).toBe(1);
  });
});

describe('the flow map: a receipt without its tax document (MUT-2167)', () => {
  it('the receipt\'s main step is the tax invoice for its amount; once issued, none, and the chain reads DOCUMENTS_RECEIPT', async () => {
    const h = harness();
    const w = await world(h);
    const receipt = await w.receipt();
    expect((await w.get(receipt.id)).nextSteps).toEqual({
      main: { action: 'ISSUE', docType: 'TAX_INVOICE', appliesToDocumentId: receipt.id, quoteId: null, fromEntry: null, amount: '590.00', currency: 'ILS' },
      others: [],
    });
    const invoice = (await read(await w.forReceipt(receipt.id))) as { id: string };
    expect((await w.get(receipt.id)).nextSteps).toEqual({ main: null, others: [] });
    // MUT-2194: the tax invoice may be corrected by a credit note.
    expect((await w.get(invoice.id)).nextSteps).toEqual({ main: null, others: [{ action: 'ISSUE', docType: 'CREDIT_NOTE', appliesToDocumentId: invoice.id, quoteId: null, fromEntry: null, amount: '590.00', currency: 'ILS' }] });
    for (const id of [receipt.id, invoice.id]) {
      const doc = await w.get(id);
      expect(doc.chain.map((i: { id: string; relation: string; state: string }) => [i.id, i.relation, i.state])).toEqual([
        [receipt.id, 'ROOT', 'COLLECTED'],
        [invoice.id, 'DOCUMENTS_RECEIPT', 'COLLECTED'],
      ]);
    }
  });

  it('no step for a receipt that pays an invoice, or has no client', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await w.issue({});
    const pays = await w.receipt({ appliesToDocumentId: invoice.id });
    expect((await w.get(pays.id)).nextSteps).toEqual({ main: null, others: [] });
    const anonymous = await w.receipt({ customerId: undefined, skipCustomer: true });
    expect((await w.get(anonymous.id)).nextSteps).toEqual({ main: null, others: [] });
  });

  it('the rules name the row for a registered business only', async () => {
    const h = harness();
    const w = await world(h);
    const rules = await read(await h.app.request('/v1/issuing/rules', { headers: w.on }));
    const company = rules.rules.dealerTypes.find((d: { value: string }) => d.value === 'COMPANY');
    expect(company.nextSteps).toContainEqual({ from: 'RECEIPT', when: 'WITHOUT_TAX_DOCUMENT', action: 'ISSUE', to: 'TAX_INVOICE', main: true });
    const exempt = rules.rules.dealerTypes.find((d: { value: string }) => d.value === 'EXEMPT');
    expect(exempt.nextSteps.some((s: { from: string }) => s.from === 'RECEIPT')).toBe(false);
  });
});

/**
 * MUT-2168 (ADR-642, flow-map question 2, Basel 2026-12-17): a transaction invoice (300) then a tax invoice (305) for its
 * open amount. The 305 bills the 300's Owed and closes the 300: no second Owed, VAT once over the whole chain, and no
 * tax invoice/receipt against the 300 after it. 500.00 net = 590.00 gross, 90.00 VAT.
 */
describe('a tax invoice for a transaction invoice\'s open amount (MUT-2168)', () => {
  const forRequest = (w: Awaited<ReturnType<typeof world>>, requestId: string, gross: string, over: Record<string, unknown> = {}) =>
    w.post({ appliesToDocumentId: requestId, pricesIncludeVat: true, lines: line(gross), documentDate: '2026-11-05', ...over });

  it('300 → 305 for all of it → receipts: no new Owed, the 300 closes, VAT once on the 305\'s date, the 305 is collected by receipts', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' });
    const before = await w.money();
    expect(await w.vat()).toBe('0.00');
    const res = await forRequest(w, request.id, '590.00');
    expect(res.status, await res.clone().text()).toBe(201);
    const invoice = (await read(res)) as { id: string; receivableId: string | null };
    expect(invoice.receivableId).toBeNull();
    expect(await w.money()).toEqual(before);
    expect(await w.vat()).toBe('90.00');
    expect(await w.vatRows()).toEqual([['2026-11-05', '90.00']]);
    expect(await w.get(request.id)).toMatchObject({ settlement: 'PAID' });
    expect(await w.get(invoice.id)).toMatchObject({ settlement: 'OPEN', outstanding: '590.00' });
    // A tax invoice/receipt against the closed 300 would report the VAT again: refused.
    const again = await w.post({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: request.id, payment: paid('2026-11-05'), lines: line('590.00'), pricesIncludeVat: true });
    expect(again.status).toBe(409);
    expect(await reasonOf(again)).toBe('REQUEST_SETTLED');
    // Payments are receipts against the 305; they add no VAT.
    await w.issue({ docType: 'RECEIPT', documentDate: '2026-11-05', appliesToDocumentId: invoice.id, payment: paid('2026-11-05'), lines: line('300.00') });
    expect(await w.get(invoice.id)).toMatchObject({ settlement: 'PARTLY_PAID', outstanding: '290.00' });
    await w.issue({ docType: 'RECEIPT', documentDate: '2026-11-05', appliesToDocumentId: invoice.id, payment: paid('2026-11-05'), lines: line('290.00') });
    expect(await w.get(invoice.id)).toMatchObject({ settlement: 'PAID', outstanding: '0.00' });
    expect(await w.vat()).toBe('90.00');
    expect(await w.books()).toBe('90.00');
  });

  it('300 → 320 for part → 305 for the rest → 400: the VAT rows add up to the 300\'s VAT once', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' });
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-02', appliesToDocumentId: request.id, payment: paid('2026-11-02'), lines: line('250.00') });
    expect(await w.vat()).toBe('45.00');
    // What is left: 590.00 − 295.00.
    const short = await forRequest(w, request.id, '590.00');
    expect(short.status).toBe(422);
    expect(await reasonOf(short)).toBe('AMOUNT_MISMATCH');
    const res = await forRequest(w, request.id, '295.00');
    expect(res.status, await res.clone().text()).toBe(201);
    const invoice = (await read(res)) as { id: string };
    expect(await w.vat()).toBe('90.00');
    expect((await w.vatRows()).sort()).toEqual([['2026-11-02', '45.00'], ['2026-11-05', '45.00']]);
    await w.issue({ docType: 'RECEIPT', documentDate: '2026-11-05', appliesToDocumentId: invoice.id, payment: paid('2026-11-05'), lines: line('295.00') });
    expect(await w.vat()).toBe('90.00');
    expect(await w.get(invoice.id)).toMatchObject({ settlement: 'PAID' });
    expect(await w.get(request.id)).toMatchObject({ settlement: 'PAID' });
  });

  it('nothing left is 409 REQUEST_SETTLED; a second 305 too; the 300 can no longer be cancelled', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
    expect((await forRequest(w, request.id, '590.00')).status).toBe(201);
    const again = await forRequest(w, request.id, '590.00');
    expect(again.status).toBe(409);
    expect(await reasonOf(again)).toBe('REQUEST_SETTLED');
    const cancel = await h.app.request(`/v1/issued-documents/${request.id}/cancel`, json({}, { ...w.on, ...idem() }));
    expect(cancel.status).toBeGreaterThanOrEqual(400);
    expect(await w.vat()).toBe('90.00');
  });

  it('refused while a payment on the 300 waits for its own document, while the flag is off, and for another client', async () => {
    const h = harness();
    const w = await world(h);
    const request = (await w.issue({ docType: 'PAYMENT_REQUEST' })) as { id: string; receivableId: string | null };
    const settled = await h.app.request('/v1/receivables/settle', json({ customerId: w.customerId, currency: 'ILS', issue: false, allocations: [{ receivableId: request.receivableId, amount: '100.00' }] }, { ...w.on, ...idem() }));
    expect(settled.status, await settled.clone().text()).toBe(201);
    const res = await forRequest(w, request.id, '590.00');
    expect(res.status).toBe(422);
    expect(await reasonOf(res)).toBe('AMOUNT_MISMATCH');
    // The step is not offered then: the payment's own document comes first.
    expect((await w.get(request.id)).nextSteps.others.some((s: { docType: string }) => s.docType === 'TAX_INVOICE')).toBe(false);
    const other = await w.newCustomer('Other Ltd.');
    expect((await forRequest(w, request.id, '490.00', { customerId: other })).status).toBe(404);

    const off = harness(false);
    const v = await world(off);
    const r2 = await v.issue({ docType: 'PAYMENT_REQUEST' });
    const refused = await forRequest(v, r2.id, '590.00');
    expect(refused.status).toBe(422);
    expect(await reasonOf(refused)).toBe('FIELD_NOT_ALLOWED_FOR_TYPE');
  });

  it('the flow map: an open 300 offers the 305 for its open amount (other); after it the chain reads INVOICES_REQUEST and the 300 ISSUED; the 305 offers Record payment, and a credit note while nothing was paid on it', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
    const open = await w.get(request.id);
    expect(open.nextSteps.main).toMatchObject({ action: 'RECORD_PAYMENT', docType: 'TAX_INVOICE_RECEIPT' });
    expect(open.nextSteps.others).toContainEqual({ action: 'ISSUE', docType: 'TAX_INVOICE', appliesToDocumentId: request.id, quoteId: null, fromEntry: null, amount: '590.00', currency: 'ILS' });
    const invoice = (await read(await forRequest(w, request.id, '590.00'))) as { id: string };
    expect((await w.get(request.id)).nextSteps).toEqual({ main: null, others: [] });
    const doc = await w.get(invoice.id);
    expect(doc.nextSteps.main).toMatchObject({ action: 'RECORD_PAYMENT', docType: 'RECEIPT', appliesToDocumentId: invoice.id, amount: '590.00' });
    expect(doc.nextSteps.others).toEqual([{ action: 'ISSUE', docType: 'CREDIT_NOTE', appliesToDocumentId: invoice.id, quoteId: null, fromEntry: null, amount: '590.00', currency: 'ILS' }]);
    expect(doc.chain.map((i: { id: string; relation: string; state: string }) => [i.id, i.relation, i.state])).toEqual([
      [request.id, 'ROOT', 'ISSUED'],
      [invoice.id, 'INVOICES_REQUEST', 'OPEN'],
    ]);
  });

  it('MUT-2195: a payment recorded on the 300\'s Owed after the 305 waits in To issue as a receipt for the 305; it issues and adds no VAT', async () => {
    const h = harness();
    const w = await world(h);
    const request = (await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' })) as { id: string; receivableId: string | null };
    const invoice = (await read(await forRequest(w, request.id, '590.00'))) as { id: string };
    expect(await w.vat()).toBe('90.00');
    const settled = await h.app.request('/v1/receivables/settle', json({ customerId: w.customerId, currency: 'ILS', issue: false, allocations: [{ receivableId: request.receivableId, amount: '200.00' }] }, { ...w.on, ...idem() }));
    expect(settled.status, await settled.clone().text()).toBe(201);
    const list = async () => ((await read(await h.app.request('/v1/documents-due', { headers: w.on }))).groups as Array<{ items: Array<{ kind: string; entry: { kind: string; id: string }; amount: string; appliesToDocumentId: string | null; issuable: boolean }> }>).flatMap((g) => g.items);
    const [item, ...rest] = await list();
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ kind: 'RECEIPT', amount: '200.00', appliesToDocumentId: invoice.id, issuable: true });
    // The 305's own page says the same; the closed 300 has nothing left to do.
    expect((await w.get(invoice.id)).nextSteps.main).toMatchObject({ action: 'ISSUE', docType: 'RECEIPT', appliesToDocumentId: invoice.id, amount: '200.00' });
    expect((await w.get(request.id)).nextSteps).toEqual({ main: null, others: [] });
    const issued = await read(await h.app.request('/v1/documents-due/issue', json({ customerId: w.customerId, items: [item!.entry] }, { ...w.on, ...idem() })));
    expect(issued).toMatchObject({ issued: 1, results: [{ status: 'issued', document: { docType: 'RECEIPT', gross: '200.00', originalId: invoice.id } }] });
    expect(await list()).toEqual([]);
    expect(await w.vat()).toBe('90.00');
    expect(await w.books()).toBe('90.00');
    expect(await w.get(invoice.id)).toMatchObject({ settlement: 'PARTLY_PAID', outstanding: '390.00' });
  });

  it('never for an exempt dealer', async () => {
    const h = harness();
    const w = await world(h, EXEMPT);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
    expect((await forRequest(w, request.id, '500.00')).status).toBe(422);
  });
});

/**
 * MUT-2194 (ADR-642 point 7): a credit note on either 305. It posts nothing, as the 305 posted nothing: every money figure
 * stays, the 305's VAT stays on its date and comes off on the credit note's, and the receipt or the 300 can be billed again.
 */
describe('a credit note on a tax invoice with no Owed of its own (MUT-2194)', () => {
  type World = Awaited<ReturnType<typeof world>>;
  const credit = (w: World, originalId: string, gross = '590.00', over: Record<string, unknown> = {}) =>
    w.post({ docType: 'CREDIT_NOTE', originalId, pricesIncludeVat: true, lines: line(gross), documentDate: '2026-11-06', ...over });
  const okCredit = async (w: World, originalId: string, gross?: string) => {
    const res = await credit(w, originalId, gross);
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  const forRequest = (w: World, requestId: string, gross = '590.00') => w.post({ appliesToDocumentId: requestId, pricesIncludeVat: true, lines: line(gross), documentDate: '2026-11-05' });
  const preview = async (h: AccountantHarness, w: World, originalId: string, gross = '590.00') =>
    (await read(await h.app.request('/v1/issued-documents/preview', json({ docType: 'CREDIT_NOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'en', customerId: w.customerId, originalId, pricesIncludeVat: true, lines: line(gross) }, w.on)))).creditNote;

  it('a receipt\'s 305 credited in full: the VAT is zero, the money unchanged, and the receipt offers its tax invoice again', async () => {
    const h = harness();
    const w = await world(h);
    const receipt = await w.receipt();
    const invoice = (await read(await w.forReceipt(receipt.id))) as { id: string };
    const before = await w.money();
    expect(await preview(h, w, invoice.id)).toEqual({ outstanding: '0.00', paid: '0.00', maximum: '590.00' });
    await okCredit(w, invoice.id);
    expect(await w.money()).toEqual(before);
    expect((await w.vatRows()).sort()).toEqual([['2026-11-05', '90.00'], ['2026-11-06', '-90.00']]);
    expect(await w.vat()).toBe('0.00');
    expect(await w.books()).toBe('0.00');
    const credited = await w.get(invoice.id);
    expect(credited).toMatchObject({ settlement: 'CANCELLED', outstanding: '0.00', nextSteps: { main: null, others: [] } });
    expect(credited.chain.map((i: { relation: string; state: string }) => [i.relation, i.state])).toEqual([['ROOT', 'COLLECTED'], ['DOCUMENTS_RECEIPT', 'CREDITED'], ['CREDITS', 'ISSUED']]);
    expect((await w.get(receipt.id)).nextSteps.main).toMatchObject({ action: 'ISSUE', docType: 'TAX_INVOICE', amount: '590.00' });
    expect((await w.forReceipt(receipt.id, { documentDate: '2026-11-06' })).status).toBe(201);
    expect(await w.vat()).toBe('90.00');
  });

  it('a receipt\'s 305 credited in part takes only that VAT off, and the receipt keeps its tax document', async () => {
    const h = harness();
    const w = await world(h);
    const receipt = await w.receipt();
    const invoice = (await read(await w.forReceipt(receipt.id))) as { id: string };
    await okCredit(w, invoice.id, '118.00');
    expect(await w.vat()).toBe('72.00');
    expect((await w.get(receipt.id)).nextSteps.main).toBeNull();
    expect((await w.get(invoice.id)).nextSteps.others).toMatchObject([{ docType: 'CREDIT_NOTE', amount: '472.00' }]);
  });

  it('a 300\'s 305 credited in full: the VAT is zero, the money unchanged, and the 300 is open; billed again, the VAT counts once', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' });
    const invoice = (await read(await forRequest(w, request.id))) as { id: string };
    const before = await w.money();
    expect(await preview(h, w, invoice.id)).toEqual({ outstanding: '590.00', paid: '0.00', maximum: '590.00' });
    await okCredit(w, invoice.id);
    expect(await w.money()).toEqual(before);
    expect((await w.vatRows()).sort()).toEqual([['2026-11-05', '90.00'], ['2026-11-06', '-90.00']]);
    expect(await w.vat()).toBe('0.00');
    expect(await w.books()).toBe('0.00');
    const reopened = await w.get(request.id);
    expect(reopened).toMatchObject({ settlement: 'OPEN', outstanding: '590.00' });
    expect(reopened.nextSteps.main).toMatchObject({ action: 'RECORD_PAYMENT', docType: 'TAX_INVOICE_RECEIPT', amount: '590.00' });
    expect(reopened.chain.map((i: { relation: string; state: string }) => [i.relation, i.state])).toEqual([['ROOT', 'OPEN'], ['INVOICES_REQUEST', 'CREDITED'], ['CREDITS', 'ISSUED']]);
    // A 320 for part and a 305 for the rest.
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', appliesToDocumentId: request.id, payment: paid('2026-11-05'), lines: line('250.00') });
    expect(await w.vat()).toBe('45.00');
    const again = await w.post({ appliesToDocumentId: request.id, pricesIncludeVat: true, lines: line('295.00'), documentDate: '2026-11-06' });
    expect(again.status, await again.clone().text()).toBe(201);
    expect(await w.vat()).toBe('90.00');
    expect(await w.get(request.id)).toMatchObject({ settlement: 'PAID' });
  });

  it('the credit note in a later month leaves the first month\'s VAT as it was', async () => {
    const h = harness();
    const w = await world(h);
    const month = async (from: string, to: string) => ((await read(await h.app.request(`/v1/summaries/vat?from=${from}&to=${to}`, { headers: w.on }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-10-01' });
    const invoice = (await read(await w.post({ appliesToDocumentId: request.id, pricesIncludeVat: true, lines: line('590.00'), documentDate: '2026-10-20' }))) as { id: string };
    await okCredit(w, invoice.id);
    expect(await month('2026-10-01', '2026-10-31')).toBe('90.00');
    expect(await month('2026-11-01', '2026-11-30')).toBe('-90.00');
    expect(await month('2026-10-01', '2026-11-30')).toBe('0.00');
  });

  it('a 300\'s 305 is credited whole or not at all, not once money was paid on it, and never with a paid part', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' });
    const invoice = (await read(await forRequest(w, request.id))) as { id: string };
    const part = await credit(w, invoice.id, '118.00');
    expect(part.status).toBe(422);
    expect(await reasonOf(part)).toBe('AMOUNT_MISMATCH');
    const refund = await credit(w, invoice.id, '590.00', { paidPart: { mode: 'KEEP' } });
    expect(refund.status).toBe(422);
    expect(await reasonOf(refund)).toBe('PAID_PART_NOT_ALLOWED');
    await w.issue({ docType: 'RECEIPT', documentDate: '2026-11-05', appliesToDocumentId: invoice.id, payment: paid('2026-11-05'), lines: line('200.00') });
    const late = await credit(w, invoice.id);
    expect(late.status).toBe(422);
    expect(await reasonOf(late)).toBe('ORIGINAL_PAID');
    expect((await w.get(invoice.id)).nextSteps.others).toEqual([]);
    expect(await w.vat()).toBe('90.00');
  });
});
