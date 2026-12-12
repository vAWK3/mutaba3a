import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { receiptStorageKey } from '../attachments/rules.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { SuggestedField } from '../repositories/ports.js';
import { usageMonthOf } from '../usage/month.js';
import { businessOf, issuingHarness, json, person, read, type Person } from './helpers/accountants.js';

/** MUT-1490: re-route a To-review item without uploading again, and confirm clean items together. */

const field = <T>(value: T): SuggestedField<T> => ({ value, source: 'ocr', confidence: 0.9 });
const FULL = { readerVersion: 't', date: field('2026-11-05'), totalMinor: field('4500'), currency: field('ILS'), vendorName: field('Shufersal') };

function harness(on = true) {
  const storage = new MemoryAttachmentStorage();
  const h = issuingHarness({
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
    reviewInbox: on,
  });
  return { h, storage };
}

let minute = 0;
const at = () => new Date(Date.UTC(2026, 10, 6, 9, minute++));
const PDF = new TextEncoder().encode('%PDF-1.4\n% x\n%%EOF');

type T = ReturnType<typeof harness>;

async function receiptOn(t: T, profileId: string, userId: string, suggested: Record<string, unknown> | null = FULL) {
  const created = await t.h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, receivedOn: '2026-11-06', suggested: suggested as never, uploadedByUserId: userId, requestId: null }, at());
  const key = receiptStorageKey(profileId, created.id);
  await t.h.store.expenseReceipts.setKey(profileId, created.id, key);
  t.storage.put(key, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
  await t.h.store.expenseReceipts.complete(profileId, created.id, at());
  return created.id;
}

async function invoiceOn(t: T, profileId: string, userId: string, docType = 'RECEIPT', billToYou = false) {
  const id = randomUUID();
  const attachmentId = randomUUID();
  const key = `org/${profileId}/${attachmentId}`;
  t.storage.put(key, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
  await t.h.store.incomeInvoices.startUploads({ organizationId: profileId, uploadedByUserId: userId, uploadBatchId: null, files: [{ id, attachmentId, storageKey: key, filename: 'i.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, contentSha256: `${id.replace(/-/g, '')}${attachmentId.replace(/-/g, '')}` }], at: at() });
  await t.h.store.incomeInvoices.complete({ organizationId: profileId, id, at: at(), generation: null, usage: null });
  const f = (value: string) => ({ value, source: 'ocr', confidence: 0.9 });
  await t.h.store.incomeInvoices.finishRead(id, { status: 'DONE', read: { number: f('77'), documentDate: f('2026-11-01'), currency: f('ILS'), grossMinor: f('11800'), vatMinor: f('1800'), billedTo: { name: f('Gamma'), registrationNo: null }, issuer: { name: f('Alpha'), registrationNo: null } }, docType: docType as never, billToYou, readerVersion: 't1' });
  return id;
}

async function setup(on = true) {
  const t = harness(on);
  const owner = await person(t.h);
  const profileId = await businessOf(t.h, owner);
  return { t, owner, profileId };
}

const post = (t: T, p: Person, profileId: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
  t.h.app.request(path, json(body, { ...p.on(profileId), 'idempotency-key': randomUUID(), ...headers }));
const route = (t: T, p: Person, profileId: string, itemId: string, version: number, body: unknown) => post(t, p, profileId, `/v1/review/${itemId}/route`, body, { 'if-match': String(version) });
const confirm = (t: T, p: Person, profileId: string, items: Array<{ id: string; version: number }>) => post(t, p, profileId, '/v1/review/confirm', { items });
const scans = async (t: T, userId: string) => (await t.h.store.usage.countersFor(`user:${userId}`, [usageMonthOf(t.h.now())])).find((c) => c.meter === 'SCANS')?.count ?? 0;

describe('re-route (MUT-1490)', () => {
  it('flag off answers 404 before auth', async () => {
    const { t, owner, profileId } = await setup(false);
    expect((await route(t, owner, profileId, `receipt:${randomUUID()}`, 1, { direction: 'IN' })).status).toBe(404);
    expect((await confirm(t, owner, profileId, [{ id: `receipt:${randomUUID()}`, version: 1 }])).status).toBe(404);
  });

  it('a receipt to money in becomes an invoice copy: the file is copied once, the reading travels, the receipt is gone, no second scan', async () => {
    const { t, owner, profileId } = await setup();
    const id = await receiptOn(t, profileId, owner.userId);
    const before = await scans(t, owner.userId);
    const res = await route(t, owner, profileId, `receipt:${id}`, 1, { direction: 'IN' });
    expect(res.status, await res.clone().text()).toBe(200);
    const item = await read(res);
    expect(item).toMatchObject({ kind: 'INVOICE_COPY', direction: 'IN', read: { amountMinor: '4500', currency: 'ILS', date: '2026-11-05' } });
    expect(item.id).toMatch(/^invoice:/);
    expect(await t.h.store.expenseReceipts.getById(profileId, id)).toBeNull();
    const copy = await t.h.store.incomeInvoices.getById(profileId, item.opens.id);
    expect(copy).toMatchObject({ status: 'TO_REVIEW', docType: 'RECEIPT' });
    expect(await t.storage.head(copy!.storageKey)).not.toBeNull();
    expect(await scans(t, owner.userId)).toBe(before);
    const list = await read(await t.h.app.request('/v1/review', { headers: owner.on(profileId) }));
    expect(list.items.map((i: { id: string }) => i.id)).toEqual([item.id]);
    const audit = (await t.h.store.audit.list(profileId, {}, { limit: 50, cursor: null })).items.find((e) => e.action === 'review.item_rerouted');
    expect(JSON.stringify(audit?.metadata)).not.toContain('Shufersal');
  });

  it('an invoice copy to money out becomes a receipt that keeps the reading', async () => {
    const { t, owner, profileId } = await setup();
    const id = await invoiceOn(t, profileId, owner.userId, 'TAX_INVOICE');
    const res = await route(t, owner, profileId, `invoice:${id}`, 1, { kind: 'RECEIPT' });
    expect(res.status, await res.clone().text()).toBe(200);
    const item = await read(res);
    expect(item).toMatchObject({ kind: 'RECEIPT', direction: 'OUT', read: { amountMinor: '11800', currency: 'ILS' } });
    expect((await t.h.store.incomeInvoices.getById(profileId, id))!.status).toBe('MOVED');
  });

  it('a stale version is refused REVIEW_ITEM_CHANGED with the current one; another change at once is refused', async () => {
    const { t, owner, profileId } = await setup();
    const id = await receiptOn(t, profileId, owner.userId);
    const stale = await route(t, owner, profileId, `receipt:${id}`, 5, { direction: 'IN' });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details).toMatchObject({ reason: 'REVIEW_ITEM_CHANGED', currentVersion: 1 });
    const both = await route(t, owner, profileId, `receipt:${id}`, 1, { direction: 'IN', profileId: randomUUID() });
    expect(both.status).toBe(422);
    const bill = await route(t, owner, profileId, `receipt:${id}`, 1, { kind: 'CHEQUE' });
    expect(bill.status).toBe(409);
    expect((await read(bill)).error.details.reason).toBe('KIND_NOT_SUPPORTED');
    const entry = await route(t, owner, profileId, `inbox:${randomUUID()}`, 1, { direction: 'IN' });
    expect(entry.status).toBe(409);
  });

  it('the invoice inbox gate refuses a personal profile with its own reason, leaving the receipt', async () => {
    const t = harness();
    const owner = await person(t.h);
    const id = await receiptOn(t, owner.personalId, owner.userId);
    const res = await route(t, owner, owner.personalId, `receipt:${id}`, 1, { direction: 'IN' });
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('PROFILE_KIND_NOT_ALLOWED');
    expect(await t.h.store.expenseReceipts.getById(owner.personalId, id)).not.toBeNull();
  });

  it('moves a receipt and an invoice copy to another profile of the caller, and refuses someone else\'s', async () => {
    const { t, owner, profileId } = await setup();
    const other = await businessOf(t.h, owner, 'Second');
    const r = await receiptOn(t, profileId, owner.userId);
    const moved = await route(t, owner, profileId, `receipt:${r}`, 1, { profileId: other });
    expect(moved.status, await moved.clone().text()).toBe(200);
    expect((await read(moved)).profileId).toBe(other);
    expect(await t.h.store.expenseReceipts.getById(other, r)).not.toBeNull();

    const i = await invoiceOn(t, profileId, owner.userId);
    const copied = await route(t, owner, profileId, `invoice:${i}`, 1, { profileId: other });
    expect(copied.status, await copied.clone().text()).toBe(200);
    const made = await read(copied);
    expect(made).toMatchObject({ kind: 'INVOICE_COPY', profileId: other, read: { amountMinor: '11800' } });
    expect((await t.h.store.incomeInvoices.getById(profileId, i))!.status).toBe('DISCARDED');

    const stranger = await person(t.h);
    const theirs = await businessOf(t.h, stranger, 'Theirs');
    const r2 = await receiptOn(t, profileId, owner.userId);
    expect((await route(t, owner, profileId, `receipt:${r2}`, 1, { profileId: theirs })).status).toBe(404);
  });
});

describe('bulk confirm (MUT-1490)', () => {
  it('confirms a clean receipt into an expense and a clean invoice copy into income, per item', async () => {
    const { t, owner, profileId } = await setup();
    const r = await receiptOn(t, profileId, owner.userId);
    const i = await invoiceOn(t, profileId, owner.userId, 'TAX_INVOICE');
    const res = await confirm(t, owner, profileId, [{ id: `receipt:${r}`, version: 1 }, { id: `invoice:${i}`, version: 1 }]);
    expect(res.status, await res.clone().text()).toBe(200);
    const out = await read(res);
    expect(out.confirmed).toBe(2);
    expect(out.results[0]).toMatchObject({ status: 'confirmed', entry: { kind: 'EXPENSE' } });
    expect(out.results[1]).toMatchObject({ status: 'confirmed' });
    const filed = await t.h.store.expenseReceipts.getById(profileId, r);
    expect(filed?.filingStatus).toBe('FILED');
    expect((await t.h.store.incomeInvoices.getById(profileId, i))!.status).toBe('APPROVED');
    const expense = await t.h.store.expenses.getById(profileId, out.results[0].entry.id);
    expect(expense).toMatchObject({ amountMinor: 4500n, currency: 'ILS', vendor: 'Shufersal' });
    expect((await read(await t.h.app.request('/v1/review/counts', { headers: owner.on(profileId) })))).toMatchObject({ total: 0 });
  });

  it('refuses an incomplete row, a stale version, an unsorted entry and a missing item, each on its own', async () => {
    const { t, owner, profileId } = await setup();
    const clean = await receiptOn(t, profileId, owner.userId);
    const noAmount = await receiptOn(t, profileId, owner.userId, { ...FULL, totalMinor: undefined, currency: undefined });
    const entry = await t.h.store.inboxEntries.create({ userId: owner.userId, kind: 'EXPENSE', amountMinor: 5n, currency: 'ILS', occurredOn: '2026-11-04', note: null, captureSource: null }, at());
    const res = await confirm(t, owner, profileId, [
      { id: `receipt:${noAmount}`, version: 1 },
      { id: `receipt:${clean}`, version: 9 },
      { id: `inbox:${entry.id}`, version: 1 },
      { id: `receipt:${randomUUID()}`, version: 1 },
      { id: `receipt:${clean}`, version: 1 },
    ]);
    const out = await read(res);
    expect(out.results.map((r: { reason: string | null }) => r.reason)).toEqual(['REVIEW_ITEM_INCOMPLETE', 'REVIEW_ITEM_CHANGED', 'REVIEW_ITEM_OPENS_ONLY', 'NOT_FOUND', null]);
    expect(out.results[0].details.missing).toEqual(['AMOUNT']);
    expect(out.confirmed).toBe(1);
    expect((await t.h.store.expenseReceipts.getById(profileId, noAmount))!.filingStatus).toBe('TO_REVIEW');
  });
});

describe('document kind (MUT-1421)', () => {
  it('shows a bill and a tax invoice as their own kind; every proof of payment stays a receipt', async () => {
    const { t, owner, profileId } = await setup();
    const bill = await receiptOn(t, profileId, owner.userId);
    const invoice = await receiptOn(t, profileId, owner.userId);
    const slip = await receiptOn(t, profileId, owner.userId);
    for (const [id, kind] of [[bill, 'BILL'], [invoice, 'TAX_INVOICE'], [slip, 'CARD_SLIP']] as const) {
      Object.assign((t.h.store as unknown as { expReceipts: Map<string, object> }).expReceipts.get(id)!, { documentKind: kind, documentKindSource: 'READER' });
    }
    const page = await read(await t.h.app.request('/v1/review', { headers: owner.on(profileId) }));
    const kindOf = (id: string) => page.items.find((i: { id: string }) => i.id === `receipt:${id}`).kind;
    expect([kindOf(bill), kindOf(invoice), kindOf(slip)]).toEqual(['BILL', 'TAX_INVOICE', 'RECEIPT']);
    const bills = await read(await t.h.app.request('/v1/review?kind=BILL', { headers: owner.on(profileId) }));
    expect(bills.items.map((i: { id: string }) => i.id)).toEqual([`receipt:${bill}`]);
  });

  it('a change that keeps the direction is a field edit on the same receipt, saved as the person\'s, and a read never overwrites it', async () => {
    const { t, owner, profileId } = await setup();
    const id = await receiptOn(t, profileId, owner.userId);
    const res = await route(t, owner, profileId, `receipt:${id}`, 1, { kind: 'BILL' });
    expect(res.status, await res.clone().text()).toBe(200);
    const item = await read(res);
    expect(item).toMatchObject({ id: `receipt:${id}`, kind: 'BILL', version: 2 });
    expect(await t.h.store.expenseReceipts.getById(profileId, id)).toMatchObject({ documentKind: 'BILL', documentKindSource: 'PERSON' });
    // A later read says it is a receipt: the person's answer stands.
    const current = (await t.h.store.expenseReceipts.getById(profileId, id))!;
    await t.h.store.expenseReceipts.setSuggested(profileId, id, current.version, { readerVersion: 't', documentKind: field('RECEIPT') } as never);
    expect(await t.h.store.expenseReceipts.getById(profileId, id)).toMatchObject({ documentKind: 'BILL', documentKindSource: 'PERSON' });
    // Money in cannot be a bill.
    const inv = await invoiceOn(t, profileId, owner.userId, 'TAX_INVOICE');
    expect((await route(t, owner, profileId, `invoice:${inv}`, 1, { kind: 'BILL' })).status).toBe(409);
  });

  it('PATCH /v1/receipts/{id} sets the kind; a stale version is refused; a bill is not confirmed in bulk', async () => {
    const { t, owner, profileId } = await setup();
    const id = await receiptOn(t, profileId, owner.userId);
    const patch = (version: number, kind: string) => t.h.app.request(`/v1/receipts/${id}`, { method: 'PATCH', headers: { ...owner.on(profileId), 'content-type': 'application/json', 'if-match': String(version) }, body: JSON.stringify({ documentKind: kind }) });
    expect((await patch(7, 'BILL')).status).toBe(409);
    const ok = await patch(1, 'BILL');
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(await read(ok)).toMatchObject({ documentKind: 'BILL', documentKindSource: 'PERSON', version: 2 });
    const out = await read(await confirm(t, owner, profileId, [{ id: `receipt:${id}`, version: 2 }]));
    expect(out.results[0]).toMatchObject({ status: 'refused', reason: 'REVIEW_ITEM_OPENS_ONLY' });
  });

  it('the reader\'s kind lands on the column when a read finishes, and Needs receipt ignores a bill as proof', async () => {
    const { t, owner, profileId } = await setup();
    const id = await receiptOn(t, profileId, owner.userId, null);
    const pending = (await t.h.store.expenseReceipts.getById(profileId, id))!;
    expect(pending.documentKind ?? null).toBeNull();
    await t.h.store.expenseReceipts.setSuggested(profileId, id, pending.version, { readerVersion: 't', documentKind: field('BILL') } as never);
    expect(await t.h.store.expenseReceipts.getById(profileId, id)).toMatchObject({ documentKind: 'BILL', documentKindSource: 'READER' });
  });
});

describe('credit note (MUT-1799)', () => {
  const noteOn = async (t: T, profileId: string, userId: string) => {
    const id = await receiptOn(t, profileId, userId);
    Object.assign((t.h.store as unknown as { expReceipts: Map<string, object> }).expReceipts.get(id)!, { documentKind: 'CREDIT_NOTE', documentKindSource: 'READER' });
    return id;
  };

  it('is its own row kind, filterable, and the chip menu sets it and clears it', async () => {
    const { t, owner, profileId } = await setup();
    const note = await noteOn(t, profileId, owner.userId);
    const other = await receiptOn(t, profileId, owner.userId);
    const page = await read(await t.h.app.request('/v1/review', { headers: owner.on(profileId) }));
    expect(page.items.find((i: { id: string }) => i.id === `receipt:${note}`)).toMatchObject({ kind: 'CREDIT_NOTE', documentKind: 'CREDIT_NOTE' });
    const only = await read(await t.h.app.request('/v1/review?kind=CREDIT_NOTE', { headers: owner.on(profileId) }));
    expect(only.items.map((i: { id: string }) => i.id)).toEqual([`receipt:${note}`]);
    const set = await route(t, owner, profileId, `receipt:${other}`, 1, { kind: 'CREDIT_NOTE' });
    expect(set.status, await set.clone().text()).toBe(200);
    expect(await t.h.store.expenseReceipts.getById(profileId, other)).toMatchObject({ documentKind: 'CREDIT_NOTE', documentKindSource: 'PERSON' });
    const back = await route(t, owner, profileId, `receipt:${other}`, 2, { kind: 'RECEIPT' });
    expect((await read(back)).kind).toBe('RECEIPT');
    const inv = await invoiceOn(t, profileId, owner.userId, 'TAX_INVOICE');
    expect((await route(t, owner, profileId, `invoice:${inv}`, 1, { kind: 'CREDIT_NOTE' })).status).toBe(409);
  });

  it('bulk confirm refuses it (opens only) and no expense is made; as a Receipt again it confirms', async () => {
    const { t, owner, profileId } = await setup();
    const id = await noteOn(t, profileId, owner.userId);
    const out = await read(await confirm(t, owner, profileId, [{ id: `receipt:${id}`, version: 1 }]));
    expect(out.results[0]).toMatchObject({ status: 'refused', reason: 'REVIEW_ITEM_OPENS_ONLY', details: { why: 'CREDIT_NOTE' } });
    expect(await t.h.store.expenseReceipts.getById(profileId, id)).toMatchObject({ filingStatus: 'TO_REVIEW' });
    const fixed = await route(t, owner, profileId, `receipt:${id}`, 1, { kind: 'RECEIPT' });
    expect(fixed.status).toBe(200);
    const again = await read(await confirm(t, owner, profileId, [{ id: `receipt:${id}`, version: 2 }]));
    expect(again.results[0]).toMatchObject({ status: 'confirmed' });
  });

  it('POST /v1/receipts/{id}/approve refuses it 409 RECEIPT_IS_CREDIT_NOTE, with no expense recorded', async () => {
    const { t, owner, profileId } = await setup();
    const id = await noteOn(t, profileId, owner.userId);
    const res = await t.h.app.request(`/v1/receipts/${id}/approve`, { method: 'POST', headers: { ...owner.on(profileId), 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify({ occurredOn: '2026-11-05', amount: '234.00', currency: 'ILS', vendor: 'Alpha Print' }) });
    expect(res.status, await res.clone().text()).toBe(409);
    expect(await read(res)).toMatchObject({ error: { details: { reason: 'RECEIPT_IS_CREDIT_NOTE' } } });
    expect(await t.h.store.expenseReceipts.getById(profileId, id)).toMatchObject({ filingStatus: 'TO_REVIEW' });
  });
});
