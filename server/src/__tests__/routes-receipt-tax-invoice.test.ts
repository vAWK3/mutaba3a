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
    for (const id of [receipt.id, invoice.id]) {
      const doc = await w.get(id);
      expect(doc.nextSteps).toEqual({ main: null, others: [] });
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
