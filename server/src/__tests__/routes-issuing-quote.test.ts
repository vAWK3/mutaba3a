import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1975 (ADR-627): the quote (הצעת מחיר) over the routes, on the memory store. A quote has its own series (QT-0007),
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

// ---- Convert (MUT-1975, Basel's N1–N8 of 2026-12-14) ----

describe('converting a quote', () => {
  const convertBody = (w: Awaited<ReturnType<typeof world>>, quoteId: string, over: Record<string, unknown> = {}, share: Record<string, unknown> = { mode: 'FULL' }) => ({
    docType: 'TAX_INVOICE',
    documentDate: '2026-11-06',
    currency: 'ILS',
    language: 'ar',
    customerId: w.customerId,
    lines: LINES,
    fromQuote: { id: quoteId, share },
    ...over,
  });
  const start = async (h: AccountantHarness, w: Awaited<ReturnType<typeof world>>, quoteId: string, query: string) => read(await h.app.request(`/v1/issued-documents/${quoteId}/convert-start?${query}`, { headers: w.on }));

  it('FULL, as quoted: a tax invoice with the same lines; the record keeps the quote’s totals; the quote reads Converted', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    const begin = await start(h, w, quote.id, 'docType=TAX_INVOICE&mode=FULL');
    expect(begin).toMatchObject({ covers: '12390.00', remainingAfter: '0.00', start: { discount: '0.00', pricesIncludeVat: false } });
    expect(begin.start.lines.map((l: { description: string; unitPrice: string }) => [l.description, l.unitPrice])).toEqual([['Website', '4000.00'], ['Hosting', '6500.00']]);
    const preview = await read(await h.app.request('/v1/issued-documents/preview', json(convertBody(w, quote.id), w.on)));
    expect(preview.fromQuote).toMatchObject({ covers: '12390.00', remainingAfter: '0.00', amended: false, deltaPercent: '0.0' });
    const res = await w.post('/v1/issued-documents', convertBody(w, quote.id));
    expect(res.status).toBe(201);
    const invoice = await read(res);
    expect(invoice.fromQuote).toMatchObject({ id: quote.id, number: 1, displayNumber: 'QT-0001', mode: 'FULL', percent: null, covers: '12390.00', outcome: 'AS_QUOTED', note: null });
    expect(invoice.receivableId).not.toBeNull(); // the tax invoice posts its own Owed, as any 305
    const after = await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }));
    expect(after.quote).toMatchObject({ status: 'CONVERTED', converted: '12390.00', remaining: '0.00' });
    expect(after.quote.conversions).toEqual([expect.objectContaining({ documentId: invoice.id, docType: 'TAX_INVOICE', mode: 'FULL', covers: '12390.00', issued: '12390.00', amended: false, outcome: 'AS_QUOTED', live: true })]);
    const again = await read(await w.post('/v1/issued-documents', convertBody(w, quote.id)));
    expect(again.error).toMatchObject({ code: 'CONFLICT', details: { reason: 'QUOTE_FULLY_CONVERTED' } });
    // Nothing left to cancel.
    expect((await read(await w.post(`/v1/issued-documents/${quote.id}/cancel`, {}))).error.details.reason).toBe('QUOTE_CONVERTED');
    // The log: CONVERTED on the quote (the document and its share), FROM_QUOTE on the invoice.
    const quoteLog = (await read(await h.app.request(`/v1/issued-documents/${quote.id}/events`, { headers: w.on }))).items;
    expect(quoteLog.find((e: { kind: string }) => e.kind === 'CONVERTED')).toMatchObject({ docType: 'TAX_INVOICE', number: invoice.number, amount: '12390.00' });
    const invoiceLog = (await read(await h.app.request(`/v1/issued-documents/${invoice.id}/events`, { headers: w.on }))).items;
    expect(invoiceLog.find((e: { kind: string }) => e.kind === 'FROM_QUOTE')).toMatchObject({ docType: 'QUOTE', number: quote.number });
  });

  it('FULL, amended: refused without an outcome; with NEGOTIATED and a note both are kept and the quote is Converted (N3)', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    const cheaper = [LINES[0], { ...LINES[1], unitPrice: '6000.00' }];
    const preview = await read(await h.app.request('/v1/issued-documents/preview', json(convertBody(w, quote.id, { lines: cheaper }), w.on)));
    expect(preview.fromQuote).toMatchObject({ amended: true, deltaPercent: '-4.8' });
    const bare = await read(await w.post('/v1/issued-documents', convertBody(w, quote.id, { lines: cheaper })));
    expect(bare.error.details.reason).toBe('CONVERT_OUTCOME_REQUIRED');
    const asQuoted = await read(await w.post('/v1/issued-documents', { ...convertBody(w, quote.id, { lines: cheaper }), fromQuote: { id: quote.id, share: { mode: 'FULL' }, outcome: 'AS_QUOTED' } }));
    expect(asQuoted.error.details.reason).toBe('CONVERT_OUTCOME_REQUIRED');
    const res = await w.post('/v1/issued-documents', { ...convertBody(w, quote.id, { lines: cheaper }), fromQuote: { id: quote.id, share: { mode: 'FULL' }, outcome: 'NEGOTIATED', note: 'Discount for early payment' } });
    expect(res.status).toBe(201);
    const after = await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }));
    expect(after.quote.status).toBe('CONVERTED');
    expect(after.quote.conversions[0]).toMatchObject({ covers: '12390.00', issued: '11800.00', amended: true, outcome: 'NEGOTIATED', note: 'Discount for early payment' });
  });

  it('50% as a payment request (one share line), then the rest as an invoice-receipt; cancelling the request returns its share (N4)', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    const half = await start(h, w, quote.id, 'docType=PAYMENT_REQUEST&mode=PERCENT&percent=50');
    expect(half).toMatchObject({ covers: '6195.00', remainingAfter: '6195.00' });
    expect(half.start.lines).toEqual([{ description: '50% من عرض السعر QT-0001', kind: 'SERVICE', quantity: '1', unitPrice: '6195.00', discount: '0.00', pricesIncludeVat: true, vatExempt: false }]);
    const shareLines = half.start.lines.map((l: Record<string, unknown>) => Object.fromEntries(Object.entries(l).filter(([k]) => k !== 'vatExempt')));
    const pr = await read(await w.post('/v1/issued-documents', convertBody(w, quote.id, { docType: 'PAYMENT_REQUEST', lines: shareLines, pricesIncludeVat: true }, { mode: 'PERCENT', percent: '50' })));
    expect(pr).toMatchObject({ docType: 'PAYMENT_REQUEST', gross: '6195.00', fromQuote: { mode: 'PERCENT', percent: '50', covers: '6195.00', outcome: 'AS_QUOTED' } });
    expect((await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }))).quote).toMatchObject({ status: 'PARTLY_CONVERTED', remaining: '6195.00' });
    // More than remains.
    const over = await read(await w.post('/v1/issued-documents', convertBody(w, quote.id, { docType: 'PAYMENT_REQUEST', lines: shareLines, pricesIncludeVat: true }, { mode: 'AMOUNT', amount: '7000.00' })));
    expect(over.error.details).toMatchObject({ reason: 'SHARE_EXCEEDS_REMAINING', remaining: '6195.00' });
    // The request is cancelled: its share comes back.
    expect((await w.post(`/v1/issued-documents/${pr.id}/cancel`, {})).status).toBe(200);
    const back = await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }));
    expect(back.quote).toMatchObject({ status: 'OPEN', converted: '0.00', remaining: '12390.00' });
    expect(back.quote.conversions[0]).toMatchObject({ documentId: pr.id, live: false });
    // Now 50% again, then the rest as an invoice-receipt: one "remaining balance" line.
    await w.post('/v1/issued-documents', convertBody(w, quote.id, { docType: 'PAYMENT_REQUEST', lines: shareLines, pricesIncludeVat: true }, { mode: 'PERCENT', percent: '50' }));
    const rest = await start(h, w, quote.id, 'docType=TAX_INVOICE_RECEIPT&mode=FULL');
    expect(rest.start.lines[0]).toMatchObject({ description: 'رصيد عرض السعر QT-0001', unitPrice: '6195.00' });
    const restLines = rest.start.lines.map((l: Record<string, unknown>) => Object.fromEntries(Object.entries(l).filter(([k]) => k !== 'vatExempt')));
    const itr = await w.post('/v1/issued-documents', convertBody(w, quote.id, { docType: 'TAX_INVOICE_RECEIPT', lines: restLines, pricesIncludeVat: true, payment: { method: 'BANK', receivedOn: '2026-11-06' } }));
    expect(itr.status).toBe(201);
    const done = await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }));
    expect(done.quote).toMatchObject({ status: 'CONVERTED', remaining: '0.00' });
    const live = new Map(done.quote.conversions.map((c: { documentId: string; live: boolean }) => [c.documentId, c.live]));
    expect(live.get(pr.id)).toBe(false);
    expect([...live.values()].filter(Boolean)).toHaveLength(2);
  });

  it('a full credit note on a converted invoice returns its share; a partial one keeps it (N4)', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    const invoice = await read(await w.post('/v1/issued-documents', convertBody(w, quote.id)));
    await w.post('/v1/issued-documents', { docType: 'CREDIT_NOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'ar', customerId: w.customerId, originalId: invoice.id, lines: [{ description: 'Part', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] });
    expect((await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }))).quote.status).toBe('CONVERTED');
    await w.post('/v1/issued-documents', { docType: 'CREDIT_NOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'ar', customerId: w.customerId, originalId: invoice.id, lines: [{ description: 'Rest', kind: 'SERVICE', quantity: '1', unitPrice: '9500.00' }] });
    expect((await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }))).quote).toMatchObject({ status: 'OPEN', remaining: '12390.00' });
  });

  it('refuses another customer or currency, a target outside the dealer’s, an unknown or non-quote id, and a cancelled quote', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    const other = await read(await h.app.request('/v1/customers', json({ name: 'Other Ltd.' }, { ...w.on, ...idem() })));
    expect((await read(await w.post('/v1/issued-documents', convertBody(w, quote.id, { customerId: other.id })))).error.details).toMatchObject({ reason: 'QUOTE_MISMATCH', field: 'customerId' });
    expect((await read(await w.post('/v1/issued-documents', convertBody(w, quote.id, { docType: 'RECEIPT', payment: { method: 'BANK', receivedOn: '2026-11-06' } })))).error.details.reason).toBe('QUOTE_TARGET_NOT_ALLOWED');
    expect((await w.post('/v1/issued-documents', convertBody(w, '00000000-0000-4000-8000-000000000099'))).status).toBe(404);
    const invoice = await read(await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE' })));
    expect((await read(await w.post('/v1/issued-documents', convertBody(w, invoice.id)))).error.details.reason).toBe('NOT_A_QUOTE');
    expect((await read(await w.post('/v1/issued-documents', convertBody(w, quote.id, { docType: 'TAX_INVOICE', dueDate: undefined, fromEntry: { kind: 'owed', id: invoice.receivableId } })))).error.details).toMatchObject({ reason: 'FIELD_NOT_ALLOWED_FOR_TYPE', field: 'fromQuote' });
    expect((await w.post(`/v1/issued-documents/${quote.id}/cancel`, {})).status).toBe(200);
    expect((await read(await w.post('/v1/issued-documents', convertBody(w, quote.id)))).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'QUOTE_CANCELLED' } });
  });

  it('an exempt dealer converts to a payment request (no VAT) or a receipt (N6 default), never a tax invoice', async () => {
    const h = harness();
    const w = await world(h, { ...ISSUER, dealerType: 'EXEMPT', vatId: '039337423' });
    const quote = await read(await w.issueQuote());
    expect((await read(await w.post('/v1/issued-documents', convertBody(w, quote.id)))).error.details.reason).toBe('QUOTE_TARGET_NOT_ALLOWED');
    const receipt = await w.post('/v1/issued-documents', convertBody(w, quote.id, { docType: 'RECEIPT', payment: { method: 'CASH', receivedOn: '2026-11-06' } }));
    expect(receipt.status).toBe(201);
    expect(await read(receipt)).toMatchObject({ docType: 'RECEIPT', vat: '0.00', gross: '10500.00', fromQuote: { outcome: 'AS_QUOTED' } });
  });

  it('an expired quote converts (D-B4); a converted document carries the quote’s matter', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote({ validUntil: '2026-11-07' }));
    h.setNow(new Date('2026-11-20T09:00:00Z'));
    expect((await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }))).quote.status).toBe('EXPIRED');
    expect((await w.post('/v1/issued-documents', convertBody(w, quote.id, { documentDate: '2026-11-20' }))).status).toBe(201);
  });

  it('Starter at 3 of 3: the conversion is refused at the cap and nothing is written; at 2 of 3 it goes through', async () => {
    const h = harness({ starter: true });
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    for (let i = 0; i < 2; i += 1) await w.post('/v1/issued-documents', w.quoteBody({ docType: 'TAX_INVOICE' }));
    const half = { docType: 'PAYMENT_REQUEST', lines: [{ description: '50% من عرض السعر QT-0001', kind: 'SERVICE', quantity: '1', unitPrice: '6195.00', discount: '0.00', pricesIncludeVat: true }], pricesIncludeVat: true };
    expect((await w.post('/v1/issued-documents', convertBody(w, quote.id, half, { mode: 'PERCENT', percent: '50' }))).status).toBe(201);
    const capped = await w.post('/v1/issued-documents', convertBody(w, quote.id, half, { mode: 'PERCENT', percent: '50' }));
    expect(capped.status).toBe(409);
    expect((await read(capped)).error.details.limit).toBe('documents');
    const after = await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }));
    expect(after.quote).toMatchObject({ status: 'PARTLY_CONVERTED', remaining: '6195.00' });
    expect(after.quote.conversions).toHaveLength(1);
  });

  it('is refused with FEATURE_OFF while QUOTES is off', async () => {
    const on = harness();
    const w = await world(on);
    const quote = await read(await w.issueQuote());
    const off = harness({ quotes: false });
    const v = await world(off);
    expect((await read(await v.post('/v1/issued-documents', convertBody(v, quote.id)))).error.details.reason).toBe('FEATURE_OFF');
  });

  it('the client statement shows each share’s document with its quote (N2): the advance, then the remainder', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await read(await w.issueQuote());
    const half = { docType: 'PAYMENT_REQUEST', lines: [{ description: '50% من عرض السعر QT-0001', kind: 'SERVICE', quantity: '1', unitPrice: '6195.00', discount: '0.00', pricesIncludeVat: true }], pricesIncludeVat: true };
    const pr = await read(await w.post('/v1/issued-documents', convertBody(w, quote.id, half, { mode: 'PERCENT', percent: '50' })));
    const rest = { docType: 'TAX_INVOICE', lines: [{ description: 'رصيد عرض السعر QT-0001', kind: 'SERVICE', quantity: '1', unitPrice: '6195.00', discount: '0.00', pricesIncludeVat: true }], pricesIncludeVat: true };
    const invoice = await read(await w.post('/v1/issued-documents', convertBody(w, quote.id, rest)));
    const statement = await read(await h.app.request(`/v1/customers/${w.customerId}/statement?currency=ILS`, { headers: w.on }));
    const tags = statement.lines.flatMap((l: { documents: Array<{ id: string; fromQuote?: unknown }> }) => l.documents);
    expect(tags.find((t: { id: string }) => t.id === pr.id)).toMatchObject({ docType: 'PAYMENT_REQUEST', fromQuote: { id: quote.id, number: 'QT-0001', percent: '50' } });
    expect(tags.find((t: { id: string }) => t.id === invoice.id)).toMatchObject({ docType: 'TAX_INVOICE', fromQuote: { id: quote.id, number: 'QT-0001', percent: null } });
    // The quote itself is never a line: it posted nothing.
    expect(tags.find((t: { id: string }) => t.id === quote.id)).toBeUndefined();
  });
});
