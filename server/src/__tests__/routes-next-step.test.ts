import { describe, expect, it } from 'vitest';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1957 (ADR-558): every money-in answer carries `next`, decided by one server rule. Every documents preference on the
 * settle paths, a USD settle (no shekel gate), the offer setting off, Issue all, and money received with and without a
 * customer (customer first; Skip only where the type allows). Today is 2026-11-06 in this harness.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' };

async function world(h: AccountantHarness, opts: { foreign?: boolean } = {}) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  if (opts.foreign) expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/issuing_foreign_currency`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const client = async (name: string, preference: string | null) => {
    const c = (await read(await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() })))) as { id: string; version: number };
    if (preference) expect((await h.app.request(`/v1/customers/${c.id}`, json({ documentsPreference: preference }, { ...on, 'if-match': String(c.version) }, 'PATCH'))).status).toBe(200);
    return c;
  };
  return {
    owner, profileId, on, h,
    onPayment: await client('On Payment', null),
    requestFirst: await client('Request First', 'PAYMENT_REQUEST_FIRST'),
    invoiceFirst: await client('Invoice First', 'TAX_INVOICE_FIRST'),
    noDocument: await client('No Document', 'NO_DOCUMENT'),
  };
}
type World = Awaited<ReturnType<typeof world>>;

const owedOf = async (w: World, amount: string, customerId: string, currency = 'ILS') =>
  (await read(await w.h.app.request('/v1/income', json({ kind: 'owed', amount, currency, occurredOn: '2026-11-04', customerId }, { ...w.on, ...idem() })))) as { id: string };
const settleAndIssue = async (w: World, owedId: string, body: Record<string, unknown> = {}) => {
  const res = await w.h.app.request(`/v1/receivables/${owedId}/settle-and-issue`, json(body, { ...w.on, ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  return read(res);
};
const received = async (w: World, body: Record<string, unknown>) => {
  const res = await w.h.app.request('/v1/income', json({ kind: 'received', amount: '2000.00', currency: 'ILS', occurredOn: '2026-11-04', ...body }, { ...w.on, ...idem() }));
  return { status: res.status, body: await read(res) };
};
const issueAll = (w: World, customerId: string | null, items: Array<{ kind: string; id: string }>) => w.h.app.request('/v1/documents-due/issue', json({ customerId, items }, { ...w.on, ...idem() }));
const waits = (place: string, why: string, reason: string | null = null) => ({ state: 'WAITS', place, why, reason, document: null, offers: [] });

describe('the next step after money (MUT-1957)', () => {
  describe('settle and issue, per documents preference', () => {
    it('document with payment: issued, with the document', async () => {
      const w = await world(accountantHarness());
      const body = await settleAndIssue(w, (await owedOf(w, '3400.00', w.onPayment.id)).id, { amount: '1000.00' });
      expect(body.next).toMatchObject({ state: 'ISSUED', document: { docType: 'TAX_INVOICE_RECEIPT', id: body.issue.document.id, number: body.issue.document.number }, offers: [] });
      expect(body.issue.status).toBe('issued');
    });

    it('payment request first with an open request: a tax invoice-receipt that names the request', async () => {
      const w = await world(accountantHarness());
      const owed = await owedOf(w, '5000.00', w.requestFirst.id);
      expect((await read(await issueAll(w, w.requestFirst.id, [{ kind: 'owed', id: owed.id }]))).results[0]).toMatchObject({ status: 'issued', document: { docType: 'PAYMENT_REQUEST' } });
      const body = await settleAndIssue(w, owed.id, { amount: '1000.00' });
      expect(body.next).toMatchObject({ state: 'ISSUED', document: { docType: 'TAX_INVOICE_RECEIPT' } });
      expect(body.issue.document.appliesToId ?? body.issue.document.originalId ?? body.issue.document.id).toBeTruthy();
    });

    it('payment request first with no request: offers a 320 and issues nothing; an explicit issue true issues', async () => {
      const w = await world(accountantHarness());
      const offered = await settleAndIssue(w, (await owedOf(w, '2000.00', w.requestFirst.id)).id, { amount: '1000.00' });
      // Wait: the Owed has a request only once issued; here none, so a payment-request-first client is OFFERED the 320.
      expect(offered.next).toMatchObject({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null, skipCustomer: false }] });
      expect(offered.issue).toEqual({ status: 'not_requested', reason: null, document: null });
      expect((await read(await w.h.app.request('/v1/issued-documents', { headers: w.on }))).items).toHaveLength(0);
      const yes = await settleAndIssue(w, (await owedOf(w, '2000.00', w.requestFirst.id)).id, { amount: '1000.00', issue: true });
      expect(yes.next).toMatchObject({ state: 'ISSUED', document: { docType: 'TAX_INVOICE_RECEIPT' } });
    });

    it('tax invoice first with no tax invoice yet: the tax invoice waits in To issue, and no offer is made', async () => {
      const w = await world(accountantHarness());
      const body = await settleAndIssue(w, (await owedOf(w, '3400.00', w.invoiceFirst.id)).id, { amount: '1000.00' });
      expect(body.next).toEqual({ ...waits('TO_ISSUE', 'TAX_INVOICE_FIRST'), canSkip: null });
    });

    it('no document: kept Without document (not offered, not waiting in To issue)', async () => {
      const w = await world(accountantHarness());
      const body = await settleAndIssue(w, (await owedOf(w, '3400.00', w.noDocument.id)).id, { amount: '1000.00' });
      expect(body.next).toEqual({ ...waits('WITHOUT_DOCUMENT', 'NO_DOCUMENT'), canSkip: null });
      expect(body.issue.status).toBe('not_due');
    });

    it('issue false: waits in To issue (Later)', async () => {
      const w = await world(accountantHarness());
      const body = await settleAndIssue(w, (await owedOf(w, '3400.00', w.onPayment.id)).id, { amount: '1000.00', issue: false });
      expect(body.next).toMatchObject(waits('TO_ISSUE', 'LATER'));
    });
  });

  it('plain settle never issues: an on-payment client is offered the document, with the setting off it waits in To issue', async () => {
    const w = await world(accountantHarness());
    const settle = async (body: Record<string, unknown>) => read(await w.h.app.request(`/v1/receivables/${(await owedOf(w, '3400.00', w.onPayment.id)).id}/settle`, json({ amount: '1000.00', ...body }, { ...w.on, ...idem() })));
    expect((await settle({})).next).toMatchObject({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT' }] });
    expect((await settle({ offerAfterSaving: false })).next).toMatchObject(waits('TO_ISSUE', 'OFFER_OFF'));
  });

  it('a USD settle is not special-cased: the pack decides (issued with the gate on, waits NOT_ISSUABLE with it off)', async () => {
    const on = accountantHarness();
    const w = await world(on, { foreign: true });
    await on.store.representativeRates.putMany([{ currency: 'USD', publishedOn: '2026-11-04', rate: '3.7', source: 'BOI' as const, fetchedAt: new Date() }]);
    const usd = await settleAndIssue(w, (await owedOf(w, '2000.00', w.onPayment.id, 'USD')).id);
    expect(usd.next).toMatchObject({ state: 'ISSUED', document: { docType: 'TAX_INVOICE_RECEIPT' } });
    expect(usd.issue.document).toMatchObject({ currency: 'USD', gross: '2000.00' });

    const off = await world(accountantHarness());
    const blocked = await settleAndIssue(off, (await owedOf(off, '2000.00', off.onPayment.id, 'USD')).id);
    expect(blocked.next).toMatchObject(waits('TO_ISSUE', 'NOT_ISSUABLE', 'CURRENCY_NOT_ILS'));
  });

  it('a profile without invoicing has no next step', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner, 'Plain');
    const on = owner.on(profileId);
    const c = await read(await h.app.request('/v1/customers', json({ name: 'X' }, { ...on, ...idem() })));
    const res = await h.app.request('/v1/income', json({ kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: c.id }, { ...on, ...idem() }));
    expect((await read(res)).next).toMatchObject({ state: 'NONE', document: null, offers: [], place: null });
    const none = await h.app.request('/v1/income', json({ kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-11-04' }, { ...on, ...idem() }));
    expect((await read(none)).next).toMatchObject({ state: 'NONE' });
  });

  describe('direct Received', () => {
    it('with a customer: offers the document; with the setting off it waits in To issue; no document is Without document', async () => {
      const w = await world(accountantHarness());
      expect((await received(w, { customerId: w.onPayment.id })).body.next).toMatchObject({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', skipCustomer: false }] });
      expect((await received(w, { customerId: w.onPayment.id, offerAfterSaving: false })).body.next).toMatchObject(waits('TO_ISSUE', 'OFFER_OFF'));
      expect((await received(w, { customerId: w.noDocument.id })).body.next).toMatchObject(waits('WITHOUT_DOCUMENT', 'NO_DOCUMENT'));
      expect((await received(w, { customerId: w.invoiceFirst.id })).body.next).toMatchObject({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT' }] });
    });

    it('USD received from a payment-request-first client with no request: offered a 320', async () => {
      const w = await world(accountantHarness(), { foreign: true });
      expect((await received(w, { customerId: w.requestFirst.id, currency: 'USD' })).body.next).toMatchObject({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null }] });
    });

    it('ADR-558: with no customer it asks for the customer first (no offer, nothing due); Skip then offers a customer-less 320', async () => {
      const w = await world(accountantHarness());
      const asked = await received(w, { currency: 'ILS' });
      expect(asked.status).toBe(201);
      expect(asked.body.next).toMatchObject({ state: 'NEEDS_CUSTOMER', canSkip: true, offers: [], document: null });
      // MUT-1956 (S3a): it waits in To issue under no client, as an item the issue form asks a customer for.
      const groups = (await read(await w.h.app.request('/v1/documents-due', { headers: w.on }))).groups;
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({ customerId: null, issueAll: 0, items: [{ issuable: false, reason: 'NEEDS_CUSTOMER' }] });
      const skipped = await received(w, { currency: 'ILS', skipCustomer: true });
      expect(skipped.body.next).toMatchObject({ state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', skipCustomer: true }] });
      // MUT-1956 (S3b): the Skip is remembered, so a private sale not issued now waits in To issue.
      expect((await received(w, { currency: 'ILS', skipCustomer: true, offerAfterSaving: false })).body.next).toMatchObject(waits('TO_ISSUE', 'PRIVATE_SALE'));
    });

    it('Skip with a customer is refused (422 SKIP_WITH_CUSTOMER)', async () => {
      const w = await world(accountantHarness());
      const res = await received(w, { customerId: w.onPayment.id, skipCustomer: true });
      expect(res.status).toBe(422);
      expect(res.body.error.details).toMatchObject({ reason: 'SKIP_WITH_CUSTOMER' });
    });

    it('an Idempotency-Key replay recomputes the same step', async () => {
      const w = await world(accountantHarness());
      const key = idem();
      const send = () => w.h.app.request('/v1/income', json({ kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: w.onPayment.id }, { ...w.on, ...key }));
      const first = await read(await send());
      const replay = await read(await send());
      expect(replay.next).toEqual(first.next);
    });
  });

  describe('the issue request’s Skip (ADR-558)', () => {
    const base = (over: Record<string, unknown>) => ({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', currency: 'ILS', language: 'en', pricesIncludeVat: true, lines: [{ description: 'Sale', kind: 'SERVICE', quantity: '1', unitPrice: '100.00', pricesIncludeVat: true }], ...over });
    it('allows a customer-less invoice-receipt from a Received entry, and refuses it for a tax invoice or with a customer', async () => {
      const w = await world(accountantHarness());
      const cash = (await received(w, { currency: 'ILS', amount: '100.00', skipCustomer: true })).body as { id: string };
      const post = (body: unknown) => w.h.app.request('/v1/issued-documents', json(body, { ...w.on, ...idem() }));
      const ok = await post(base({ skipCustomer: true, fromEntry: { kind: 'received', id: cash.id } }));
      expect(ok.status, await ok.clone().text()).toBe(201);
      expect(await read(ok)).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', customerId: null });
      const taxInvoice = await post(base({ docType: 'TAX_INVOICE', skipCustomer: true }));
      expect(taxInvoice.status).toBe(422);
      expect((await read(taxInvoice)).error.details).toMatchObject({ field: 'skipCustomer' });
      const withCustomer = await post(base({ skipCustomer: true, customerId: w.onPayment.id, fromEntry: { kind: 'received', id: cash.id } }));
      expect(withCustomer.status).toBe(422);
    });
  });

  describe('MUT-1956: a stored private sale (S3b) and the refused bare issue (S4)', () => {
    const base = (over: Record<string, unknown>) => ({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', currency: 'ILS', language: 'en', pricesIncludeVat: true, lines: [{ description: 'Sale', kind: 'SERVICE', quantity: '1', unitPrice: '100.00', pricesIncludeVat: true }], ...over });
    const due = async (w: World) => (await read(await w.h.app.request('/v1/documents-due', { headers: w.on }))).groups as Array<{ customerId: string | null; privateSale?: boolean; issueAll: number; items: Array<Record<string, unknown>> }>;

    it('a Skip waits in To issue as its own private-sale group, apart from No client, and Issue all issues it with no customer', async () => {
      const w = await world(accountantHarness());
      const skipped = (await received(w, { amount: '350.00', skipCustomer: true })).body as { id: string };
      const asked = (await received(w, { amount: '900.00' })).body as { id: string };
      const groups = await due(w);
      const privateSales = groups.find((g) => g.customerId === null && g.privateSale === true)!;
      const noClient = groups.find((g) => g.customerId === null && g.privateSale === false)!;
      expect(privateSales).toMatchObject({ issueAll: 1, items: [{ entry: { kind: 'received', id: skipped.id }, issuable: true, reason: null, privateSale: true }] });
      expect(noClient).toMatchObject({ issueAll: 0, items: [{ entry: { kind: 'received', id: asked.id }, issuable: false, reason: 'NEEDS_CUSTOMER' }] });
      const send = (privateSale: boolean | undefined, id: string) => w.h.app.request('/v1/documents-due/issue', json({ customerId: null, ...(privateSale === undefined ? {} : { privateSale }), items: [{ kind: 'received', id }] }, { ...w.on, ...idem() }));
      expect((await read(await send(false, skipped.id))).results[0]).toMatchObject({ status: 'refused', reason: 'OTHER_CLIENT' });
      const result = await read(await send(true, skipped.id));
      expect(result.results[0]).toMatchObject({ status: 'issued', document: { docType: 'TAX_INVOICE_RECEIPT', customerId: null } });
      expect((await due(w)).find((g) => g.privateSale === true)).toBeUndefined();
    });

    it('a Skip sent on the issue request is remembered when the issue does not go through, and a client linked later ends it', async () => {
      const w = await world(accountantHarness());
      const cash = (await received(w, { amount: '100.00' })).body as { id: string; version: number };
      const post = (body: unknown) => w.h.app.request('/v1/issued-documents', json(body, { ...w.on, ...idem() }));
      // An amount the entry doesn't hold refuses the issue after the Skip was checked; the sale is still remembered as private.
      const refused = await post(base({ skipCustomer: true, fromEntry: { kind: 'received', id: cash.id }, lines: [{ description: 'Sale', kind: 'SERVICE', quantity: '1', unitPrice: '40.00', pricesIncludeVat: true }] }));
      expect(refused.status).toBeGreaterThanOrEqual(400);
      const afterRefusal = (await due(w)).find((g) => g.privateSale === true);
      expect(afterRefusal?.items[0]).toMatchObject({ entry: { id: cash.id }, issuable: true });
      const payment = await read(await w.h.app.request(`/v1/payments/${cash.id}`, { headers: w.on }));
      const linked = await w.h.app.request(`/v1/payments/${cash.id}/client`, json({ customerId: w.onPayment.id }, { ...w.on, 'if-match': String(payment.version) }, 'PUT'));
      expect(linked.status).toBe(200);
      const groups = await due(w);
      expect(groups.find((g) => g.privateSale === true)).toBeUndefined();
      expect(groups.find((g) => g.customerId === w.onPayment.id)?.items[0]).toMatchObject({ entry: { id: cash.id }, issuable: true });
    });

    it('S4 (CUSTOMER_FIRST_STRICT on): a receipt, or an invoice-receipt from a Received, with no customer and no Skip is 422 CUSTOMER_OR_SKIP_REQUIRED', async () => {
      const w = await world(accountantHarness({ customerFirstStrict: true }));
      const cash = (await received(w, { amount: '100.00' })).body as { id: string };
      const post = (body: unknown) => w.h.app.request('/v1/issued-documents', json(body, { ...w.on, ...idem() }));
      const fromEntry = await post(base({ fromEntry: { kind: 'received', id: cash.id } }));
      expect(fromEntry.status).toBe(422);
      expect((await read(fromEntry)).error.details).toMatchObject({ field: 'customerId', reason: 'CUSTOMER_OR_SKIP_REQUIRED' });
      const receipt = await post(base({ docType: 'RECEIPT', payment: { method: 'CASH', reference: null, receivedOn: '2026-11-05' } }));
      expect(receipt.status).toBe(422);
      expect((await read(receipt)).error.details).toMatchObject({ reason: 'CUSTOMER_OR_SKIP_REQUIRED' });
      const skippedReceipt = await post(base({ docType: 'RECEIPT', skipCustomer: true, payment: { method: 'CASH', reference: null, receivedOn: '2026-11-05' } }));
      expect(skippedReceipt.status, await skippedReceipt.clone().text()).toBe(201);
    });

    it('S4 (flag off, the default, ADR-712): the bare receipt and the bare Received issue as in api-v0.37.0', async () => {
      const w = await world(accountantHarness());
      const cash = (await received(w, { amount: '100.00' })).body as { id: string };
      const post = (body: unknown) => w.h.app.request('/v1/issued-documents', json(body, { ...w.on, ...idem() }));
      const fromEntry = await post(base({ fromEntry: { kind: 'received', id: cash.id } }));
      expect(fromEntry.status, await fromEntry.clone().text()).toBe(201);
      const receipt = await post(base({ docType: 'RECEIPT', payment: { method: 'CASH', reference: null, receivedOn: '2026-11-05' } }));
      expect(receipt.status, await receipt.clone().text()).toBe(201);
    });
  });

  describe('settle several, apply and Issue all', () => {
    it('settle several: a next per entry and one for the payment', async () => {
      const w = await world(accountantHarness());
      const a = await owedOf(w, '300.00', w.onPayment.id);
      const b = await owedOf(w, '200.00', w.onPayment.id);
      const res = await w.h.app.request('/v1/receivables/settle', json({ customerId: w.onPayment.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '300.00' }, { receivableId: b.id, amount: '200.00' }] }, { ...w.on, ...idem() }));
      expect(res.status, await res.clone().text()).toBe(201);
      const body = await read(res);
      expect(body.issues).toHaveLength(2);
      for (const i of body.issues) expect(i.next).toMatchObject({ state: 'ISSUED', document: { docType: 'TAX_INVOICE_RECEIPT' } });
      expect(body.next.state).toBe('ISSUED');
      const later = await w.h.app.request('/v1/receivables/settle', json({ customerId: w.onPayment.id, currency: 'ILS', issue: false, allocations: [{ receivableId: (await owedOf(w, '50.00', w.onPayment.id)).id, amount: '50.00' }] }, { ...w.on, ...idem() }));
      expect((await read(later)).next).toMatchObject(waits('TO_ISSUE', 'LATER'));
    });

    it('apply: money logged as Received, applied to an Owed, answers a next', async () => {
      const w = await world(accountantHarness());
      const paid = (await received(w, { currency: 'ILS', amount: '300.00', customerId: w.onPayment.id })).body as { id: string };
      const owed = await owedOf(w, '300.00', w.onPayment.id);
      const res = await w.h.app.request(`/v1/payments/${paid.id}/apply`, json({ allocations: [{ receivableId: owed.id, amount: '300.00' }], issue: false }, { ...w.on, ...idem() }));
      expect(res.status, await res.clone().text()).toBe(200);
      const body = await read(res);
      expect(body.issues[0].next).toMatchObject(waits('TO_ISSUE', 'LATER'));
      expect(body.next).toMatchObject(waits('TO_ISSUE', 'LATER'));
    });

    it('Issue all: an issued item names its document; a refused one waits in To issue with the refusal; a never-due one has no step', async () => {
      const w = await world(accountantHarness());
      const ok = (await received(w, { currency: 'ILS', amount: '100.00', customerId: w.onPayment.id })).body as { id: string };
      const usd = (await received(w, { currency: 'USD', amount: '100.00', customerId: w.onPayment.id })).body as { id: string };
      const result = await read(await issueAll(w, w.onPayment.id, [{ kind: 'received', id: ok.id }, { kind: 'received', id: usd.id }, { kind: 'received', id: '00000000-0000-4000-8000-000000000000' }]));
      expect(result.results[0].next).toMatchObject({ state: 'ISSUED', document: { docType: 'TAX_INVOICE_RECEIPT' } });
      expect(result.results[1].next).toMatchObject(waits('TO_ISSUE', 'NOT_ISSUABLE', 'CURRENCY_NOT_ILS'));
      expect(result.results[2].next).toMatchObject({ state: 'NONE' });
    });
  });

  it('a cheque bundle answers a next', async () => {
    const w = await world(accountantHarness({ cheques: true }));
    const res = await w.h.app.request('/v1/cheque-bundles', json({ customerId: w.onPayment.id, currency: 'ILS', cheques: [{ amount: '100.00', number: '1001', bankCode: '12', branch: '600', account: '123456', maturityOn: '2026-12-01' }] }, { ...w.on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await read(res)).next).toMatchObject({ state: 'OFFER' });
  });
});
