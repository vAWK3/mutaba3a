import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type Loose } from './helpers/accountants.js';

/**
 * MUT-2539 (ADR-763): `GET /v1/income/amounts?list=full`, the whole Income list, and the invoice made from a delivery note.
 * Today is 2026-11-06 in this harness.
 */
const PDF = new TextEncoder().encode('%PDF-1.4\n% an invoice issued elsewhere\n%%EOF');
const line = (amount: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: amount }];

async function setup() {
  const h = issuingHarness({ attachments: new MemoryAttachmentStorage(), attachmentUrlTtlSeconds: 600, listExport: true, deliveryNotes: true, writeOff: true, documentSend: true });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const post = (path: string, body: Loose) => h.app.request(path, json(body, { ...on, ...idem() }));
  const made = async (path: string, body: Loose) => {
    const res = await post(path, body);
    expect(res.status, await res.clone().text()).toBeLessThan(300);
    return read(res);
  };
  const rami = (await made('/v1/customers', { name: 'Rami Haddad' })).id as string;
  const lina = (await made('/v1/customers', { name: 'Lina Saleh' })).id as string;
  const income = async (kind: 'owed' | 'received', amount: string, occurredOn: string, over: Loose = {}) => (await made('/v1/income', { kind, amount, currency: 'ILS', occurredOn, customerId: rami, ...over })).id as string;
  const issue = (over: Loose = {}) => made('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId: rami, lines: line('1000.00'), ...over });
  const note = (over: Loose = {}) => issue({ docType: 'DELIVERY_NOTE', lines: [{ description: 'Ram', kind: 'GOODS', quantity: '2', unit: 'head', unitPrice: '1900.00' }], ...over });
  const attach = async (kind: 'owed' | 'received', id: string, number: string, documentDate = '2026-11-03') => {
    const query = new URLSearchParams({ entryKind: kind.toUpperCase(), entryId: id, number, documentDate, filename: 'invoice.pdf' });
    const res = await h.app.request(`/v1/issuing/external-invoices?${query}`, { method: 'POST', headers: { ...on, 'Content-Type': 'application/pdf' }, body: PDF });
    expect(res.status, await res.clone().text()).toBe(201);
  };
  const get = async (query = '') => {
    const res = await h.app.request(`/v1/income/amounts?list=full${query}`, { headers: on });
    expect(res.status, await res.clone().text()).toBe(200);
    return read(res);
  };
  const totals = async (query = '') => (await get(`&totals=true&limit=1${query}`)).totals as Loose[];
  return { h, on, post, rami, lina, income, issue, note, attach, get, totals };
}
type World = Awaited<ReturnType<typeof setup>>;

const idOf = (i: Loose) => (i.source === 'document' ? i.document.id : i.id);
const ids = (body: Loose) => body.items.map(idOf);
const rowOf = (body: Loose, id: string) => body.items.find((i: Loose) => idOf(i) === id);
const creditNote = (w: World, invoice: Loose, amount: string) => w.issue({ docType: 'CREDIT_NOTE', originalId: invoice.id, documentDate: '2026-11-05', lines: line(amount) });

describe('GET /v1/income/amounts?list=full (MUT-2539)', () => {
  it('refuses its own filters without list=full, and answers as before without it', async () => {
    const w = await setup();
    await w.note();
    for (const q of ['docType=TAX_INVOICE', 'source=external', 'totals=true', 'state=written-off', 'state=to-issue', 'notSent=true']) {
      expect((await w.h.app.request(`/v1/income/amounts?${q}`, { headers: w.on })).status, q).toBe(422);
    }
    expect(await read(await w.h.app.request('/v1/income/amounts', { headers: w.on }))).toEqual({ items: [], nextCursor: null });
  });

  it('a credit note rides on its invoice, is no row and no money to collect; asked for by type it is listed', async () => {
    const w = await setup();
    const invoice = await w.issue();
    const [before] = await w.totals();
    const credit = await creditNote(w, invoice, '200.00');
    const body = await w.get();
    expect(ids(body)).toEqual([invoice.id]);
    expect(rowOf(body, invoice.id).creditNotes).toEqual([{ id: credit.id, number: credit.number, displayNumber: credit.displayNumber, documentDate: '2026-11-05', amount: credit.gross }]);
    const [after] = await w.totals();
    expect(Number(before!.toCollect) - Number(after!.toCollect)).toBeCloseTo(Number(credit.gross));
    expect(after!.toCollect).toBe(rowOf(body, invoice.id).document.outstanding);
    expect(ids(await w.get('&docType=CREDIT_NOTE'))).toEqual([credit.id]);
    expect(ids(await w.get('&docType=CREDIT_NOTE&state=unpaid'))).toEqual([]);
  });

  it('a delivery note waits under To issue with no money, and leaves when its invoice is made; a full credit brings it back', async () => {
    const w = await setup();
    const note = await w.note();
    const cancelled = await w.note({ customerId: w.lina });
    expect((await w.post(`/v1/issued-documents/${cancelled.id}/cancel`, { reason: 'Returned' })).status).toBe(200);
    expect(ids(await w.get('&state=to-issue'))).toEqual([note.id]);
    expect(rowOf(await w.get(), note.id).toInvoice).toBe(true);
    for (const state of ['unpaid', 'overdue', 'paid', 'written-off']) expect(ids(await w.get(`&state=${state}`)), state).toEqual([]);
    expect(await w.totals()).toEqual([]);

    const from = { fromDeliveryNote: note.id, lines: line('3800.00') };
    const refused = await w.post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId: w.lina, ...from });
    expect(refused.status).toBe(404);
    expect((await w.post('/v1/issued-documents', { docType: 'QUOTE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId: w.rami, ...from })).status).toBe(422);
    const invoice = await w.issue(from);
    expect(invoice).toMatchObject({ originalId: note.id, settlement: 'OPEN' });
    expect(ids(await w.get('&state=to-issue'))).toEqual([]);
    expect(ids(await w.get())).toEqual([invoice.id]);
    expect(rowOf(await w.get('&docType=DELIVERY_NOTE'), note.id).toInvoice).toBe(false);
    const again = await w.post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId: w.rami, ...from });
    expect([again.status, (await read(again)).error.details.reason]).toEqual([409, 'DELIVERY_NOTE_INVOICED']);

    await creditNote(w, invoice, '3800.00');
    expect(ids(await w.get('&state=to-issue'))).toEqual([note.id]);
    const cancelledRes = await w.post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId: w.lina, ...from, fromDeliveryNote: cancelled.id });
    expect((await read(cancelledRes)).error.details.reason).toBe('DELIVERY_NOTE_CANCELLED');
  });

  it('MUT-2568: a note marked not for invoice leaves To issue and All with no figure moving, comes back, and its invoice clears the mark', async () => {
    const w = await setup();
    await w.income('owed', '500.00', '2026-11-01');
    const note = await w.note();
    const totals = await w.totals();
    const due = async () => read(await w.h.app.request('/v1/documents-due', { headers: w.on }));
    const before = await due();
    const mark = (id: string, value: boolean) => w.h.app.request(`/v1/issued-documents/${id}/not-for-invoice`, json({ value }, w.on, 'PUT'));

    const marked = await mark(note.id, true);
    expect(marked.status, await marked.clone().text()).toBe(200);
    expect((await read(marked)).deliveryNote.notForInvoice).toBe(true);
    expect((await mark(note.id, true)).status).toBe(200);
    expect(ids(await w.get('&state=to-issue'))).toEqual([]);
    expect(ids(await w.get())).not.toContain(note.id);
    expect(rowOf(await w.get('&docType=DELIVERY_NOTE'), note.id)).toMatchObject({ toInvoice: false, notForInvoice: true });
    expect(await w.totals()).toEqual(totals);
    expect(await due()).toEqual(before);
    const document = async () => read(await w.h.app.request(`/v1/issued-documents/${note.id}`, { headers: w.on }));
    expect(await document()).toMatchObject({ gross: note.gross, deliveryNote: { status: 'ISSUED', notForInvoice: true } });

    expect((await mark(note.id, false)).status).toBe(200);
    expect(ids(await w.get('&state=to-issue'))).toEqual([note.id]);
    expect((await document()).deliveryNote.notForInvoice).toBe(false);

    expect((await mark(note.id, true)).status).toBe(200);
    const invoice = await w.issue({ fromDeliveryNote: note.id, lines: line('3800.00') });
    expect((await document()).deliveryNote.notForInvoice).toBe(false);
    const late = await mark(note.id, true);
    expect([late.status, (await read(late)).error.details.reason]).toEqual([409, 'DELIVERY_NOTE_INVOICED']);
    await creditNote(w, invoice, '3800.00');
    expect(ids(await w.get('&state=to-issue'))).toEqual([note.id]);
    expect((await mark(invoice.id, true)).status).toBe(404);
  });

  it('a written-off invoice and entry leave To collect, late and the totals, sit under Written off, and Undo brings them back', async () => {
    const w = await setup();
    const invoice = await w.issue({ dueDate: '2026-11-04' });
    const owed = await w.income('owed', '300.00', '2026-11-02', { customerId: w.lina });
    const open = await w.issue({ lines: line('50.00'), dueDate: '2026-12-01' });
    for (const id of [invoice.receivableId, owed]) expect((await w.post(`/v1/receivables/${id}/write-off`, { reason: 'WONT_PAY' })).status).toBe(200);
    expect(ids(await w.get('&state=unpaid'))).toEqual([open.id]);
    expect(ids(await w.get('&state=overdue'))).toEqual([]);
    const off = await w.get('&state=written-off');
    expect(ids(off)).toEqual([invoice.id, owed]);
    expect(rowOf(off, invoice.id).writtenOff).toMatchObject({ receivableId: invoice.receivableId, amount: invoice.gross });
    expect(rowOf(off, owed)).toMatchObject({ source: 'owed', state: 'WRITTEN_OFF', amount: '300.00', left: '0.00', writtenOff: { receivableId: owed } });
    expect(ids(await w.get()).sort()).toEqual([invoice.id, open.id, owed].sort());
    expect(await w.totals()).toEqual([{ currency: 'ILS', toCollect: open.gross, late: '0.00', collected: '0.00' }]);
    expect((await w.get('&state=unpaid&count=only')).count).toBe(1);
    expect((await w.get('&state=written-off&count=only')).count).toBe(2);

    expect((await w.post(`/v1/receivables/${invoice.receivableId}/undo-write-off`, {})).status).toBe(200);
    expect(ids(await w.get('&state=overdue'))).toEqual([invoice.id]);
    expect(ids(await w.get('&state=written-off'))).toEqual([owed]);
  });

  it('lists what another program issued, marked with its number, once, and filters to it', async () => {
    const w = await setup();
    const own = await w.issue();
    const elsewhere = await w.income('owed', '9600.00', '2026-11-01', { customerId: w.lina });
    await w.attach('owed', elsewhere, '2041');
    const paid = await w.income('received', '80.00', '2026-11-02');
    await w.attach('received', paid, '77');
    const body = await w.get('&source=external');
    expect(ids(body)).toEqual([elsewhere, paid]);
    expect(rowOf(body, elsewhere)).toMatchObject({ mark: 'ISSUED_ELSEWHERE', state: 'TO_COLLECT', date: '2026-11-03', amount: '9600.00', external: { number: '2041', documentDate: '2026-11-03', docType: 'TAX_INVOICE' } });
    expect(rowOf(body, paid)).toMatchObject({ state: 'COLLECTED', external: { number: '77', docType: 'TAX_INVOICE_RECEIPT' } });
    expect(ids(await w.get()).sort()).toEqual([own.id, elsewhere, paid].sort());
    expect(ids(await w.get('&q=2041'))).toEqual([elsewhere]);
    expect(ids(await w.get('&docType=TAX_INVOICE')).sort()).toEqual([own.id, elsewhere].sort());
    expect((await w.get('&source=external&count=only')).count).toBe(2);
  });

  it('totals are the whole business, one line per currency, and equal Home’s figures; they follow only the customer', async () => {
    const w = await setup();
    await w.issue({ dueDate: '2026-11-04' });
    await w.issue({ customerId: w.lina, lines: line('200.00'), dueDate: '2026-12-01' });
    await w.income('received', '40.00', '2026-11-04', { currency: 'USD' });
    await w.income('received', '15.00', '2026-10-30');
    const totals = await w.totals('&state=paid&q=nothing');
    const home = await read(await w.h.app.request('/v1/summaries/organization', { headers: w.on }));
    for (const t of totals) {
      const block = home.currencies.find((b: Loose) => b.currency === t.currency);
      expect([t.toCollect, t.late]).toEqual([block.outstanding, block.overdue]);
    }
    expect(totals.map((t) => [t.currency, t.collected])).toEqual([['ILS', '0.00'], ['USD', '40.00']]);
    expect((await w.totals(`&customerId=${w.lina}`)).map((t) => [t.currency, t.late])).toEqual([['ILS', '0.00']]);
  });

  it('pages one row at a time into the same list, and counts it', async () => {
    const w = await setup();
    await w.issue();
    await w.note();
    const owed = await w.income('owed', '300.00', '2026-11-04');
    await w.post(`/v1/receivables/${owed}/write-off`, { reason: 'WONT_PAY' });
    await w.attach('owed', await w.income('owed', '20.00', '2026-11-04'), '9', '2026-11-04');
    const all = ids(await w.get());
    expect(all).toHaveLength(4);
    const paged: string[] = [];
    let cursor = '';
    do {
      const body = await w.get(`&limit=1${cursor ? `&cursor=${cursor}` : ''}`);
      paged.push(...ids(body));
      cursor = body.nextCursor ?? '';
    } while (cursor);
    expect(paged).toEqual(all);
    expect((await w.get('&count=only')).count).toBe(4);
  });
});

describe('the export of the whole Income list (MUT-2539)', () => {
  const exported = async (w: World, filters: Loose) => {
    const started = await w.h.app.request('/v1/list-exports', json({ list: 'documents', format: 'csv', language: 'en', filters }, w.on));
    expect(started.status, await started.clone().text()).toBeLessThan(300);
    const { rows, ticket } = await read(started);
    const csv = await (await w.h.app.request('/v1/list-exports/stream', json({ ticket }))).text();
    return { rows, csv };
  };

  it('has the rows the page has for the same filters, entries and written off included', async () => {
    const w = await setup();
    const invoice = await w.issue();
    await w.issue({ customerId: w.lina });
    await w.income('owed', '300.00', '2026-11-02');
    for (const [filters, query] of [[{}, ''], [{ customerId: w.rami }, `&customerId=${w.rami}`], [{ docType: 'TAX_INVOICE', state: 'unpaid' }, '&docType=TAX_INVOICE&state=unpaid']] as const) {
      const out = await exported(w, { list: 'full', ...filters });
      expect(out.rows, query).toBe((await w.get(query)).items.length);
    }
    const mine = await exported(w, { list: 'full', customerId: w.rami });
    expect(mine.csv).toContain(String(invoice.displayNumber));
    expect(mine.csv).toContain('Rami Haddad');
    expect(mine.csv).not.toContain('Lina Saleh');
  });
});
