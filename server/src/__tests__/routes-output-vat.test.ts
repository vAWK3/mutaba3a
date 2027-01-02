import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { LAYOUTS } from '../jurisdictions/il/uniform-file/layout.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2076 (Basel 2026-12-15): output VAT counts from the tax invoice, or from the receipt (or tax invoice/receipt) when
 * payment comes first; never from a transaction invoice. One loader (`vat-load.ts`), so the VAT summary, its rows and the
 * desk's books band agree. 18% VAT: a 500.00 line is 90.00 VAT, 590.00 gross.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const line = (amount: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: amount }];
const NOVEMBER = 'from=2026-11-01&to=2026-11-30';

async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })))) as { id: string };
  const issue = async (over: Record<string, unknown> = {}) => {
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: line('500.00'), ...over }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  const vat = async (query = NOVEMBER) => ((await read(await h.app.request(`/v1/summaries/vat?${query}`, { headers: on }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
  const rows = async (query = NOVEMBER) => (await read(await h.app.request(`/v1/summaries/vat/rows?${query}&currency=ILS&side=output`, { headers: on }))).items as Array<{ id: string; date: string; vat: string }>;
  const received = async (over: Record<string, unknown> = {}) =>
    (await read(await h.app.request('/v1/income', json({ kind: 'received', amount: '590.00', currency: 'ILS', occurredOn: '2026-11-06', method: 'CASH', ...over }, { ...on, ...idem() })))) as { id: string };
  const books = async (query = NOVEMBER) => ((await read(await h.app.request(`/v1/summaries/books?${query}`, { headers: on }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
  return { on, customerId: customer.id, issue, received, vat, rows, books };
}
const pay = (receivedOn: string) => ({ method: 'BANK', receivedOn });

describe('output VAT follows the tax event (MUT-2076)', () => {
  it('a transaction invoice alone adds no output VAT; the VAT summary, its rows and the books band agree', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    await w.issue({ docType: 'PAYMENT_REQUEST' });
    expect(await w.vat()).toBe('0.00');
    expect(await w.rows()).toEqual([]);
    expect(await w.books()).toBe('0.00');
  });

  it('issuing the tax invoice adds it on the tax invoice\'s date', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-10-20' });
    expect(await w.vat('from=2026-10-01&to=2026-10-31')).toBe('0.00');
    // The tax invoice/receipt that settles the request, in full, in November.
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' });
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-04', appliesToDocumentId: request.id, payment: pay('2026-11-04') });
    expect(await w.vat()).toBe('90.00');
    expect(await w.vat('from=2026-11-01&to=2026-11-03')).toBe('0.00');
    expect((await w.rows()).map((r) => [r.date, r.vat])).toEqual([['2026-11-04', '90.00']]);
    expect(await w.books()).toBe('90.00');
    // A plain tax invoice counts on its own date, as before.
    await w.issue({ documentDate: '2026-11-05' });
    expect(await w.vat()).toBe('180.00');
    expect(await w.vat('from=2026-11-05&to=2026-11-30')).toBe('90.00');
  });

  it('a receipt that comes before any tax invoice adds it on the payment date; a tax invoice/receipt after it does not double count', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-01' });
    await w.issue({ docType: 'RECEIPT', documentDate: '2026-11-03', appliesToDocumentId: request.id, payment: pay('2026-11-03'), lines: line('295.00') });
    expect((await w.rows()).map((r) => [r.date, r.vat])).toEqual([['2026-11-03', '45.00']]);
    expect(await w.vat('from=2026-11-01&to=2026-11-02')).toBe('0.00');
    // The tax invoice/receipt for the rest: the whole Owed's VAT is 90.00 and is counted once.
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', appliesToDocumentId: request.id, payment: pay('2026-11-05'), lines: line('250.00') });
    expect(await w.vat()).toBe('90.00');
    expect((await w.rows()).map((r) => [r.date, r.vat]).sort()).toEqual([['2026-11-03', '45.00'], ['2026-11-05', '45.00']]);
    expect(await w.books()).toBe('90.00');
  });
});

/**
 * MUT-1278: a tax invoice/receipt issued for money received with no client is linked to that Received and posts no Owed
 * (MUT-660 N1). No Owed stands behind it, so its VAT counts from the document itself, on its date, once.
 */
describe('a tax document with no Owed behind it (MUT-1278)', () => {
  const walkIn = async (w: Awaited<ReturnType<typeof world>>, documentDate = '2026-11-06') => {
    const money = await w.received({ occurredOn: documentDate });
    return w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate, customerId: undefined, skipCustomer: true, fromEntry: { kind: 'received', id: money.id }, payment: pay(documentDate), lines: line('500.00') });
  };

  it('a no-client Received\'s tax invoice/receipt counts in output VAT on its date; the rows and the books band agree', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    const doc = await walkIn(w);
    expect(await w.vat()).toBe('90.00');
    expect((await w.rows()).map((r) => [r.id, r.date, r.vat])).toEqual([[doc.id, '2026-11-06', '90.00']]);
    expect(await w.books()).toBe('90.00');
    expect(await w.vat('from=2026-11-07&to=2026-11-30')).toBe('0.00');
    expect(await w.vat('from=2026-10-01&to=2026-10-31')).toBe('0.00');
  });

  it('a tax invoice/receipt that has an Owed behind it counts once', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    // Its own Owed (issued for a client), and a client's Received taken over (MUT-660 take): one Owed each, counted once.
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-04', payment: pay('2026-11-04') });
    const money = await w.received({ customerId: w.customerId, occurredOn: '2026-11-05' });
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', fromEntry: { kind: 'received', id: money.id }, payment: pay('2026-11-05') });
    expect(await w.vat()).toBe('180.00');
    expect((await w.rows()).map((r) => [r.date, r.vat]).sort()).toEqual([['2026-11-04', '90.00'], ['2026-11-05', '90.00']]);
    // Plus a walk-in one: only it is read from the document.
    await walkIn(w, '2026-11-06');
    expect(await w.vat()).toBe('270.00');
    expect(await w.books()).toBe('270.00');
  });

  it('a credit note cannot be issued against it (it has no client, and a credit note needs one), so nothing nets', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    const doc = await walkIn(w);
    // Sent with no client, as the document has none. MUT-2842 covers crediting it.
    expect(doc.customerId).toBeNull();
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'CREDIT_NOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'en', originalId: doc.id, lines: line('100.00') }, { ...w.on, ...idem() }));
    const body = (await res.json()) as { error: { code: string; details?: { field?: string } } };
    expect([res.status, body.error.code, body.error.details?.field]).toEqual([422, 'VALIDATION_FAILED', 'customerId']);
    expect(await w.vat()).toBe('90.00');
  });

  it('on a seeded profile, output VAT is the VAT of every 305/320 issued in the period less its credit notes, as the uniform file\'s C100 records carry it', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore() });
    const w = await world(h);
    const invoice = await w.issue({ documentDate: '2026-11-02', lines: line('500.00') });
    await w.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-03', payment: pay('2026-11-03'), lines: line('300.00') });
    await w.issue({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-03', lines: line('700.00') });
    await w.issue({ docType: 'CREDIT_NOTE', documentDate: '2026-11-04', originalId: invoice.id, lines: line('100.00') });
    await walkIn(w, '2026-11-05');
    const res = await h.app.request(`/v1/issuing/uniform-file?from=2026-11-01&to=2026-11-06&lang=en`, { headers: w.on });
    expect(res.status, await res.clone().text()).toBe(200);
    const all = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const bkmvZip = Object.keys(all).find((k) => k.endsWith('/BKMVDATA.zip'))!;
    const c100 = Buffer.from(unzipSync(all[bkmvZip]!)['BKMVDATA.TXT']!).toString('latin1').split('\r\n').filter((l) => l.startsWith('C100'));
    const field = (record: string, id: number) => {
      let start = 0;
      for (const spec of LAYOUTS.C100) {
        if (spec.field === id) return record.slice(start, start + spec.width).trim();
        start += spec.width;
      }
      throw new Error(`no field ${id}`);
    };
    const sign: Record<string, bigint> = { '305': 1n, '320': 1n, '330': -1n };
    const fileVat = c100.reduce((sum, r) => sum + (sign[field(r, 1203)] ?? 0n) * BigInt(field(r, 1222).replace(/^\+/, '')), 0n);
    expect(c100.map((r) => field(r, 1203)).sort()).toEqual(['300', '305', '320', '320', '330']);
    // 90.00 + 54.00 + 90.00 - 18.00 = 216.00
    expect(fileVat).toBe(21600n);
    expect(await w.vat()).toBe('216.00');
    expect(await w.books()).toBe('216.00');
  });
});
