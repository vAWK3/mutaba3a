import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import type { SuggestedField } from '../repositories/ports.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { receiptGaps, invoiceGaps } from '../review/gaps.js';
import { sourceCursorOf } from '../review/cursor.js';
import { businessOf, issuingHarness, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/** MUT-1489: To review, one read model over every intake source (list, count, scope, flag, paging). */

const field = <T>(value: T): SuggestedField<T> => ({ value, source: 'ocr', confidence: 0.9 });

function harness(options: { on?: boolean } = {}) {
  return issuingHarness({
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
    reviewInbox: options.on ?? true,
  });
}

let minute = 0;
const at = () => new Date(Date.UTC(2026, 10, 6, 9, minute++));

/** A READY To-review receipt, as the library holds one. */
async function receiptOn(h: AccountantHarness, profileId: string, userId: string, suggested: Record<string, unknown> | null) {
  const created = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-11-06', suggested: suggested as never, uploadedByUserId: userId, requestId: null }, at());
  await h.store.expenseReceipts.complete(profileId, created.id, at());
  return created.id;
}

/** An invoice copy To review that the reader has read as `docType`. */
async function invoiceOn(h: AccountantHarness, profileId: string, userId: string, docType: 'TAX_INVOICE' | 'RECEIPT') {
  const id = randomUUID();
  const attachmentId = randomUUID();
  await h.store.incomeInvoices.startUploads({ organizationId: profileId, uploadedByUserId: userId, uploadBatchId: null, files: [{ id, attachmentId, storageKey: `k/${id}`, filename: 'i.pdf', mimeType: 'application/pdf', sizeBytes: 10, contentSha256: id.replace(/-/g, '') + id.replace(/-/g, '').slice(0, 32) }], at: at() });
  await h.store.incomeInvoices.complete({ organizationId: profileId, id, at: at(), generation: null, usage: null });
  await h.store.incomeInvoices.finishRead(id, { status: 'DONE', read: { number: { value: '77', source: 'ocr', confidence: 0.9 }, documentDate: { value: '2026-11-01', source: 'ocr', confidence: 0.9 }, currency: { value: 'ILS', source: 'ocr', confidence: 0.9 }, grossMinor: { value: '11800', source: 'ocr', confidence: 0.9 }, vatMinor: { value: '1800', source: 'ocr', confidence: 0.9 } }, docType, billToYou: false, readerVersion: 't1' });
  return id;
}

const get = (h: AccountantHarness, p: Person, profileId: string, path: string) => h.app.request(path, { headers: p.on(profileId) });

async function setup(options: { on?: boolean } = {}) {
  const h = harness(options);
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  return { h, owner, profileId };
}

describe('To review: the flag and the gates', () => {
  it('REVIEW_INBOX off answers 404 before auth, on answers 401 to a stranger', async () => {
    const off = harness({ on: false });
    expect((await off.app.request('/v1/review')).status).toBe(404);
    expect((await off.app.request('/v1/review/counts')).status).toBe(404);
    const on = harness();
    expect((await on.app.request('/v1/review')).status).toBe(401);
  });

  it('/v1/me names review_inbox only while the flag is on', async () => {
    const t = await setup();
    expect((await read(await t.h.app.request('/v1/me', { headers: t.owner.auth }))).user.features).toContain('review_inbox');
    const off = await setup({ on: false });
    expect((await read(await off.h.app.request('/v1/me', { headers: off.owner.auth }))).user.features).not.toContain('review_inbox');
  });
});

describe('To review: one list, one count', () => {
  it('merges receipts, invoice copies and the caller\'s own entries newest first; counts match the list', async () => {
    const { h, owner, profileId } = await setup();
    const r1 = await receiptOn(h, profileId, owner.userId, { readerVersion: 't', date: field('2026-11-05'), totalMinor: field('4500'), currency: field('ILS'), vendorName: field('Shufersal') });
    const i1 = await invoiceOn(h, profileId, owner.userId, 'TAX_INVOICE');
    const r2 = await receiptOn(h, profileId, owner.userId, { readerVersion: 't', totalMinor: field('900'), currency: field('ILS') });
    const e1 = await h.store.inboxEntries.create({ userId: owner.userId, kind: 'EXPENSE', amountMinor: 1200n, currency: 'ILS', occurredOn: '2026-11-04', note: null, captureSource: null }, at());

    const page = await read(await get(h, owner, profileId, '/v1/review'));
    expect(page.items.map((i: { id: string }) => i.id)).toEqual([`inbox:${e1.id}`, `receipt:${r2}`, `invoice:${i1}`, `receipt:${r1}`]);
    expect(page.nextCursor).toBeNull();
    const byId = Object.fromEntries(page.items.map((i: { id: string }) => [i.id, i]));
    expect(byId[`receipt:${r1}`]).toMatchObject({ kind: 'RECEIPT', direction: 'OUT', missing: [], read: { party: 'Shufersal', amountMinor: '4500', currency: 'ILS', date: '2026-11-05' }, opens: { kind: 'RECEIPT', id: r1 } });
    expect(byId[`receipt:${r2}`].missing).toEqual(['DATE', 'PARTY']);
    expect(byId[`invoice:${i1}`]).toMatchObject({ kind: 'INVOICE_COPY', direction: 'IN', source: 'POS' });
    expect(byId[`inbox:${e1.id}`]).toMatchObject({ kind: 'ENTRY', direction: 'OUT', profileId: null, missing: ['PROFILE'], source: 'CAPTURE' });

    expect(await read(await get(h, owner, profileId, '/v1/review/counts'))).toEqual({ total: 4, unknownDirection: 0, byDirection: { IN: 1, OUT: 3 }, fromAgent: 0 });
  });

  it('pages interleaved sources without a gap or a repeat, even when rows share an instant', async () => {
    const { h, owner, profileId } = await setup();
    const sameInstant = new Date(Date.UTC(2026, 10, 7, 8, 0));
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      ids.push(`receipt:${await receiptOn(h, profileId, owner.userId, { readerVersion: 't', date: field('2026-11-05'), totalMinor: field('100'), currency: field('ILS'), vendorName: field('V') })}`);
      ids.push(`inbox:${(await h.store.inboxEntries.create({ userId: owner.userId, kind: 'INCOME', amountMinor: 5n, currency: 'ILS', occurredOn: '2026-11-04', note: null, captureSource: 'mcp' }, at())).id}`);
    }
    // Two receipts and two entries made at one instant (the tie the cursor must order by id).
    for (let i = 0; i < 2; i++) {
      const created = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 't.jpg', mimeType: 'image/jpeg', sizeBytes: 1, receivedOn: '2026-11-07', uploadedByUserId: owner.userId, requestId: null }, sameInstant);
      await h.store.expenseReceipts.complete(profileId, created.id, sameInstant);
      ids.push(`receipt:${created.id}`);
      ids.push(`inbox:${(await h.store.inboxEntries.create({ userId: owner.userId, kind: 'EXPENSE', amountMinor: 5n, currency: 'ILS', occurredOn: '2026-11-04', note: null, captureSource: null }, sameInstant)).id}`);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 20; guard++) {
      const page = await read(await get(h, owner, profileId, `/v1/review?limit=3${cursor ? `&cursor=${cursor}` : ''}`));
      seen.push(...page.items.map((i: { id: string }) => i.id));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toHaveLength(ids.length);
    expect(new Set(seen).size).toBe(ids.length);
    expect([...seen].sort()).toEqual([...ids].sort());
    expect(await read(await get(h, owner, profileId, '/v1/review/counts'))).toMatchObject({ total: ids.length });
  });

  it('direction and kind filters; UNKNOWN lists the rows that lack their direction', async () => {
    const { h, owner, profileId } = await setup();
    await receiptOn(h, profileId, owner.userId, { readerVersion: 't', date: field('2026-11-05'), totalMinor: field('100'), currency: field('ILS'), vendorName: field('V') });
    await invoiceOn(h, profileId, owner.userId, 'RECEIPT');
    await h.store.inboxEntries.create({ userId: owner.userId, kind: 'INCOME', amountMinor: 5n, currency: 'ILS', occurredOn: '2026-11-04', note: null, captureSource: null }, at());
    const kinds = async (q: string) => (await read(await get(h, owner, profileId, `/v1/review?${q}`))).items.map((i: { kind: string }) => i.kind).sort();
    expect(await kinds('direction=OUT')).toEqual(['RECEIPT']);
    expect(await kinds('direction=IN')).toEqual(['ENTRY', 'INVOICE_COPY']);
    expect(await kinds('direction=UNKNOWN')).toEqual([]);
    expect(await kinds('kind=INVOICE_COPY')).toEqual(['INVOICE_COPY']);
    expect(await kinds('kind=CHEQUE')).toEqual([]);
  });

  it('local mode: with no source open the list is empty and the counts are zero', async () => {
    const { h, owner, profileId } = await setup();
    await receiptOn(h, profileId, owner.userId, null);
    // A deployment with nothing open (the portal's local app): same routes, every source closed.
    const closed = issuingHarness({ store: h.store as MemoryLedgerStore, reviewInbox: true });
    const p = await read(await closed.app.request('/v1/review', { headers: owner.on(profileId) }));
    expect(p.items).toEqual([]);
    expect(await read(await closed.app.request('/v1/review/counts', { headers: owner.on(profileId) }))).toEqual({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 }, fromAgent: 0 });
  });
});

describe('To review: whose rows', () => {
  it('a person\'s unsorted entries are theirs alone: a second person never sees them', async () => {
    const { h, owner, profileId } = await setup();
    await h.store.inboxEntries.create({ userId: owner.userId, kind: 'EXPENSE', amountMinor: 5n, currency: 'ILS', occurredOn: '2026-11-04', note: null, captureSource: null }, at());
    const other = await person(h);
    const otherProfile = await businessOf(h, other, 'Other');
    expect((await read(await get(h, other, otherProfile, '/v1/review'))).items).toEqual([]);
    expect((await read(await get(h, owner, profileId, '/v1/review'))).items).toHaveLength(1);
    // And a profile the second person does not belong to is not theirs to read.
    expect((await get(h, other, profileId, '/v1/review')).status).toBeGreaterThanOrEqual(400);
  });
});

describe('To review: gaps are what the approvals refuse (table)', () => {
  const read = (over: Record<string, unknown>) => ({ readerVersion: 't', date: field('2026-11-05'), totalMinor: field('100'), currency: field('ILS'), vendorName: field('V'), ...over });
  it.each([
    ['complete', read({}), []],
    ['no total', read({ totalMinor: undefined }), ['AMOUNT']],
    ['no currency', read({ currency: undefined }), ['AMOUNT']],
    ['no date', read({ date: undefined }), ['DATE']],
    ['no vendor', read({ vendorName: undefined }), ['PARTY']],
    ['nothing read', null, ['AMOUNT', 'DATE', 'PARTY']],
  ])('receipt %s', (_name, suggested, expected) => {
    expect(receiptGaps({ suggested: suggested as never })).toEqual(expected);
  });

  it('a receipt with missing = [] approves, one with AMOUNT or DATE is refused by the same approve', async () => {
    const { h, owner, profileId } = await setup();
    const clean = await receiptOn(h, profileId, owner.userId, read({}));
    const noAmount = await receiptOn(h, profileId, owner.userId, read({ totalMinor: undefined, currency: undefined }));
    const body = { occurredOn: '2026-11-05', amount: '1.00', currency: 'ILS', vendor: 'V' };
    const approve = (id: string, b: Record<string, unknown>) => h.app.request(`/v1/receipts/${id}/approve`, { method: 'POST', headers: { ...owner.on(profileId), 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify(b) });
    expect((await approve(clean, body)).status).toBe(201);
    const withoutAmount = { occurredOn: body.occurredOn, vendor: body.vendor };
    expect((await approve(noAmount, withoutAmount)).status).toBe(422);
  });

  it('an invoice copy: type, amount, date, number and (for a named client) party', () => {
    const base = { docType: 'TAX_INVOICE' as const, edited: null, read: { number: field('7'), documentDate: field('2026-11-01'), currency: field('ILS'), grossMinor: field('100'), vatMinor: field('15'), billedTo: { name: field('Gamma'), registrationNo: field('51') } } };
    expect(invoiceGaps(base as never)).toEqual([]);
    expect(invoiceGaps({ ...base, docType: null } as never)).toContain('DIRECTION');
    expect(invoiceGaps({ ...base, read: { ...base.read, vatMinor: undefined } } as never)).toEqual(['AMOUNT']);
    expect(invoiceGaps({ ...base, read: { ...base.read, number: undefined } } as never)).toEqual(['NUMBER']);
    expect(invoiceGaps({ ...base, read: { ...base.read, billedTo: undefined } } as never)).toEqual(['PARTY']);
  });
});

describe('To review: the per-source cursor', () => {
  const cursor = { arrivedAt: new Date('2026-11-06T09:00:00Z'), id: 'invoice:0a000000-0000-4000-8000-000000000000' };
  it('continues the cursor\'s own source after its uuid, takes all ties from a later-sorting prefix and none from an earlier one', () => {
    expect(sourceCursorOf(cursor, 'invoice')).toEqual({ createdAt: cursor.arrivedAt, id: '0a000000-0000-4000-8000-000000000000' });
    expect(sourceCursorOf(cursor, 'inbox')?.id).toBe('ffffffff-ffff-ffff-ffff-ffffffffffff');
    expect(sourceCursorOf(cursor, 'receipt')?.id).toBe('00000000-0000-0000-0000-000000000000');
    expect(sourceCursorOf(null, 'receipt')).toBeNull();
  });
});
