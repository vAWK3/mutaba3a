import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { inquiryKey } from '../support/records.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, setIssuesElsewhere, shared, type Loose } from './helpers/accountants.js';

/**
 * MUT-2386 (epic MUT-2025, ADR-730): `GET /v1/income/amounts`, the documents of `billing=true` and the Owed and Received
 * no document stands for, in one date order. Today is 2026-11-06 in this harness.
 */
const PDF = new TextEncoder().encode('%PDF-1.4\n% an invoice issued elsewhere\n%%EOF');
const line = (amount: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: amount }];

async function setup(over: Loose = {}) {
  const h = issuingHarness({ ...over, attachments: new MemoryAttachmentStorage(), attachmentUrlTtlSeconds: 600, listExport: true });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = async (name: string) => (await read(await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() })))).id as string;
  const rami = await customer('Rami Haddad');
  const lina = await customer('Lina Saleh');
  const income = async (kind: 'owed' | 'received', amount: string, occurredOn: string, over: Record<string, unknown> = {}) => {
    const res = await h.app.request('/v1/income', json({ kind, amount, currency: 'ILS', occurredOn, customerId: rami, ...over }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)).id as string;
  };
  const issue = async (over: Record<string, unknown> = {}) => {
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId: rami, lines: line('1000.00'), ...over }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string; receivableId: string };
  };
  const get = async (query = '') => {
    const res = await h.app.request(`/v1/income/amounts${query}`, { headers: on });
    expect(res.status, await res.clone().text()).toBe(200);
    return read(res);
  };
  return { h, owner, profileId, on, rami, lina, income, issue, get };
}

const keys = (body: Loose) => body.items.map((i: Loose) => (i.source === 'document' ? i.document.id : i.id));

/** Two documents and three entries, two of them on the documents' day. */
async function book(w: Awaited<ReturnType<typeof setup>>) {
  const older = await w.income('owed', '300.00', '2026-11-02', { customerId: w.lina });
  const received = await w.income('received', '40.00', '2026-11-04', { currency: 'USD' });
  const invoice = await w.issue({ documentDate: '2026-11-04' });
  const receipt = await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-04', customerId: w.lina, payment: { method: 'BANK', receivedOn: '2026-11-04' }, lines: line('200.00') });
  const owed = await w.income('owed', '70.00', '2026-11-04');
  return { older, received, invoice, receipt, owed };
}

describe('GET /v1/income/amounts (MUT-2386)', () => {
  it('merges the billing documents and the undocumented entries newest first, documents first on a day, each amount once', async () => {
    const w = await setup();
    const b = await book(w);
    const body = await w.get();
    // The documents are the documents list's own items, in its own order.
    const list = await read(await w.h.app.request('/v1/issued-documents?billing=true', { headers: w.on }));
    const documentIds = list.items.map((d: Loose) => d.id);
    expect([...documentIds].sort()).toEqual([b.receipt.id, b.invoice.id].sort());
    expect(keys(body)).toEqual([...documentIds, b.owed, b.received, b.older]);
    expect(body.nextCursor).toBeNull();
    expect(body.items[3]).toEqual({ source: 'received', id: b.received, number: expect.stringMatching(/^PAY-/), title: null, customerId: w.rami, client: 'Rami Haddad', date: '2026-11-04', dueDate: null, overdue: false, amount: '40.00', left: '0.00', currency: 'USD', state: 'COLLECTED', mark: 'TO_ISSUE' });
    expect(body.items[2]).toMatchObject({ source: 'owed', amount: '70.00', left: '70.00', state: 'TO_COLLECT', mark: 'WITHOUT_DOCUMENT' });
    expect(body.items.slice(0, 2).map((i: Loose) => i.document)).toEqual(list.items);
    expect(list.items[0]).toHaveProperty('paidBy');
  });

  it('rows carry the accountant’s open question (MUT-1563): a document and a Received, never an Owed', async () => {
    const w = await setup({ documentInquiries: true, accountantMessages: true });
    const b = await book(w);
    w.h.store.support.openInquiriesFor = async (_org, subjects) => new Map(subjects.map((x) => [inquiryKey(x), { threadId: b.owed, state: 'open' as const }]));
    const items = (await w.get()).items as Loose[];
    const asked = items.filter((i) => (i.document ?? i).openInquiry).map((i) => (i.document ?? i).id);
    expect(asked.sort()).toEqual([b.invoice.id, b.receipt.id, b.received].sort());
  });

  it('pages one row at a time across the tie day into the same list as one page', async () => {
    const w = await setup();
    await book(w);
    const all = keys(await w.get());
    const paged: string[] = [];
    let cursor = '';
    do {
      const body = await w.get(`?limit=1${cursor ? `&cursor=${cursor}` : ''}`);
      expect(body.items.length).toBe(1);
      paged.push(...keys(body));
      cursor = body.nextCursor ?? '';
    } while (cursor);
    expect(paged).toEqual(all);
    expect((await w.h.app.request('/v1/income/amounts?cursor=nope', { headers: w.on })).status).toBe(422);
  });

  it('applies every filter to both sources, and counts the same rows', async () => {
    const w = await setup();
    const b = await book(w);
    const expected: Array<[string, string[]]> = [
      ['state=unpaid', [b.invoice.id, b.owed, b.older]],
      ['state=paid', [b.receipt.id, b.received]],
      // The invoice fell due on its own day (11-04); the Owed entries are due at the end of the next half month.
      ['state=overdue', [b.invoice.id]],
      [`customerId=${w.lina}`, [b.receipt.id, b.older]],
      ['currency=USD', [b.received]],
      ['from=2026-11-03', [b.receipt.id, b.invoice.id, b.owed, b.received]],
      ['to=2026-11-03', [b.older]],
      ['q=lina', [b.receipt.id, b.older]],
      ['q=70', [b.owed]],
      ['currency=ILS&amountMin=200.00&amountMax=300.00', [b.receipt.id, b.older]],
    ];
    for (const [query, ids] of expected) {
      expect(keys(await w.get(`?${query}`)).sort(), query).toEqual([...ids].sort());
      // The counts agree with the page.
      expect(await w.get(`?${query}&count=only`), query).toMatchObject({ items: [], count: ids.length });
    }
    expect((await w.h.app.request('/v1/income/amounts?amountMin=1.00', { headers: w.on })).status).toBe(422);
    expect((await w.h.app.request(`/v1/income/amounts?profileId=${w.owner.personalId}`, { headers: w.on })).status).toBe(422);
  });

  it('shows what a part receipt did not prove, and leaves out written-off money', async () => {
    const w = await setup();
    const owed = await w.income('owed', '100.00', '2026-11-02');
    const pay = async (amount: string) => {
      const res = await w.h.app.request(`/v1/receivables/${owed}/settle`, json({ amount, paidAt: '2026-11-03', method: 'CASH' }, { ...w.on, ...idem() }));
      expect(res.status, await res.clone().text()).toBe(201);
      return (await read(res)).payment.id as string;
    };
    const proven = await pay('40.00');
    const receipt = await w.issue({ docType: 'RECEIPT', documentDate: '2026-11-03', fromEntry: { kind: 'received', id: proven }, payment: { method: 'CASH', receivedOn: '2026-11-03' }, lines: line('40.00') });
    // 100 owed with a receipt for 40: 60 has no document, beside the receipt.
    let entry = (await w.get()).items.find((i: Loose) => i.id === owed);
    expect(entry).toMatchObject({ amount: '60.00', left: '60.00', state: 'TO_COLLECT' });
    await pay('25.00');
    entry = (await w.get()).items.find((i: Loose) => i.id === owed);
    expect(entry).toMatchObject({ amount: '60.00', left: '35.00', state: 'PARTLY_COLLECTED' });
    const off = await w.h.app.request(`/v1/receivables/${owed}/write-off`, json({ date: '2026-11-06', reason: 'gone' }, { ...w.on, ...idem() }));
    expect(off.status, await off.clone().text()).toBeLessThan(300);
    entry = (await w.get()).items.find((i: Loose) => i.id === owed);
    expect(entry).toMatchObject({ amount: '25.00', left: '0.00', state: 'COLLECTED' });
    expect(keys(await w.get())).toContain(receipt.id);
  });

  it('drops an entry an outside invoice is attached to, and marks To attach while invoices are issued elsewhere', async () => {
    const w = await setup();
    const owed = await w.income('owed', '500.00', '2026-11-02');
    const received = await w.income('received', '60.00', '2026-11-03');
    await setIssuesElsewhere(w.h, w.owner, w.profileId, true);
    expect((await w.get()).items.map((i: Loose) => [i.id, i.mark])).toEqual([[received, 'TO_ATTACH'], [owed, 'WITHOUT_DOCUMENT']]);
    const attach = (entryKind: string, entryId: string) => w.h.app.request(`/v1/issuing/external-invoices?${new URLSearchParams({ entryKind, entryId, number: '3381', documentDate: '2026-11-05', filename: 'i.pdf' })}`, { method: 'POST', headers: { ...w.on, 'content-type': 'application/pdf' }, body: PDF });
    for (const [kind, id] of [['OWED', owed], ['RECEIVED', received]] as const) expect((await attach(kind, id)).status).toBe(201);
    expect((await w.get()).items).toEqual([]);
  });

  it('is 404 without invoicing and on a personal profile; an accountant reads it under either grant, and no expense with it', async () => {
    const w = await setup();
    await w.income('received', '5.00', '2026-11-02');
    const accountant = await shared(w.h, w.owner, w.profileId);
    const res = await w.h.app.request('/v1/income/amounts', { headers: accountant.on(w.profileId) });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).items).toHaveLength(1);
    const plain = await person(w.h);
    const other = await businessOf(w.h, plain);
    expect((await w.h.app.request('/v1/income/amounts', { headers: plain.on(other) })).status).toBe(404);
    expect((await w.h.app.request('/v1/income/amounts', { headers: w.owner.on(w.owner.personalId) })).status).toBe(404);
  });

  it('an office with a writing grant reads the same rows (ADR-512)', async () => {
    const h = issuingHarness({ accountantWrite: true, accountantOffice: true });
    const owner = await person(h);
    expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const profileId = await businessOf(h, owner, 'Barmajiyat');
    const on = owner.on(profileId);
    expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth' }, on, 'PUT'))).status).toBe(200);
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
    expect((await h.app.request('/v1/income', json({ kind: 'received', amount: '5.00', currency: 'ILS', occurredOn: '2026-11-02' }, { ...on, ...idem() }))).status).toBe(201);
    const acc = await shared(h, owner, profileId);
    expect((await h.app.request('/v1/accountant-office', json({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, acc.auth, 'PUT'))).status).toBe(200);
    const grant = ((await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }))).items as Array<{ id: string }>)[0]!;
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}/write`, json({ canWrite: true }, owner.auth, 'PUT'))).status).toBe(200);
    const res = await h.app.request('/v1/income/amounts', { headers: acc.on(profileId) });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).items).toEqual([expect.objectContaining({ source: 'received', amount: '5.00', client: null })]);
  });

  it('exports what the switched-on list shows, marked; without the switch the file has no mark column', async () => {
    const w = await setup();
    await book(w);
    const csv = async (list: string, filters: Record<string, unknown>) => {
      const res = await w.h.app.request('/v1/list-exports', json({ list, format: 'csv', language: 'en', filters }, w.on));
      expect(res.status, await res.clone().text()).toBe(200);
      const file = await w.h.app.request('/v1/list-exports/stream', json({ ticket: (await read(res)).ticket }));
      return (await file.text()).trim().split('\r\n');
    };
    const on = await csv('documents', { billing: 'true', undocumented: 'with' });
    expect(on[0]).toContain('Document');
    expect(on).toHaveLength(6);
    expect(on.filter((row) => row.includes('To issue'))).toHaveLength(1);
    expect(on.filter((row) => row.includes('Without document'))).toHaveLength(2);
    const off = await csv('documents', { billing: 'true' });
    expect(off).toHaveLength(3);
    expect(off[0]).toBe(on[0]!.slice(0, on[0]!.lastIndexOf(',')));

    await w.h.app.request('/v1/expenses', json({ title: 'Paper', amount: '12.00', currency: 'ILS', occurredOn: '2026-11-02' }, { ...w.on, ...idem() }));
    const all = await csv('expenses', { receipt: 'with', undocumented: 'with' });
    expect(all).toHaveLength(2);
    expect(all[1]).toContain('Needs receipt');
    const proven = await csv('expenses', { receipt: 'with' });
    expect(proven).toHaveLength(1);
    expect(proven[0]).toBe(all[0]!.slice(0, all[0]!.lastIndexOf(',')));

    // A filter the merged list does not take is refused, never silently dropped.
    const refused = await w.h.app.request('/v1/list-exports', json({ list: 'documents', format: 'csv', filters: { undocumented: 'with', docType: 'RECEIPT' } }, w.on));
    expect(refused.status).toBe(422);
  });

  it('pins the expense rows the switch marks: the list without `receipt` holds every expense, each saying what it awaits', async () => {
    const w = await setup();
    const add = async (title: string) => (await read(await w.h.app.request('/v1/expenses', json({ title, amount: '12.00', currency: 'ILS', occurredOn: '2026-11-02' }, { ...w.on, ...idem() })))).id as string;
    const needs = await add('Needs');
    const waived = await add('Waived');
    const res = await w.h.app.request(`/v1/expenses/${waived}/receipt-waived`, json({ waived: true }, w.on));
    expect(res.status, await res.clone().text()).toBe(200);
    const rows = (await read(await w.h.app.request('/v1/expenses', { headers: w.on }))).items as Loose[];
    expect(Object.fromEntries(rows.map((r) => [r.id, [r.backing.awaiting, r.backing.documents.length]]))).toEqual({ [needs]: ['NEEDS_RECEIPT', 0], [waived]: ['WITHOUT_RECEIPT', 0] });
    expect(((await read(await w.h.app.request('/v1/expenses?receipt=with', { headers: w.on }))).items as Loose[])).toEqual([]);
  });
});
