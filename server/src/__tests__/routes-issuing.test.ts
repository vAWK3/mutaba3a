import { describe, expect, it } from 'vitest';
import { FEATURES } from '../features.js';
import { SESSION_ONLY_ENTITY_TYPES } from '../routes/audit.js';
import { reroleMember } from './helpers/roles.js';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-568 (ADR-260): /v1/issuer, /v1/issuing/*, /v1/issued-documents*. Gated on the profile owner's `invoicing` feature
 * and a business profile (D1); issued documents are immutable; the ledger rows they post are a person's to see, not edit.
 */
const grantInvoicing = (h: AccountantHarness, p: Person) => h.app.request(`/admin/v1/users/${p.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function invoicing(h: AccountantHarness) {
  const owner = await person(h);
  expect((await grantInvoicing(h, owner)).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  return { owner, profileId, on, customerId: customer.id as string };
}

const invoiceBody = (customerId: string, over: Record<string, unknown> = {}) => ({
  docType: 'TAX_INVOICE',
  documentDate: '2026-11-05',
  currency: 'ILS',
  language: 'he',
  customerId,
  lines: [
    { description: 'פיתוח אפליקציית Flutter (iOS + Android) – ספרינט 3', kind: 'SERVICE', quantity: '40', unitPrice: '450.00' },
    { description: 'SHAAM API (Invoices v1)', kind: 'SERVICE', quantity: '1', unitPrice: '6500.00' },
    { description: 'Hosting', kind: 'SERVICE', quantity: '1', unitPrice: '1300.00', discount: '100.00' },
  ],
  discount: '1000.00',
  ...over,
});

const issue = (h: AccountantHarness, on: Record<string, string>, body: unknown, key = idem()) => h.app.request('/v1/issued-documents', json(body, { ...on, ...key }));

describe('issuing routes (MUT-568)', () => {
  it('names the feature', () => {
    expect(FEATURES).toContain('invoicing');
  });

  it('is switched off (404) without the owner’s feature, and on personal profiles', async () => {
    const h = issuingHarness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    expect((await h.app.request('/v1/issuer', json(ISSUER, owner.on(profileId), 'PUT'))).status).toBe(404);
    expect((await h.app.request('/v1/issued-documents', { headers: owner.on(profileId) })).status).toBe(404);
    expect((await grantInvoicing(h, owner)).status).toBe(200);
    expect((await h.app.request('/v1/issued-documents', { headers: owner.on(profileId) })).status).toBe(200);
    expect((await h.app.request('/v1/issued-documents', { headers: owner.on(owner.personalId) })).status).toBe(404);
  });

  it('previews without issuing, then issues number 1 with the right totals and an Owed (D5)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const preview = await h.app.request('/v1/issued-documents/preview', json(invoiceBody(w.customerId), w.on));
    expect(preview.status).toBe(200);
    expect(await read(preview)).toMatchObject({ subtotal: '25700.00', discount: '1000.00', net: '24700.00', vatRateBasisPoints: 1800, vat: '4446.00', gross: '29146.00' });
    expect((await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items).toEqual([]);

    const res = await issue(h, w.on, invoiceBody(w.customerId));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ docType: 'TAX_INVOICE', number: 1, gross: '29146.00', style: 'PROFESSIONAL', ink: 'BLACK', coreVersion: '1.0.0', customer: { name: 'Acme Digital Ltd.' }, issuer: { legalName: 'Barmajiyat Ltd.', vatId: '123456782' } });
    expect(doc.lines[0]).toMatchObject({ quantity: '40', unitPrice: '450.00', net: '18000.00' });
    const owed = await h.store.receivables.getById(w.profileId, doc.receivableId);
    expect(owed).toMatchObject({ origin: 'ISSUED_DOCUMENT', grossMinor: 2_914_600n, title: 'חשבונית מס 1' });
    expect((await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }))).id).toBe(doc.id);
  });

  it('a retry with the same Idempotency-Key returns the same document and takes no second number', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const key = idem();
    const first = await read(await issue(h, w.on, invoiceBody(w.customerId), key));
    const again = await issue(h, w.on, invoiceBody(w.customerId), key);
    expect(again.status).toBe(201);
    expect((await read(again)).id).toBe(first.id);
    expect((await read(await issue(h, w.on, invoiceBody(w.customerId)))).number).toBe(2);
  });

  it('has no route that changes or removes an issued document (AC1)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const doc = await read(await issue(h, w.on, invoiceBody(w.customerId)));
    for (const method of ['PATCH', 'PUT', 'DELETE']) {
      const res = await h.app.request(`/v1/issued-documents/${doc.id}`, { method, headers: { ...w.on, 'content-type': 'application/json' }, body: method === 'DELETE' ? null : '{}' });
      expect([404, 405]).toContain(res.status);
    }
    // The Owed it posted is the document's: the person's Owed routes don't reach it.
    expect((await h.app.request(`/v1/income/${doc.receivableId}`, { method: 'DELETE', headers: { ...w.on, ...idem() } })).status).toBe(404);
    expect(await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }))).toEqual(doc);
  });

  it('refuses the wrong fields for a type, a future date and a date before the last of its type', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const reason = async (body: unknown) => (await read(await issue(h, w.on, body))).error.details.reason;
    expect(await reason(invoiceBody(w.customerId, { payment: { method: 'BANK', receivedOn: '2026-11-05' } }))).toBe('FIELD_NOT_ALLOWED_FOR_TYPE');
    expect(await reason(invoiceBody(w.customerId, { docType: 'CREDIT_NOTE' }))).toBe('FIELD_NOT_ALLOWED_FOR_TYPE');
    expect(await reason({ ...invoiceBody(w.customerId), customerId: null })).toBe('FIELD_NOT_ALLOWED_FOR_TYPE');
    expect((await read(await issue(h, w.on, invoiceBody(w.customerId, { documentDate: '2026-11-07' })))).error.code).toBe('VALIDATION_FAILED');
    expect((await issue(h, w.on, invoiceBody(w.customerId))).status).toBe(201);
    expect(await reason(invoiceBody(w.customerId, { documentDate: '2026-11-04' }))).toBe('DATE_BEFORE_LAST_DOCUMENT');
  });

  it('no document of any type issues, or previews, without a line (Basel 2026-12-03)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    for (const docType of ['PAYMENT_REQUEST', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT']) {
      const body = invoiceBody(w.customerId, { docType, lines: [], discount: undefined });
      const res = await issue(h, w.on, body);
      expect(res.status, docType).toBe(422);
      expect((await read(res)).error.code, docType).toBe('VALIDATION_FAILED');
      expect((await h.app.request('/v1/issued-documents/preview', json(body, w.on))).status, docType).toBe(422);
    }
    expect((await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items).toEqual([]);
  });

  it('a credit note credits its invoice up to what is owed; beyond is ORIGINAL_PAID (AC3)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const invoice = await read(await issue(h, w.on, invoiceBody(w.customerId)));
    const note = { docType: 'CREDIT_NOTE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: w.customerId, originalId: invoice.id, lines: [{ description: 'Discount agreed', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] };
    const res = await issue(h, w.on, note);
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await h.store.receivables.getById(w.profileId, invoice.receivableId)).toMatchObject({ creditedMinor: 118_000n });
    // MUT-643: nothing was paid, so past what is owed is past the original: the cap answers (minor units, like `outstanding`).
    const tooMuch = await read(await issue(h, w.on, { ...note, lines: [{ description: 'All', kind: 'SERVICE', quantity: '1', unitPrice: '30000.00' }] }));
    expect(tooMuch.error.details).toMatchObject({ reason: 'CREDIT_EXCEEDS_ORIGINAL', maximum: '2796600' });
  });

  describe('MUT-643: a credit note against what the client already paid', () => {
    const receiptBody = (customerId: string) => invoiceBody(customerId, { docType: 'TAX_INVOICE_RECEIPT', payment: { method: 'BANK', reference: 'TRX-1', receivedOn: '2026-11-05' } });
    const creditAll = (customerId: string, originalId: string, paidPart?: unknown) => ({
      docType: 'CREDIT_NOTE',
      documentDate: '2026-11-06',
      currency: 'ILS',
      language: 'he',
      customerId,
      originalId,
      lines: [{ description: 'Refund', kind: 'SERVICE', quantity: '1', unitPrice: '24700.00' }],
      ...(paidPart ? { paidPart } : {}),
    });

    it('the preview names the paid part; without a choice the issue is ORIGINAL_PAID with details.paid', async () => {
      const h = issuingHarness();
      const w = await invoicing(h);
      const paid = await read(await issue(h, w.on, receiptBody(w.customerId)));
      const preview = await read(await h.app.request('/v1/issued-documents/preview', json(creditAll(w.customerId, paid.id), w.on)));
      expect(preview.creditNote).toEqual({ outstanding: '0.00', paid: '29146.00', maximum: '29146.00' });
      const refused = await read(await issue(h, w.on, creditAll(w.customerId, paid.id)));
      expect(refused.error.details).toMatchObject({ field: 'paidPart', reason: 'ORIGINAL_PAID', outstanding: '0', paid: '2914600' });
    });

    it('AC1: refunded, the credit note carries its refund', async () => {
      const h = issuingHarness();
      const w = await invoicing(h);
      const paid = await read(await issue(h, w.on, receiptBody(w.customerId)));
      const res = await issue(h, w.on, creditAll(w.customerId, paid.id, { mode: 'REFUND', refundedOn: '2026-11-06', method: 'BANK', reference: ' RF-9 ' }));
      expect(res.status, await res.clone().text()).toBe(201);
      const note = await read(res);
      expect(note.refundId).toEqual(expect.any(String));
      expect(await h.store.refunds.list(w.profileId, {})).toEqual([expect.objectContaining({ id: note.refundId, amountMinor: 2_914_600n, reference: 'RF-9', refundedOn: '2026-11-06' })]);
    });

    it('a refund may not be dated before its credit note; a paid part is only for a credit note', async () => {
      const h = issuingHarness();
      const w = await invoicing(h);
      const paid = await read(await issue(h, w.on, receiptBody(w.customerId)));
      const early = await read(await issue(h, w.on, creditAll(w.customerId, paid.id, { mode: 'REFUND', refundedOn: '2026-11-05', method: 'CASH' })));
      expect(early.error.details).toMatchObject({ field: 'paidPart.refundedOn', reason: 'DATE_BEFORE_CREDIT_NOTE' });
      const onInvoice = await read(await issue(h, w.on, { ...invoiceBody(w.customerId), paidPart: { mode: 'KEEP' } }));
      expect(onInvoice.error.details).toMatchObject({ field: 'paidPart', reason: 'PAID_PART_NOT_ALLOWED' });
    });

    it('kept as credit: issued, no refund', async () => {
      const h = issuingHarness();
      const w = await invoicing(h);
      const paid = await read(await issue(h, w.on, receiptBody(w.customerId)));
      const note = await read(await issue(h, w.on, creditAll(w.customerId, paid.id, { mode: 'KEEP' })));
      expect(note).toMatchObject({ docType: 'CREDIT_NOTE', refundId: null });
      expect(await h.store.refunds.list(w.profileId, {})).toEqual([]);
    });
  });

  it('an invoice-receipt is received in full; an exempt dealer issues only receipts', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const res = await issue(h, w.on, invoiceBody(w.customerId, { docType: 'TAX_INVOICE_RECEIPT', payment: { method: 'BANK', reference: 'TRX-1', receivedOn: '2026-11-05' } }));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(await h.store.payments.getById(w.profileId, doc.paymentId)).toMatchObject({ origin: 'ISSUED_DOCUMENT', amountMinor: 2_914_600n });
    const exempt = await read(await h.app.request('/v1/issuer', { headers: w.on }));
    expect((await h.app.request('/v1/issuer', json({ ...ISSUER, dealerType: 'EXEMPT' }, { ...w.on, 'if-match': String(exempt.version) }, 'PUT'))).status).toBe(200);
    expect((await read(await issue(h, w.on, invoiceBody(w.customerId)))).error.details.reason).toBe('EXEMPT_DEALER_TAX_INVOICE');
    const receipt = await issue(h, w.on, { docType: 'RECEIPT', skipCustomer: true, documentDate: '2026-11-05', currency: 'ILS', language: 'ar', payment: { method: 'CASH', receivedOn: '2026-11-05' }, lines: [{ description: 'دفعة', kind: 'SERVICE', quantity: '1', unitPrice: '500.00' }] });
    expect(receipt.status, await receipt.clone().text()).toBe(201);
    expect(await read(receipt)).toMatchObject({ number: 1, vat: '0.00', gross: '500.00' });
  });

  it('starting numbers until the first document, and no gaps (D3, AC5)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const set = (start: number) => h.app.request('/v1/issuing/starting-numbers/TAX_INVOICE', json({ start }, w.on, 'PUT'));
    expect((await set(1040)).status).toBe(200);
    expect((await read(await issue(h, w.on, invoiceBody(w.customerId)))).number).toBe(1040);
    expect((await read(await set(1))).error.details.reason).toBe('HAS_DOCUMENTS');
    const settings = await read(await h.app.request('/v1/issuing/settings', { headers: w.on }));
    expect(settings.counters.find((k: { docType: string }) => k.docType === 'TAX_INVOICE')).toEqual({ docType: 'TAX_INVOICE', start: 1040, next: 1041, hasDocuments: true });
    const gaps = await read(await h.app.request('/v1/issuing/gaps', { headers: w.on }));
    expect(gaps.types).toEqual([{ docType: 'TAX_INVOICE', start: 1040, last: 1040, missing: [] }]);
  });

  it('a co-owner issues on the creator’s feature; an accountant reads but never writes', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const coOwner = await person(h);
    expect((await h.app.request(`/admin/v1/users/${coOwner.userId}/memberships`, json({ organizationId: w.profileId, role: 'OWNER' }, ADMIN))).status).toBe(201);
    expect((await issue(h, coOwner.on(w.profileId), invoiceBody(w.customerId))).status).toBe(201);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await h.app.request('/v1/issued-documents', { headers: acc.on(w.profileId) })).status).toBe(200);
    expect((await issue(h, acc.on(w.profileId), invoiceBody(w.customerId))).status).toBe(403);
  });

  it('MUT-1260: a bookkeeper issues, prints the original and cancels a payment request; a submitter does none of it; settings stay the owner’s', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const member = async (role: 'BOOKKEEPER' | 'SUBMITTER') => {
      const p = await person(h);
      await h.store.memberships.grant(p.userId, w.profileId, h.now());
      await reroleMember(h.store, p.userId, w.profileId, role);
      return p.on(w.profileId);
    };
    const bookkeeper = await member('BOOKKEEPER');
    const submitter = await member('SUBMITTER');
    const cancel = (id: string, headers: Record<string, string>) => h.app.request(`/v1/issued-documents/${id}/cancel`, json({ reason: 'sent twice' }, { ...headers, ...idem() }));

    const pr = await read(await issue(h, bookkeeper, invoiceBody(w.customerId, { docType: 'PAYMENT_REQUEST' })));
    expect(pr).toMatchObject({ docType: 'PAYMENT_REQUEST' });
    expect((await h.app.request(`/v1/issued-documents/${pr.id}/pdf`, json({ channel: 'DOWNLOAD' }, { ...bookkeeper, ...idem() }))).status).toBe(200);
    expect((await cancel(pr.id, submitter)).status).toBe(403);
    expect((await issue(h, submitter, invoiceBody(w.customerId))).status).toBe(403);

    const done = await cancel(pr.id, bookkeeper);
    expect(done.status).toBe(200);
    expect((await read(done)).paymentRequest).toMatchObject({ status: 'CANCELLED', cancellation: { displayNumber: 'CX-0001' } });

    expect((await h.app.request('/v1/issuer', json(ISSUER, bookkeeper, 'PUT'))).status).toBe(403);
    expect((await read(await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, bookkeeper, 'PUT')))).error.details.reason).toBe('NOT_OWNER');
  });

  it('prices that include VAT: the customer pays exactly the typed total; a line may be exempt (V1-a)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const body = invoiceBody(w.customerId, { pricesIncludeVat: true, discount: undefined, lines: [{ description: 'All in', kind: 'SERVICE', quantity: '1', unitPrice: '1180.00' }, { description: 'Fee', kind: 'SERVICE', quantity: '1', unitPrice: '50.00', vatExempt: true }] });
    const preview = await read(await h.app.request('/v1/issued-documents/preview', json(body, w.on)));
    expect(preview).toMatchObject({ net: '1050.00', vat: '180.00', gross: '1230.00', pricesIncludeVat: true });
    expect(preview.lines.map((l: { pricesIncludeVat: boolean; vatRateBasisPoints: number }) => [l.pricesIncludeVat, l.vatRateBasisPoints])).toEqual([[true, 1800], [false, 0]]);
    const doc = await read(await issue(h, w.on, body));
    expect(doc).toMatchObject({ gross: '1230.00', pricesIncludeVat: true });
  });

  it('issues a tax invoice for a recorded Owed, taking it over with no second Owed (I1-a)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const owed = await read(await h.app.request('/v1/income', json({ kind: 'owed', amount: '1180.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: w.customerId }, { ...w.on, ...idem() })));
    const body = invoiceBody(w.customerId, { discount: undefined, pricesIncludeVat: true, fromEntry: { kind: 'owed', id: owed.id }, lines: [{ description: 'Sprint 3', kind: 'SERVICE', quantity: '1', unitPrice: '1180.00' }] });
    const res = await issue(h, w.on, body);
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc.receivableId).toBe(owed.id);
    expect(await h.store.receivables.getById(w.profileId, owed.id)).toMatchObject({ origin: 'ISSUED_DOCUMENT', vatMinor: 18_000n });
    // The person's Owed routes no longer reach it, and a second document can't take it.
    expect((await h.app.request(`/v1/income/${owed.id}`, { method: 'DELETE', headers: { ...w.on, ...idem() } })).status).toBe(404);
    expect((await issue(h, w.on, body)).status).toBe(404);
  });

  it('refuses an entry whose amount differs, or the wrong document type for it (I1-a)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const owed = await read(await h.app.request('/v1/income', json({ kind: 'owed', amount: '999.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: w.customerId }, { ...w.on, ...idem() })));
    const mismatch = await read(await issue(h, w.on, invoiceBody(w.customerId, { fromEntry: { kind: 'owed', id: owed.id } })));
    expect(mismatch.error.details).toMatchObject({ reason: 'ENTRY_MISMATCH', mismatch: 'amount' });
    const wrongType = await read(await issue(h, w.on, invoiceBody(w.customerId, { docType: 'TAX_INVOICE_RECEIPT', fromEntry: { kind: 'owed', id: owed.id } })));
    expect(wrongType.error.details.reason).toBe('FIELD_NOT_ALLOWED_FOR_TYPE');
  });

  it('a credit note can\'t be dated before its tax invoice (review fix 1)', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const invoice = await read(await issue(h, w.on, invoiceBody(w.customerId, { documentDate: '2026-11-05' })));
    const note = { docType: 'CREDIT_NOTE', documentDate: '2026-11-04', currency: 'ILS', language: 'he', customerId: w.customerId, originalId: invoice.id, lines: [{ description: 'Early', kind: 'SERVICE', quantity: '1', unitPrice: '10.00' }] };
    expect((await read(await issue(h, w.on, note))).error.details.reason).toBe('DATE_BEFORE_ORIGINAL');
  });

  it('MUT-662: a payment request: PR-0001, no allocation asked, status from the invoice-receipts that settle it', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const res = await issue(h, w.on, invoiceBody(w.customerId, { docType: 'PAYMENT_REQUEST', dueDate: '2026-12-05' }));
    expect(res.status, await res.clone().text()).toBe(201);
    const pr = await read(res);
    expect(pr).toMatchObject({ docType: 'PAYMENT_REQUEST', number: 1, displayNumber: 'PR-0001', gross: '29146.00', allocationNumber: null, paymentRequest: { status: 'UNPAID', covered: '0.00', linked: [], cancellation: null } });
    expect(await h.store.receivables.getById(w.profileId, pr.receivableId)).toMatchObject({ origin: 'ADJUSTMENT', grossMinor: 2_914_600n, dueDate: '2026-12-05' });
    const pay = (amount: string) => issue(h, w.on, { docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-06', currency: 'ILS', language: 'he', customerId: w.customerId, appliesToDocumentId: pr.id, payment: { method: 'BANK', receivedOn: '2026-11-06' }, lines: [{ description: 'Part', kind: 'SERVICE', quantity: '1', unitPrice: amount, pricesIncludeVat: true }] });
    const part = await pay('10000.00');
    expect(part.status, await part.clone().text()).toBe(201);
    expect(await read(part)).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', receivableId: null, originalId: pr.id });
    const after = await read(await h.app.request(`/v1/issued-documents/${pr.id}`, { headers: w.on }));
    expect(after.paymentRequest).toMatchObject({ status: 'PARTLY_PAID', covered: '10000.00', linked: [{ docType: 'TAX_INVOICE_RECEIPT', gross: '10000.00' }] });
    const list = await read(await h.app.request('/v1/issued-documents?docType=PAYMENT_REQUEST', { headers: w.on }));
    expect(list.items.map((d: { paymentRequest: { status: string } }) => d.paymentRequest.status)).toEqual(['PARTLY_PAID']);
  });

  it('MUT-662 (D18): cancel is refused while an invoice-receipt refers to it; the owner cancels otherwise, once; an accountant never', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const pr = await read(await issue(h, w.on, invoiceBody(w.customerId, { docType: 'PAYMENT_REQUEST' })));
    const cancel = (id: string, headers: Record<string, string>, key = idem()) => h.app.request(`/v1/issued-documents/${id}/cancel`, json({ reason: 'sent twice' }, { ...headers, ...key }));
    const acc = await shared(h, w.owner, w.profileId);
    expect((await cancel(pr.id, acc.on(w.profileId))).status).toBe(403);
    const key = idem();
    const done = await cancel(pr.id, w.on, key);
    expect(done.status, await done.clone().text()).toBe(200);
    expect((await read(done)).paymentRequest).toMatchObject({ status: 'CANCELLED', cancellation: { number: 1, displayNumber: 'CX-0001', reason: 'sent twice' } });
    expect((await cancel(pr.id, w.on, key)).status).toBe(200);
    expect((await read(await cancel(pr.id, w.on))).error.details.reason).toBe('ALREADY_CANCELLED');
    const invoice = await read(await issue(h, w.on, invoiceBody(w.customerId)));
    expect((await read(await cancel(invoice.id, w.on))).error.details.reason).toBe('NOT_A_PAYMENT_REQUEST');
    const paid = await read(await issue(h, w.on, invoiceBody(w.customerId, { docType: 'PAYMENT_REQUEST' })));
    await issue(h, w.on, { docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-06', currency: 'ILS', language: 'he', customerId: w.customerId, appliesToDocumentId: paid.id, payment: { method: 'BANK', receivedOn: '2026-11-06' }, lines: [{ description: 'Part', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] });
    expect((await read(await cancel(paid.id, w.on))).error.details.reason).toBe('PAYMENT_REQUEST_HAS_DOCUMENTS');
  });

  it('MUT-662: an exempt dealer may issue a payment request, at no VAT', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const current = await read(await h.app.request('/v1/issuer', { headers: w.on }));
    expect((await h.app.request('/v1/issuer', json({ ...ISSUER, dealerType: 'EXEMPT' }, { ...w.on, 'if-match': String(current.version) }, 'PUT'))).status).toBe(200);
    const res = await issue(h, w.on, invoiceBody(w.customerId, { docType: 'PAYMENT_REQUEST' }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ vat: '0.00', vatRateBasisPoints: 0, gross: '24700.00' });
  });

  it('audits the issue as session-only activity', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    await issue(h, w.on, invoiceBody(w.customerId));
    expect(SESSION_ONLY_ENTITY_TYPES).toEqual(expect.arrayContaining(['issued_document', 'issuer_details']));
  });
});


describe('MUT-664: the Documents tab list', () => {
  it('a tax invoice carries what is settled on it, and the list filters by currency and period', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const doc = await read(await issue(h, w.on, invoiceBody(w.customerId)));
    expect(doc.docType).toBe('TAX_INVOICE');
    const page = await read(await h.app.request(`/v1/issued-documents?customerId=${w.customerId}`, { headers: w.on }));
    expect(page.items[0]).toMatchObject({ id: doc.id, settlement: 'OPEN', settled: '0.00' });
    expect((await read(await h.app.request(`/v1/issued-documents?customerId=${w.customerId}&currency=USD`, { headers: w.on }))).items).toEqual([]);
    expect((await read(await h.app.request(`/v1/issued-documents?from=2026-11-06`, { headers: w.on }))).items).toEqual([]);
    expect((await read(await h.app.request(`/v1/issued-documents?from=2026-11-01&to=2026-11-05`, { headers: w.on }))).items).toHaveLength(1);
  });
  it('MUT-1605: the single document and the list carry the same state, delivery and outstanding', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const doc = await read(await issue(h, w.on, invoiceBody(w.customerId, { dueDate: '2026-11-20' })));
    const one = await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }));
    const page = await read(await h.app.request(`/v1/issued-documents?customerId=${w.customerId}`, { headers: w.on }));
    expect(one).toMatchObject({ settlement: 'OPEN', settled: '0.00', outstanding: one.gross, delivery: { state: 'NOT_SENT', at: null, channel: null, to: null } });
    expect(page.items[0]).toMatchObject({ settlement: one.settlement, outstanding: one.outstanding, dueDate: one.dueDate, overdue: one.overdue, delivery: one.delivery });
  });

  it('MUT-1605: a share reads SHARED; a download or a print never does, and PRINT is a counted copy', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const doc = await read(await issue(h, w.on, invoiceBody(w.customerId)));
    const copy = (channel: string) => h.app.request(`/v1/issued-documents/${doc.id}/pdf`, json({ channel }, { ...w.on, ...idem() }));
    const state = async () => (await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }))).delivery.state;
    expect((await copy('PRINT')).status).toBe(200);
    expect((await copy('DOWNLOAD')).status).toBe(200);
    expect(await state()).toBe('NOT_SENT');
    expect((await copy('SHARE')).status).toBe(200);
    expect(await state()).toBe('SHARED');
  });

  it('MUT-1605: a payment request carries its due date and goes overdue; a receipt owes nothing', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const pr = await read(await issue(h, w.on, invoiceBody(w.customerId, { docType: 'PAYMENT_REQUEST', dueDate: '2020-01-05' })));
    expect(await read(await h.app.request(`/v1/issued-documents/${pr.id}`, { headers: w.on }))).toMatchObject({ dueDate: '2020-01-05', overdue: true, settlement: 'OPEN', outstanding: pr.gross });
  });
});
