import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { documentFigures, sumByCurrency } from '../income/income-row-totals.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, type Loose } from './helpers/accountants.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { reroleMember } from './helpers/roles.js';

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
  return { h, owner, profileId, on, post, rami, lina, income, issue, note, attach, get, totals };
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
    for (const q of ['docType=TAX_INVOICE', 'source=external', 'totals=true', 'rowTotals=true', 'state=written-off', 'state=to-issue', 'notSent=true']) {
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

  it('MUT-2568: marking and unmarking a note are written to the audit trail', async () => {
    const w = await setup();
    const note = await w.note();
    const mark = (value: boolean) => w.h.app.request(`/v1/issued-documents/${note.id}/not-for-invoice`, json({ value }, w.on, 'PUT'));
    for (const value of [true, true, false]) expect((await mark(value)).status).toBe(200);
    const rows = (await w.h.store.audit.listByOrganization(w.profileId, 200)).filter((r) => r.action.endsWith('marked_not_for_invoice') && r.entityId === note.id);
    // Setting the value it already has writes nothing.
    expect(rows.map((r) => [r.action, r.actorType, r.actorId, r.entityType]).sort()).toEqual([
      ['issued_document.marked_not_for_invoice', 'USER', w.owner.userId, 'issued_document'],
      ['issued_document.unmarked_not_for_invoice', 'USER', w.owner.userId, 'issued_document'],
    ]);
  });

  it('MUT-2568: a member who may not issue is refused the mark, and the note stays as it was', async () => {
    const w = await setup();
    const note = await w.note();
    const accountant = await shared(w.h, w.owner, w.profileId);
    const member = await person(w.h);
    await w.h.store.memberships.grant(member.userId, w.profileId, w.h.now());
    await reroleMember(w.h.store as MemoryLedgerStore, member.userId, w.profileId, 'SUBMITTER');
    for (const headers of [accountant.on(w.profileId), member.on(w.profileId)]) {
      expect((await w.h.app.request(`/v1/issued-documents/${note.id}/not-for-invoice`, json({ value: true }, headers, 'PUT'))).status).toBe(403);
    }
    expect(ids(await w.get('&state=to-issue'))).toEqual([note.id]);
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

/** What the listed rows lead with, added up here the long way: the figure each row draws, per currency. */
function rowsAddUpTo(items: Loose[], leftOnly: boolean) {
  const cents = (v: string) => Math.round(Number(v) * 100);
  const sums = new Map<string, number>();
  for (const i of items) {
    const d = i.document;
    if (d && d.docType === 'DELIVERY_NOTE' && Number(d.gross) === 0) continue;
    const figure = d
      ? leftOnly ? cents(d.outstanding) : cents(d.gross) - (i.creditNotes ?? []).reduce((sum: number, n: Loose) => sum + cents(n.amount), 0)
      : cents(leftOnly ? i.left : i.amount);
    const currency = d ? d.currency : i.currency;
    sums.set(currency, (sums.get(currency) ?? 0) + figure);
  }
  return [...sums].sort().map(([currency, v]) => ({ currency, amount: (v / 100).toFixed(2) }));
}

describe('the total row: rowTotals (MUT-2616)', () => {
  const totalOf = async (w: World, query = '') => (await w.get(`&rowTotals=true${query}`)).rowTotals as Loose[];

  async function book() {
    const w = await setup();
    const project = await (async () => {
      const res = await w.post('/v1/projects', { name: 'Villa', customerId: w.lina, currency: 'ILS' });
      expect(res.status, await res.clone().text()).toBeLessThan(300);
      return (await read(res)).id as string;
    })();
    const lina = await w.issue({ customerId: w.lina, documentDate: '2026-11-01', lines: line('200.00'), dueDate: '2026-12-01' });
    const late = await w.issue({ documentDate: '2026-11-04', dueDate: '2026-11-04' });
    await creditNote(w, late, '100.00');
    const paid = await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', lines: line('10.00'), payment: { method: 'CASH', receivedOn: '2026-11-05' } });
    const owed = await w.income('owed', '300.00', '2026-11-02', { customerId: w.lina, projectId: project });
    await w.income('received', '40.00', '2026-11-03', { currency: 'USD' });
    await w.attach('owed', await w.income('owed', '7000.00', '2026-11-01'), '2041');
    const off = await w.income('owed', '55.00', '2026-10-28');
    expect((await w.post(`/v1/receivables/${off}/write-off`, { reason: 'WONT_PAY' })).status).toBe(200);
    await w.note({ documentDate: '2026-11-05' });
    return { w, project, lina, late, paid, owed };
  }

  it('follows every filter and the search, and is always what the listed rows add up to', async () => {
    const { w, project } = await book();
    const all = await totalOf(w);
    expect(all).toEqual(rowsAddUpTo((await w.get()).items, false));
    expect(all.map((t) => t.currency)).toEqual(['ILS', 'USD']);
    const queries = [
      'state=unpaid', 'state=overdue', 'state=paid', 'state=to-issue', 'state=written-off', 'docType=TAX_INVOICE', 'docType=CREDIT_NOTE',
      'source=external', 'notSent=true', `customerId=${w.lina}`, `projectId=${project}`, 'currency=USD', 'from=2026-11-04', 'to=2026-11-02',
      'q=lina', 'q=2041', 'amountMin=200.00&amountMax=400.00&currency=ILS',
    ];
    for (const query of queries) {
      const got = await totalOf(w, `&${query}`);
      const leftOnly = /state=(unpaid|overdue)/.test(query);
      expect(got, query).toEqual(rowsAddUpTo((await w.get(`&${query}`)).items, leftOnly));
      expect(got, query).not.toEqual(all);
    }
  });

  it('adds what is left under To collect and Late, net of the credit note on the invoice', async () => {
    const { w, late } = await book();
    const rows = await w.get('&state=overdue');
    expect(ids(rows)).toEqual([late.id]);
    expect(rowOf(rows, late.id).document).toMatchObject({ gross: '1180.00', outstanding: '1062.00' });
    expect(await totalOf(w, '&state=overdue')).toEqual([{ currency: 'ILS', amount: '1062.00' }]);
    expect(await totalOf(w, '&docType=TAX_INVOICE_RECEIPT')).toEqual([{ currency: 'ILS', amount: '11.80' }]);
    // Part of it is paid: To collect adds the rest, All still adds the whole invoice less its credit note.
    const whole = await totalOf(w, '&docType=TAX_INVOICE');
    await w.issue({ docType: 'RECEIPT', documentDate: '2026-11-05', appliesToDocumentId: late.id, payment: { method: 'CASH', receivedOn: '2026-11-05' }, lines: line('62.00') });
    expect(await totalOf(w, '&state=overdue')).toEqual([{ currency: 'ILS', amount: '1000.00' }]);
    expect(await totalOf(w, '&docType=TAX_INVOICE')).toEqual(whole);
  });

  it('covers the rows past the first page, comes with the first page only, and counts an invoice and its Owed once', async () => {
    const { w, lina } = await book();
    const whole = await totalOf(w);
    const first = await w.get('&rowTotals=true&limit=1');
    expect(first.items).toHaveLength(1);
    expect(first.rowTotals).toEqual(whole);
    expect(await w.get(`&rowTotals=true&limit=1&cursor=${first.nextCursor}`)).not.toHaveProperty('rowTotals');
    expect((await w.get('&rowTotals=true&count=only')).rowTotals).toEqual(whole);
    // The invoice has an Owed of its own: its document is the one row, and its money is in the total once.
    const rows = await w.get(`&customerId=${w.lina}&currency=ILS&q=236`);
    expect(ids(rows)).toEqual([lina.id]);
    expect(await totalOf(w, `&customerId=${w.lina}&currency=ILS&q=236`)).toEqual([{ currency: 'ILS', amount: '236.00' }]);
  });

  it('is empty with no rows, leaves out a note with no prices, and leaves the older totals as they were', async () => {
    const w = await setup();
    expect(await totalOf(w)).toEqual([]);
    await w.note({ lines: [{ description: 'Flour', kind: 'GOODS', quantity: '3', unit: 'bag' }] });
    expect((await w.get()).items).toHaveLength(1);
    expect(await totalOf(w)).toEqual([]);
    const cancelled = await w.note();
    expect((await w.post(`/v1/issued-documents/${cancelled.id}/cancel`, { reason: 'Returned' })).status).toBe(200);
    expect(await totalOf(w, '&docType=DELIVERY_NOTE')).toEqual([{ currency: 'ILS', amount: '0.00' }]);
    await w.income('owed', '80.00', '2026-11-01');
    const body = await w.get('&rowTotals=true&totals=true&state=paid');
    expect(body.rowTotals).toEqual([]);
    expect(body.totals).toEqual([{ currency: 'ILS', toCollect: '80.00', late: '0.00', collected: '0.00' }]);
    expect(await w.get('&totals=true')).not.toHaveProperty('rowTotals');
  });

  it('reads every page of documents, not only the first', async () => {
    const doc = (grossMinor: bigint) => ({ id: String(grossMinor), docType: 'TAX_INVOICE', currency: 'ILS', grossMinor });
    const store = {
      issuing: {
        list: async (_org: string, _filter: unknown, page: { cursor: unknown }) => (page.cursor ? { items: [doc(5n)], nextCursor: null } : { items: [doc(2n)], nextCursor: { createdAt: new Date(), id: 'next' } }),
        linkedDocuments: async () => [],
        cancellationsOf: async () => new Map(),
      },
    };
    const figures = await documentFigures(store as never, 'org', {}, { today: '2026-11-06', leftOnly: false });
    expect(sumByCurrency(figures)).toEqual([{ currency: 'ILS', minor: 7n }]);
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
