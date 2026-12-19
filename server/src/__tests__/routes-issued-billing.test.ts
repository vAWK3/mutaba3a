import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2069 (epic MUT-2025, layout C): `GET /v1/issued-documents?billing=true` lists each amount once, by the document
 * that stands for it, and names the receipts that paid it (`paidBy`). Today is 2026-11-06 in this harness.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const line = (amount: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: amount }];
const paid = { method: 'BANK', receivedOn: '2026-11-05' };

async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })))) as { id: string };
  const other = (await read(await h.app.request('/v1/customers', json({ name: 'Galil Services' }, { ...on, ...idem() })))) as { id: string };
  const issue = async (over: Record<string, unknown> = {}) => {
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: line('1000.00'), ...over }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string; docType: string; number: number; receivableId: string | null };
  };
  return { owner, profileId, on, customer, other, issue };
}
type World = Awaited<ReturnType<typeof world>>;
interface Row {
  id: string;
  docType: string;
  settlement: string | null;
  paidBy?: Array<{ id: string; docType: string; number: number; displayNumber: string }>;
}

const harness = () => issuingHarness({ store: new MemoryLedgerStore() });
const list = async (h: AccountantHarness, w: World, query: string) => (await read(await h.app.request(`/v1/issued-documents?${query}`, { headers: w.on }))).items as Row[];
const ids = (rows: Row[]) => rows.map((r) => r.id).sort();

/** One of each case: a tax invoice paid in part by a receipt on it, an open one credited in part, a request settled by a 320, a cancelled request, a 320 and a receipt of their own. */
async function fixtures(h: AccountantHarness, w: World) {
  const invoice = await w.issue();
  const receipt = await w.issue({ docType: 'RECEIPT', appliesToDocumentId: invoice.id, payment: paid, lines: line('500.00') });
  const credited = await w.issue();
  const credit = await w.issue({ docType: 'CREDIT_NOTE', originalId: credited.id, lines: line('100.00') });
  const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
  const settles = await w.issue({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: request.id, payment: paid });
  const dropped = await w.issue({ docType: 'PAYMENT_REQUEST', customerId: w.other.id });
  expect((await h.app.request(`/v1/issued-documents/${dropped.id}/cancel`, json({ reason: 'duplicate' }, { ...w.on, ...idem() }))).status).toBe(200);
  const own = await w.issue({ docType: 'TAX_INVOICE_RECEIPT', customerId: w.other.id, payment: paid, lines: line('200.00') });
  const loose = await w.issue({ docType: 'RECEIPT', customerId: null, skipCustomer: true, customer: { name: 'Walk-in' }, payment: paid, lines: line('50.00') });
  return { invoice, receipt, credited, credit, request, settles, dropped, own, loose };
}

describe('GET /v1/issued-documents?billing=true (MUT-2069)', () => {
  it('AC1: only the documents that stand for an amount; without the param the list is unchanged', async () => {
    const h = harness();
    const w = await world(h);
    const f = await fixtures(h, w);
    expect(ids(await list(h, w, 'billing=true'))).toEqual(ids([f.invoice, f.credited, f.request, f.own, f.loose] as unknown as Row[]));
    expect(ids(await list(h, w, ''))).toEqual(ids(Object.values(f) as unknown as Row[]));
    for (const row of await list(h, w, '')) expect(row).not.toHaveProperty('paidBy');
  });

  it('AC2: paidBy names the receipts that paid each row, oldest first, with their display numbers; [] when none', async () => {
    const h = harness();
    const w = await world(h);
    const f = await fixtures(h, w);
    const second = await w.issue({ docType: 'RECEIPT', appliesToDocumentId: f.invoice.id, payment: { method: 'BANK', receivedOn: '2026-11-06' }, documentDate: '2026-11-06', lines: line('100.00') });
    const rows = new Map((await list(h, w, 'billing=true')).map((r) => [r.id, r]));
    expect(rows.get(f.invoice.id)!.paidBy).toEqual([
      { id: f.receipt.id, docType: 'RECEIPT', number: f.receipt.number, displayNumber: String(f.receipt.number) },
      { id: second.id, docType: 'RECEIPT', number: second.number, displayNumber: String(second.number) },
    ]);
    expect(rows.get(f.request.id)!.paidBy).toEqual([{ id: f.settles.id, docType: 'TAX_INVOICE_RECEIPT', number: f.settles.number, displayNumber: String(f.settles.number) }]);
    expect(rows.get(f.credited.id)!.paidBy).toEqual([]);
    expect(rows.get(f.own.id)!.paidBy).toEqual([]);
    expect(rows.get(f.loose.id)!.paidBy).toEqual([]);
  });

  it('AC3: state filters and counts keep their meaning over the billing set', async () => {
    const h = harness();
    const w = await world(h);
    const f = await fixtures(h, w);
    expect(ids(await list(h, w, 'billing=true&state=unpaid'))).toEqual(ids([f.invoice, f.credited] as unknown as Row[]));
    expect(ids(await list(h, w, 'billing=true&state=paid'))).toEqual(ids([f.request, f.own, f.loose] as unknown as Row[]));
    expect(await list(h, w, 'billing=true&state=cancelled')).toEqual([]);
    const counts = await read(await h.app.request('/v1/issued-documents/counts?billing=true', { headers: w.on }));
    expect(counts).toMatchObject({ all: 5, unpaid: 2, paid: 3, cancelled: 0 });
    expect(await read(await h.app.request('/v1/issued-documents?billing=true&count=only', { headers: w.on }))).toMatchObject({ count: 5 });
    // Without billing every document still counts.
    expect(await read(await h.app.request('/v1/issued-documents/counts', { headers: w.on }))).toMatchObject({ all: 9 });
  });

  it('AC4: a row’s settlement agrees with its Owed’s backing', async () => {
    const h = harness();
    const w = await world(h);
    const f = await fixtures(h, w);
    const rows = new Map((await list(h, w, 'billing=true')).map((r) => [r.id, r]));
    expect(rows.get(f.invoice.id)!.settlement).toBe('PARTLY_PAID');
    const owed = await read(await h.app.request(`/v1/receivables/${f.invoice.receivableId}`, { headers: w.on }));
    expect(owed.backing.state).toBe('PARTLY_COLLECTED');
    // The request covered by its 320 reads PAID, its Owed COLLECTED, and the 320 is not a row of its own.
    expect(rows.get(f.request.id)!.settlement).toBe('PAID');
    expect(rows.has(f.settles.id)).toBe(false);
    const requested = await read(await h.app.request(`/v1/receivables/${f.request.receivableId}`, { headers: w.on }));
    expect(requested.backing.state).toBe('COLLECTED');
  });

  it('rejects a billing value other than true', async () => {
    const h = harness();
    const w = await world(h);
    expect((await h.app.request('/v1/issued-documents?billing=false', { headers: w.on })).status).toBe(422);
  });
});
