import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1975 (ADR-567): the quote (הצעת מחיר) over the routes, on the memory store. A quote has its own series (QT-0007),
 * a valid-until date (date + 30 by default), no allocation, no Owed and no Received, is never capped, is cancelled by a
 * record (CX series) and stays out of every statutory output. Dark behind QUOTES.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const LINES = [
  { description: 'Website', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00' },
  { description: 'Hosting', kind: 'SERVICE', quantity: '1', unitPrice: '6500.00' },
];

function harness(options: { quotes?: boolean; starter?: boolean } = {}) {
  return issuingHarness({ store: new MemoryLedgerStore(options.starter ? { starterPlan: true } : {}), quotes: options.quotes ?? true, ...(options.starter ? { invoicingForAll: true } : {}) });
}

async function world(h: AccountantHarness, issuer: Record<string, unknown> = ISSUER) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(issuer, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const post = (path: string, body: Record<string, unknown>, key = idem()) => h.app.request(path, json(body, { ...on, ...key }));
  const quoteBody = (over: Record<string, unknown> = {}) => ({ docType: 'QUOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'ar', customerId: customer.id, lines: LINES, ...over });
  const issueQuote = (over: Record<string, unknown> = {}) => post('/v1/issued-documents', quoteBody(over));
  return { owner, profileId, on, customerId: customer.id as string, post, quoteBody, issueQuote };
}

describe('issuing a quote (MUT-1975)', () => {
  it('takes QT-0001 in its own series, valid 30 days, with no allocation, no Owed and no state chip', async () => {
    const h = harness();
    const w = await world(h);
    const res = await w.issueQuote();
    expect(res.status).toBe(201);
    const quote = await read(res);
    expect(quote).toMatchObject({ docType: 'QUOTE', number: 1, displayNumber: 'QT-0001', validUntil: '2026-12-06', allocationNumber: null, receivableId: null, paymentId: null, settlement: null, outstanding: null, printedDueDate: null, gross: '12390.00' });
    expect(quote.quote).toMatchObject({ status: 'OPEN', expired: false, validUntil: '2026-12-06', quoted: '12390.00', converted: '0.00', remaining: '12390.00', conversions: [], cancellation: null });
    // Its own series: a tax invoice still starts at 1, the next quote is 2.
    const invoice = await read(await w.post('/v1/issued-documents', { ...w.quoteBody({ docType: 'TAX_INVOICE' }) }));
    expect(invoice.number).toBe(1);
    expect((await read(await w.issueQuote())).displayNumber).toBe('QT-0002');
    // No Owed was posted for either quote: the client owes only the invoice.
    const owed = await read(await h.app.request(`/v1/receivables?customerId=${w.customerId}`, { headers: w.on }));
    expect(owed.items).toHaveLength(1);
  });

  it('honours a valid-until date and refuses one before the date or a year past it', async () => {
    const h = harness();
    const w = await world(h);
    expect((await read(await w.issueQuote({ validUntil: '2026-11-20' }))).validUntil).toBe('2026-11-20');
    const before = await read(await w.issueQuote({ validUntil: '2026-11-05' }));
    expect(before.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'VALID_UNTIL_INVALID', field: 'validUntil' } });
    const far = await read(await w.issueQuote({ validUntil: '2027-11-07' }));
    expect(far.error.details.reason).toBe('VALID_UNTIL_INVALID');
  });

  it('refuses validUntil on any other type, and a quote from an entry', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await read(await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE', validUntil: '2026-12-01' })));
    expect(invoice.error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'validUntil' });
    const dueDate = await read(await w.issueQuote({ dueDate: '2026-12-01' }));
    expect(dueDate.error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'dueDate' });
  });

  it('the D6 date rule holds within the quote series only', async () => {
    const h = harness();
    const w = await world(h);
    expect((await w.issueQuote()).status).toBe(201);
    const earlier = await read(await w.issueQuote({ documentDate: '2026-11-01' }));
    expect(earlier.error.details.reason).toBe('DATE_BEFORE_LAST_DOCUMENT');
    expect((await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE', documentDate: '2026-11-01' }))).status).toBe(201);
  });

  it('the starting number of the quote series is its own', async () => {
    const h = harness();
    const w = await world(h);
    expect((await h.app.request('/v1/issuing/starting-numbers/QUOTE', json({ start: 7 }, w.on, 'PUT'))).status).toBe(200);
    expect((await read(await w.issueQuote())).displayNumber).toBe('QT-0007');
  });

  it('an exempt dealer issues quotes with no VAT', async () => {
    const h = harness();
    const w = await world(h, { ...ISSUER, dealerType: 'EXEMPT', vatId: '039337423' });
    const quote = await read(await w.issueQuote());
    expect(quote).toMatchObject({ vat: '0.00', gross: '10500.00' });
  });

  it('is refused with FEATURE_OFF while QUOTES is off, and hidden from the rules', async () => {
    const h = harness({ quotes: false });
    const w = await world(h);
    const off = await read(await w.issueQuote());
    expect(off.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'FEATURE_OFF', field: 'docType' } });
    const preview = await read(await h.app.request('/v1/issued-documents/preview', json(w.quoteBody(), w.on)));
    expect(preview.error.details.reason).toBe('FEATURE_OFF');
    const rules = await read(await h.app.request('/v1/issuing/rules', { headers: w.on }));
    expect(rules.rules.documentTypes.map((t: { type: string }) => t.type)).not.toContain('QUOTE');
    expect(rules.rules.dealerTypes[0].quoteTargets).toEqual([]);
    const me = await read(await h.app.request('/v1/me', { headers: w.owner.auth }));
    expect(me.user.features).not.toContain('quotes');
  });

  it('on, the rules carry the quote and its targets and /v1/me names `quotes`', async () => {
    const h = harness();
    const w = await world(h);
    const rules = await read(await h.app.request('/v1/issuing/rules', { headers: w.on }));
    expect(rules.rules.documentTypes.find((t: { type: string }) => t.type === 'QUOTE')).toMatchObject({ hasValidUntil: true, hasDueDate: false });
    expect(rules.rules.dealerTypes.find((d: { value: string }) => d.value === 'COMPANY').quoteTargets).toEqual(['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT']);
    const me = await read(await h.app.request('/v1/me', { headers: w.owner.auth }));
    expect(me.user.features).toContain('quotes');
  });

  it('the preview answers the valid-until date and writes nothing', async () => {
    const h = harness();
    const w = await world(h);
    const preview = await read(await h.app.request('/v1/issued-documents/preview', json(w.quoteBody(), w.on)));
    expect(preview).toMatchObject({ gross: '12390.00', validUntil: '2026-12-06', allocation: null });
    expect((await read(await w.issueQuote())).number).toBe(1);
  });
});

describe('a quote is never capped (D-B3)', () => {
  it('on Starter with 3 of 3 documents used, quotes still issue; the fourth invoice is still refused', async () => {
    const h = harness({ starter: true });
    const w = await world(h);
    for (let i = 0; i < 3; i += 1) expect((await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE' }))).status).toBe(201);
    expect((await w.issueQuote()).status).toBe(201);
    expect((await w.issueQuote()).status).toBe(201);
    const fourth = await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE' }));
    expect(fourth.status).toBe(409);
    expect((await read(fourth)).error.details.limit).toBe('documents');
    // Recorded with detail QUOTE, never on the documents meter.
    const events = [...((h.store as MemoryLedgerStore).usage as unknown as { events: Map<string, { kind: string; detail: string }> }).events.values()].filter((e) => e.kind === 'DOCUMENT_ISSUED');
    expect(events.map((e) => e.detail).sort()).toEqual(['QUOTE', 'QUOTE', 'TAX_INVOICE', 'TAX_INVOICE', 'TAX_INVOICE']);
  });
});

describe('cancelling a quote (CX series)', () => {
  it('records a cancellation with a CX number; a second cancel is ALREADY_CANCELLED; a replay answers the same', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    const key = idem();
    const res = await w.post(`/v1/issued-documents/${quote.id}/cancel`, { reason: 'Client went elsewhere' }, key);
    expect(res.status).toBe(200);
    const cancelled = await read(res);
    expect(cancelled.quote).toMatchObject({ status: 'CANCELLED', cancellation: { number: 1, displayNumber: 'CX-0001', reason: 'Client went elsewhere' } });
    expect(await read(await w.post(`/v1/issued-documents/${quote.id}/cancel`, { reason: 'Client went elsewhere' }, key))).toMatchObject({ quote: { status: 'CANCELLED' } });
    const again = await read(await w.post(`/v1/issued-documents/${quote.id}/cancel`, {}));
    expect(again.error.details.reason).toBe('ALREADY_CANCELLED');
  });

  it('a tax invoice is still refused (NOT_CANCELLABLE, and NOT_A_PAYMENT_REQUEST for old clients)', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await read(await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE' })));
    const refused = await read(await w.post(`/v1/issued-documents/${invoice.id}/cancel`, {}));
    expect(refused.error.details.reason).toBe('NOT_A_PAYMENT_REQUEST');
    expect(refused.error.details.reasons).toEqual(['NOT_CANCELLABLE', 'NOT_A_PAYMENT_REQUEST']);
  });
});

describe('quote states in the list', () => {
  it('open, expired (from the day after valid-until, in the profile’s day) and cancelled; never unpaid, paid or overdue', async () => {
    const h = harness();
    const w = await world(h);
    const open = await read(await w.issueQuote({ validUntil: '2026-12-31' }));
    const expiring = await read(await w.issueQuote({ validUntil: '2026-11-10' }));
    const gone = await read(await w.issueQuote());
    expect((await w.post(`/v1/issued-documents/${gone.id}/cancel`, {})).status).toBe(200);
    h.setNow(new Date('2026-11-10T21:30:00Z')); // 23:30 in Jerusalem on the 10th: still open.
    const ids = async (q: string) => ((await read(await h.app.request(`/v1/issued-documents?${q}`, { headers: w.on }))).items as Array<{ id: string }>).map((d) => d.id).sort();
    expect(await ids('docType=QUOTE&quoteState=open')).toEqual([open.id, expiring.id].sort());
    h.setNow(new Date('2026-11-10T22:30:00Z')); // 00:30 on the 11th in Jerusalem.
    expect(await ids('docType=QUOTE&quoteState=open')).toEqual([open.id]);
    expect(await ids('docType=QUOTE&quoteState=expired')).toEqual([expiring.id]);
    expect(await ids('docType=QUOTE&quoteState=cancelled')).toEqual([gone.id]);
    expect(await ids('state=unpaid')).toEqual([]);
    expect(await ids('state=paid')).toEqual([]);
    expect(await ids('state=cancelled')).toEqual([]);
    const read1 = await read(await h.app.request(`/v1/issued-documents/${expiring.id}`, { headers: w.on }));
    expect(read1.quote).toMatchObject({ status: 'EXPIRED', expired: true });
    const counts = await read(await h.app.request('/v1/issued-documents/counts', { headers: w.on }));
    expect(counts).toMatchObject({ all: 3, unpaid: 0, paid: 0, cancelled: 0, quotes: { open: 1, expired: 1, cancelled: 1 } });
  });

  it('quoteState needs no docType and only ever keeps quotes', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE' }));
    const items = (await read(await h.app.request('/v1/issued-documents?quoteState=open', { headers: w.on }))).items as Array<{ id: string }>;
    expect(items.map((d) => d.id)).toEqual([quote.id]);
  });
});

describe('quotes stay out of the statutory files', () => {
  it('the uniform file of a range with quotes is byte-identical to one without', async () => {
    const withQuotes = harness();
    const a = await world(withQuotes);
    const plain = harness();
    const b = await world(plain);
    for (const w of [a, b]) await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE' }));
    await a.issueQuote();
    await a.issueQuote();
    const file = async (h: AccountantHarness, on: Record<string, string>) => {
      const res = await h.app.request('/v1/issuing/uniform-file?from=2026-01-01&to=2026-11-06', { headers: on });
      expect(res.status).toBe(200);
      return res.headers.get('x-uniform-file-documents');
    };
    expect(await file(withQuotes, a.on)).toBe(await file(plain, b.on));
    expect(await file(withQuotes, a.on)).toBe('1');
  });
});
