import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { receiptStorageKey } from '../attachments/rules.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { SuggestedField } from '../repositories/ports.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/** MUT-2547 (ADR-762): Unassigned. The clock is 2026-11-06 09:00 UTC. */

const PDF = new TextEncoder().encode('%PDF-1.4\n% x\n%%EOF');
const f = <V>(value: V): SuggestedField<V> => ({ value, source: 'ocr', confidence: 0.9 });
const READ = { readerVersion: 't', date: f('2026-11-05'), totalMinor: f('4500'), currency: f('ILS'), vendorName: f('Shufersal') };

interface T {
  h: AccountantHarness;
  storage: MemoryAttachmentStorage;
  owner: Person;
  profileId: string;
}

async function setup(over: Parameters<typeof accountantHarness>[0] = {}): Promise<T> {
  const storage = new MemoryAttachmentStorage();
  const h = accountantHarness({
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
    reviewInbox: true,
    invoicingForAll: true,
    listExport: true,
    ...over,
  });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  return { h, storage, owner, profileId: await businessOf(h, owner) };
}

async function receiptOn(t: T, suggested: Record<string, unknown> | null = READ, profileId = t.profileId): Promise<string> {
  const made = await t.h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, receivedOn: '2026-11-06', suggested: suggested as never, uploadedByUserId: t.owner.userId, requestId: null } as never, t.h.now());
  const key = receiptStorageKey(profileId, made.id);
  await t.h.store.expenseReceipts.setKey(profileId, made.id, key);
  t.storage.put(key, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
  await t.h.store.expenseReceipts.complete(profileId, made.id, t.h.now());
  return `receipt:${made.id}`;
}

async function invoiceOn(t: T, over: Record<string, unknown> = {}, docType = 'TAX_INVOICE', billToYou = false): Promise<string> {
  const id = randomUUID();
  const attachmentId = randomUUID();
  const key = `org/${t.profileId}/${attachmentId}`;
  t.storage.put(key, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
  await t.h.store.incomeInvoices.startUploads({ organizationId: t.profileId, uploadedByUserId: t.owner.userId, uploadBatchId: null, files: [{ id, attachmentId, storageKey: key, filename: 'i.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, contentSha256: id.replace(/-/g, '').padEnd(64, '0') }], at: t.h.now() });
  await t.h.store.incomeInvoices.complete({ organizationId: t.profileId, id, at: t.h.now(), generation: null, usage: null });
  const base = { number: f('77'), documentDate: f('2026-11-01'), currency: f('ILS'), grossMinor: f('11800'), vatMinor: f('1800'), billedTo: { name: f('G.F. Trading'), registrationNo: null }, issuer: { name: null, registrationNo: null } };
  await t.h.store.incomeInvoices.finishRead(id, { status: 'DONE', read: { ...base, ...over } as never, docType: docType as never, billToYou, readerVersion: 't' });
  return `invoice:${id}`;
}

async function customer(t: T, name: string, over: Record<string, unknown> = {}): Promise<string> {
  const made = await t.h.store.customers.create({ organizationId: t.profileId, name, email: null, phone: null, notes: null, taxId: null, kind: 'BUSINESS', ...over } as never, t.h.now());
  return made.id;
}

const post = (t: T, who: Person, path: string, body: unknown, profileId = t.profileId) => t.h.app.request(path, json(body, { ...who.on(profileId), ...idem() }));
const get = async (t: T, path: string, who = t.owner, profileId = t.profileId): Promise<Loose> => {
  const res = await t.h.app.request(path, { headers: who.on(profileId) });
  expect(res.status, path).toBe(200);
  return read(res);
};
const versionOf = async (t: T, id: string): Promise<number> => {
  const [kind, uuid] = id.split(':') as [string, string];
  if (kind === 'file') return 1;
  return (kind === 'receipt' ? await t.h.store.expenseReceipts.getById(t.profileId, uuid) : await t.h.store.incomeInvoices.getById(t.profileId, uuid))!.version;
};
const act = async (t: T, verb: string, ids: string[], extra: Loose = {}, perItem: Loose = {}): Promise<Loose> => {
  const items = await Promise.all(ids.map(async (id) => ({ id, version: await versionOf(t, id), ...perItem })));
  const res = await post(t, t.owner, `/v1/unassigned/${verb}`, { items, ...extra });
  expect(res.status).toBe(200);
  return read(res);
};
const dontKnow = async (t: T, ...ids: string[]) => {
  const out = await act(t, 'mark', ids, { unknown: true });
  expect(out.done).toBe(ids.length);
};
const list = (t: T) => get(t, '/v1/unassigned');
const waitingTotal = async (t: T) => (await get(t, '/v1/waiting')).total as number;

describe('MUT-2547: into Unassigned and back', () => {
  it('"I don’t know this one" moves a file out of Waiting for you and To review, and back again', async () => {
    const t = await setup();
    const [receipt, invoice] = [await receiptOn(t), await invoiceOn(t)];
    expect(await waitingTotal(t)).toBe(2);
    expect((await get(t, '/v1/unassigned/count')).total).toBe(0);

    await dontKnow(t, receipt, invoice);
    expect(await waitingTotal(t)).toBe(0);
    expect((await get(t, '/v1/review')).items).toEqual([]);
    expect((await get(t, '/v1/review/counts')).total).toBe(0);
    expect((await get(t, '/v1/unassigned/count')).total).toBe(2);
    const body = await list(t);
    expect(body.total).toBe(2);
    expect(body.items.map((i: Loose) => i.id).sort()).toEqual([receipt, invoice].sort());
    expect(body.items.find((i: Loose) => i.id === receipt)).toMatchObject({ source: 'UPLOAD', filename: 'r.pdf', read: { party: 'Shufersal', amountMinor: '4500', currency: 'ILS', date: '2026-11-05' }, none: 'NO_MATCH', suggestion: null });

    // Every other place that names or counts it agrees
    expect((await get(t, '/v1/receipts/counts')).toReview).toBe(0);
    expect((await get(t, '/v1/receipts')).items.find((i: Loose) => `receipt:${i.id}` === receipt)).toMatchObject({ filingStatus: 'TO_REVIEW', unassigned: true });

    const back = await act(t, 'mark', [receipt], { unknown: false });
    expect((await get(t, '/v1/receipts')).items.find((i: Loose) => `receipt:${i.id}` === receipt)).not.toHaveProperty('unassigned');
    expect(back.results[0]).toMatchObject({ status: 'done', version: await versionOf(t, receipt) });
    expect(await waitingTotal(t)).toBe(1);
  });

  it('a file that changed meanwhile is refused, and the others go on', async () => {
    const t = await setup();
    const [a, b] = [await receiptOn(t), await receiptOn(t)];
    const res = await read(await post(t, t.owner, '/v1/unassigned/mark', { items: [{ id: a, version: 9 }, { id: b, version: await versionOf(t, b) }, { id: `receipt:${randomUUID()}`, version: 1 }], unknown: true }));
    expect(res.results.map((r: Loose) => [r.status, r.reason])).toEqual([['refused', 'CHANGED'], ['done', null], ['refused', 'NOT_FOUND']]);
    expect(res.done).toBe(1);
  });

  it('a file still in Waiting for you can’t be assigned, moved or deleted from here', async () => {
    const t = await setup();
    const id = await receiptOn(t);
    expect((await act(t, 'delete', [id])).results[0]).toMatchObject({ status: 'refused', reason: 'CHANGED' });
    expect((await act(t, 'assign', [id], {}, { to: { kind: 'SUPPLIER', name: 'X' } })).results[0]).toMatchObject({ status: 'refused', reason: 'CHANGED' });
  });
});

describe('MUT-2547: files on nothing', () => {
  async function paper(t: T, over: Loose = {}): Promise<string> {
    const made = await t.h.store.attachments.create({ organizationId: t.profileId, kind: 'OTHER', filename: 'order.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, customerId: null, projectId: null, paymentId: null, invoiceNumber: '12', invoiceDate: '2026-10-01', uploadedByKeyId: null, requestId: null, issuedDocumentId: null, paperKind: 'ORDER', ...over } as never, t.h.now());
    await t.h.store.attachments.setKey(t.profileId, made.id, `org/${t.profileId}/${made.id}`);
    t.storage.put(`org/${t.profileId}/${made.id}`, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
    await t.h.store.attachments.complete(t.profileId, made.id, t.h.now());
    return `file:${made.id}`;
  }

  it('a paper unlinked from its document shows here with no mark, and can go to a customer or be deleted', async () => {
    const t = await setup();
    const who = await customer(t, 'Gulf Feed');
    const [a, b] = [await paper(t), await paper(t)];
    await paper(t, { customerId: who, paperKind: null });
    const body = await list(t);
    expect(body.total).toBe(2);
    expect(body.items[0]).toMatchObject({ opens: { kind: 'FILE' }, read: { number: '12', date: '2026-10-01' }, none: 'NOTHING_READ', can: { customer: true, supplier: false, addNew: false, move: false } });

    expect((await act(t, 'assign', [a], {}, { to: { kind: 'CUSTOMER', id: who } })).results[0]).toMatchObject({ status: 'filed', entry: { kind: 'FILE' } });
    const docs = await t.h.store.attachments.list(t.profileId, { customerId: who }, { limit: 10, cursor: null });
    expect(docs.items.map((d) => `file:${d.id}`)).toContain(a);
    expect((await act(t, 'assign', [b], {}, { to: { kind: 'SUPPLIER', name: 'X' } })).results[0]).toMatchObject({ status: 'refused', reason: 'NOT_ALLOWED' });
    expect((await act(t, 'delete', [b])).done).toBe(1);
    expect((await list(t)).total).toBe(0);
    expect(await t.storage.head(`org/${t.profileId}/${b.slice(5)}`)).toBeNull();
  });
});

describe('MUT-2547: assigning', () => {
  it('to a supplier: recorded as an expense, and the next file with that name suggests them', async () => {
    const t = await setup();
    const first = await receiptOn(t, { ...READ, vendorName: f('S.D. Market 04'), registrationNo: f('514123456'), phone: f('04-6123456') });
    await dontKnow(t, first);
    const supplier = await t.h.store.vendors.resolve({ organizationId: t.profileId, name: 'Shufersal', registrationNo: null, phone: null, email: null } as never, t.h.now());
    const out = await act(t, 'assign', [first], {}, { to: { kind: 'SUPPLIER', id: supplier!.id } });
    expect(out.results[0]).toMatchObject({ status: 'filed', entry: { kind: 'EXPENSE' } });
    const expense = (await t.h.store.expenses.getById(t.profileId, out.results[0].entry.id))!;
    expect(expense).toMatchObject({ vendor: 'Shufersal', vendorId: supplier!.id, amountMinor: 4500n, occurredOn: '2026-11-05' });

    const learned = (await t.h.store.vendors.getById(t.profileId, supplier!.id))!;
    expect(learned).toMatchObject({ canonicalName: 'Shufersal', registrationNo: '514123456', phone: '04-6123456' });
    const [byName, byPhone] = [await receiptOn(t, { ...READ, vendorName: f('s.d. market 04') }), await receiptOn(t, { ...READ, vendorName: f('???'), phone: f('+972 4 612 3456') })];
    await dontKnow(t, byName, byPhone);
    const rows = (await list(t)).items;
    expect(rows.find((r: Loose) => r.id === byName).suggestion).toMatchObject({ kind: 'SUPPLIER', id: supplier!.id, name: 'Shufersal', reason: 'NAME' });
    expect(rows.find((r: Loose) => r.id === byPhone).suggestion).toMatchObject({ id: supplier!.id, reason: 'PHONE' });
  });

  it('many files for one new customer make one customer', async () => {
    const t = await setup();
    const files = [await invoiceOn(t, { number: f('81') }), await invoiceOn(t, { number: f('82') })];
    await dontKnow(t, ...files);
    const out = await act(t, 'assign', files, {}, { to: { kind: 'CUSTOMER', name: 'Gulf Feed', taxNumber: '514999994' } });
    expect(out.results.map((r: Loose) => [r.status, r.reason, r.code])).toEqual([['filed', null, null], ['filed', null, null]]);
    const made = (await t.h.store.customers.list(t.profileId, { status: 'ACTIVE' }, { limit: 50, cursor: null })).items.filter((c) => c.name === 'Gulf Feed');
    expect(made).toHaveLength(1);
  });

  it('never moves another supplier’s tax number onto the one chosen', async () => {
    const t = await setup();
    const owner = await t.h.store.vendors.resolve({ organizationId: t.profileId, name: 'Paz', registrationNo: '514999999', phone: null, email: null } as never, t.h.now());
    const chosen = await t.h.store.vendors.resolve({ organizationId: t.profileId, name: 'Delek', registrationNo: null, phone: null, email: null } as never, t.h.now());
    const id = await receiptOn(t, { ...READ, vendorName: f('???'), registrationNo: f('514999999') });
    await dontKnow(t, id);
    const out = await act(t, 'assign', [id], {}, { to: { kind: 'SUPPLIER', id: chosen!.id } });
    expect((await t.h.store.expenses.getById(t.profileId, out.results[0].entry.id))!.vendorId).toBe(chosen!.id);
    expect((await t.h.store.vendors.getById(t.profileId, chosen!.id))!.registrationNo).toBeNull();
    expect((await t.h.store.vendors.getById(t.profileId, owner!.id))!.registrationNo).toBe('514999999');
  });

  it('to a new supplier with what was typed', async () => {
    const t = await setup();
    const id = await receiptOn(t, { ...READ, vendorName: undefined });
    await dontKnow(t, id);
    const out = await act(t, 'assign', [id], {}, { to: { kind: 'SUPPLIER', name: 'Nour Books', taxNumber: '514123456', phone: '052-1234567' } });
    expect(out.results[0].status).toBe('filed');
    expect(await t.h.store.vendors.findByRegistration(t.profileId, '514123456')).toMatchObject({ canonicalName: 'Nour Books', phone: '052-1234567' });
  });

  it('with something unread, or a bill, it goes back to Waiting for you with its supplier', async () => {
    const t = await setup();
    const [noTotal, bill] = [await receiptOn(t, { ...READ, totalMinor: undefined, vendorName: undefined }), await receiptOn(t)];
    const billId = bill.slice(8);
    await t.h.store.expenseReceipts.setDocumentKind(t.profileId, billId, await versionOf(t, bill), 'BILL');
    await dontKnow(t, noTotal, bill);
    const out = await act(t, 'assign', [noTotal, bill], {}, { to: { kind: 'SUPPLIER', name: 'Nour Books' } });
    expect(out.results.map((r: Loose) => [r.status, r.missing])).toEqual([['waiting', ['AMOUNT']], ['waiting', []]]);
    expect((await list(t)).total).toBe(0);
    const review = (await get(t, '/v1/review')).items;
    expect(review.map((i: Loose) => i.read.party)).toEqual(['Nour Books', 'Nour Books']);
    expect((await t.h.store.expenses.list(t.profileId, {}, { limit: 10, cursor: null } as never)).items).toEqual([]);
  });

  it('an invoice copy to a customer is income, and what it said is remembered for them', async () => {
    const t = await setup();
    const who = await customer(t, 'Gulf Feed Company');
    const first = await invoiceOn(t);
    await dontKnow(t, first);
    expect((await list(t)).items[0]).toMatchObject({ suggestion: null, none: 'NO_MATCH' });
    const out = await act(t, 'assign', [first], {}, { to: { kind: 'CUSTOMER', id: who } });
    expect(out.results[0]).toMatchObject({ status: 'filed', entry: { kind: 'OWED' } });
    expect((await t.h.store.receivables.getById(t.profileId, out.results[0].entry.id))!.customerId).toBe(who);

    const next = await invoiceOn(t, { number: f('78') });
    await dontKnow(t, next);
    expect((await list(t)).items[0].suggestion).toMatchObject({ kind: 'CUSTOMER', id: who, reason: 'ASSIGNED_BEFORE', count: 1 });
  });

  it('a receipt that is a customer’s becomes money in; without a number it waits in review with the customer filled in', async () => {
    const t = await setup();
    const who = await customer(t, 'Gulf Feed', { taxId: '514123455' });
    const [whole, noNumber] = [await receiptOn(t, { ...READ, documentNumber: f('901') }), await receiptOn(t)];
    await dontKnow(t, whole, noNumber);
    const out = await act(t, 'assign', [whole, noNumber], {}, { to: { kind: 'CUSTOMER', id: who } });
    expect(out.results[0]).toMatchObject({ status: 'filed', entry: { kind: 'OWED' } });
    const owed = (await t.h.store.receivables.getById(t.profileId, out.results[0].entry.id))!;
    expect(owed).toMatchObject({ customerId: who, grossMinor: 4500n, status: 'SETTLED' });
    expect(out.results[1]).toMatchObject({ status: 'waiting', missing: ['NUMBER'] });
    expect((await list(t)).total).toBe(0);
    expect((await get(t, '/v1/review')).items).toMatchObject([{ kind: 'INVOICE_COPY', read: { party: 'Gulf Feed' } }]);
  });

  it('a closed month refuses, says why, and the file stays', async () => {
    const t = await setup();
    const [july, now] = [await receiptOn(t, { ...READ, date: f('2026-07-05') }), await receiptOn(t)];
    await dontKnow(t, july, now);
    expect(await t.h.store.organizations.closeMonth(t.profileId, '2026-07', null, t.h.now(), { actorId: t.owner.userId, requestId: null } as never)).toMatchObject({ kind: expect.stringMatching(/closed|ok|updated/) });
    const out = await act(t, 'assign', [july, now], {}, { to: { kind: 'SUPPLIER', name: 'Shufersal' } });
    expect(out.results.map((r: Loose) => r.status)).toEqual(['refused', 'filed']);
    expect(out.results[0]).toMatchObject({ reason: 'REFUSED', code: 'PERIOD_CLOSED' });
    expect((await list(t)).items.map((i: Loose) => i.id)).toEqual([july]);
  });
});

describe('MUT-2547: moving and deleting', () => {
  it('moves to another business of the person’s, where it waits for them', async () => {
    const t = await setup();
    const other = await businessOf(t.h, t.owner);
    const [receipt, invoice] = [await receiptOn(t), await invoiceOn(t)];
    await dontKnow(t, receipt, invoice);
    expect((await list(t)).profiles).toContainEqual(expect.objectContaining({ id: other, takesInvoices: true }));
    const out = await act(t, 'move', [receipt, invoice], { profileId: other });
    expect(out.done).toBe(2);
    expect((await list(t)).total).toBe(0);
    expect((await get(t, '/v1/review/counts', t.owner, other)).total).toBe(2);
    expect((await get(t, '/v1/unassigned/count', t.owner, other)).total).toBe(0);
  });

  it('a profile the person isn’t in is not found, and nothing moves', async () => {
    const t = await setup();
    const stranger = await person(t.h);
    const theirs = await businessOf(t.h, stranger);
    const id = await receiptOn(t);
    await dontKnow(t, id);
    expect((await act(t, 'move', [id], { profileId: theirs })).results[0]).toMatchObject({ status: 'refused', reason: 'REFUSED', code: 'PROFILE_NOT_FOUND' });
    expect((await list(t)).total).toBe(1);
  });

  it('suggests the other business where this person files the supplier', async () => {
    const t = await setup();
    const other = await businessOf(t.h, t.owner);
    expect((await post(t, t.owner, '/v1/expenses', { amount: '45.00', currency: 'ILS', occurredOn: '2026-11-02', vendor: 'Netflix' }, other)).status).toBe(201);
    const id = await receiptOn(t, { ...READ, vendorName: f('NETFLIX') });
    await dontKnow(t, id);
    expect((await list(t)).items[0].suggestion).toMatchObject({ kind: 'BUSINESS', id: other, reason: 'FILED_THERE' });
  });

  it('deletes a receipt with its file and discards an invoice copy', async () => {
    const t = await setup();
    const [receipt, invoice] = [await receiptOn(t), await invoiceOn(t)];
    await dontKnow(t, receipt, invoice);
    expect((await act(t, 'delete', [receipt, invoice])).done).toBe(2);
    expect(await t.h.store.expenseReceipts.getById(t.profileId, receipt.slice(8))).toBeNull();
    expect((await t.h.store.incomeInvoices.getById(t.profileId, invoice.slice(8)))!.status).toBe('DISCARDED');
  });

  it('a receipt taken off its expense later waits again, it is not unassigned', async () => {
    const t = await setup();
    const id = await receiptOn(t);
    await dontKnow(t, id);
    await act(t, 'assign', [id], {}, { to: { kind: 'SUPPLIER', name: 'Shufersal' } });
    const res = await t.h.app.request(`/v1/receipts/${id.slice(8)}/refile`, json({ expenseId: null }, t.owner.on(t.profileId)));
    expect(res.status).toBe(200);
    expect((await get(t, '/v1/unassigned/count')).total).toBe(0);
    expect((await get(t, '/v1/review/counts')).total).toBe(1);
  });
});

describe('MUT-2547: who sees it', () => {
  it('a bookkeeper has the receipts without the invoice copies; a submitter, an accountant and a stranger have nothing', async () => {
    const t = await setup();
    await dontKnow(t, await receiptOn(t), await invoiceOn(t));
    const member = async (role: 'BOOKKEEPER' | 'SUBMITTER') => {
      const who = await person(t.h);
      await t.h.store.memberships.grant(who.userId, t.profileId, t.h.now());
      await reroleMember(t.h.store, who.userId, t.profileId, role);
      return who;
    };
    const keeper = await get(t, '/v1/unassigned', await member('BOOKKEEPER'));
    expect(keeper.items.map((i: Loose) => i.opens.kind)).toEqual(['RECEIPT']);
    expect(keeper.items[0].can).toMatchObject({ customer: false, supplier: true });
    const status = async (who: Person) => (await t.h.app.request('/v1/unassigned', { headers: who.on(t.profileId) })).status;
    expect(await status(await member('SUBMITTER'))).toBe(403);
    expect(await status(await person(t.h))).toBe(404);
    expect((await t.h.app.request('/v1/unassigned')).status).toBe(401);
  });

  it('a submitter’s count of their own receipts to review is not lowered by the files others don’t know', async () => {
    const t = await setup();
    await dontKnow(t, await receiptOn(t), await receiptOn(t));
    const submitter = await person(t.h);
    await t.h.store.memberships.grant(submitter.userId, t.profileId, t.h.now());
    await reroleMember(t.h.store, submitter.userId, t.profileId, 'SUBMITTER');
    const own = await t.h.store.expenseReceipts.create({ organizationId: t.profileId, expenseId: null, filename: 'mine.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, receivedOn: null, uploadedByUserId: submitter.userId, requestId: null } as never, t.h.now());
    await t.h.store.expenseReceipts.setKey(t.profileId, own.id, receiptStorageKey(t.profileId, own.id));
    await t.h.store.expenseReceipts.complete(t.profileId, own.id, t.h.now());
    expect((await get(t, '/v1/review/counts', submitter)).total).toBe(1);
  });

  it('is off where To review is off', async () => {
    const t = await setup({ reviewInbox: false });
    expect((await t.h.app.request('/v1/unassigned', { headers: t.owner.on(t.profileId) })).status).toBe(404);
  });
});

describe('MUT-2547 (AC7): nothing here counts until it is assigned', () => {
  /** Every figure and file list the books are read from, for the month the files are dated in. */
  async function books(t: T, accountant: Person): Promise<Loose> {
    const on = async (who: Person, path: string) => {
      const res = await t.h.app.request(path, { headers: who.on(t.profileId) });
      expect(res.status, path).toBe(200);
      return read(res);
    };
    const csv = async (name: string) => {
      const started = await t.h.app.request('/v1/list-exports', json({ list: name, format: 'csv', language: 'en', filters: {} }, t.owner.on(t.profileId)));
      expect(started.status).toBe(200);
      return (await t.h.app.request('/v1/list-exports/stream', json({ ticket: (await read(started)).ticket }))).text();
    };
    const month = 'from=2026-11-01&to=2026-11-30';
    return {
      income: [await on(t.owner, '/v1/payments?limit=50'), await on(t.owner, '/v1/receivables?limit=50')],
      expenses: await on(t.owner, '/v1/expenses?limit=50'),
      vat: await on(t.owner, `/v1/summaries/vat?${month}`),
      reports: [await on(t.owner, `/v1/summaries/activity?${month}`), await on(t.owner, `/v1/summaries/books?${month}`), await on(t.owner, `/v1/summaries/period?${month}`)],
      exports: [await csv('income'), await csv('expenses')],
      accountant: [await on(accountant, '/v1/expenses?limit=50'), await on(accountant, '/v1/receivables?limit=50'), await on(accountant, `/v1/summaries/vat?${month}`), await on(accountant, '/v1/receipts?limit=50'), await on(accountant, '/v1/receipts/counts')],
    };
  }

  it('Income, Expenses, VAT, reports, exports and the accountant’s view are the same with it as without; assigning changes them', async () => {
    const t = await setup();
    const accountant = await shared(t.h, t.owner, t.profileId);
    const empty = await books(t, accountant);
    const [receipt, invoice] = [await receiptOn(t), await invoiceOn(t)];
    await dontKnow(t, receipt, invoice);
    const held = await books(t, accountant);
    for (const part of Object.keys(empty)) expect(held[part], part).toEqual(empty[part]);
    expect((await t.h.app.request('/v1/unassigned', { headers: accountant.on(t.profileId) })).status).toBe(403);

    const who = await customer(t, 'Gulf Feed');
    await act(t, 'assign', [receipt], {}, { to: { kind: 'SUPPLIER', name: 'Shufersal' } });
    await act(t, 'assign', [invoice], {}, { to: { kind: 'CUSTOMER', id: who } });
    const after = await books(t, accountant);
    for (const part of Object.keys(empty)) expect(after[part], part).not.toEqual(empty[part]);
  });
});
