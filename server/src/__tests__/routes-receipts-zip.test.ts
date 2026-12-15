import { describe, expect, it, vi } from 'vitest';
import { LOCKED_OPEN_ENDPOINTS } from '../billing/gate.js';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { ADMIN, businessOf, json, person, read, shared, type Loose, type Person } from './helpers/accountants.js';
import { download, downloadHarness, expenseOn, indexOf, mintRequest, streamRequest, zipOf, type DownloadHarness } from './helpers/period-downloads.js';
import { idem } from './helpers/accountants.js';
import { scanAll } from '../attachments/__tests__/scan-support.js';

/**
 * MUT-1336 (ADR-248 addendum): the receipts library's selection zip, through the real app: POST /v1/receipts/zip-ticket,
 * then POST /v1/period-downloads/stream. The malware scan is ON, as in production.
 */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = new TextEncoder().encode('%PDF-1.4 a receipt');
const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

const harness = (overrides: Parameters<typeof downloadHarness>[0] = {}) => downloadHarness({ receiptsLibrary: true, attachmentScan: true, ...overrides });
const ID = (n: number) => `7c2b3c1e-0000-4000-8000-${String(100 + n).padStart(12, '0')}`;

async function owner(h: DownloadHarness) {
  const p = await person(h, { displayName: 'Basel Sader' });
  return { p, profileId: p.personalId };
}

/** A READY library receipt (To review) through the real upload routes, its bytes in the bucket; `scan` runs the sweep. */
async function libraryReceipt(h: DownloadHarness, p: Person, profileId: string, bytes: Uint8Array, body: Record<string, unknown> = {}, scan = true): Promise<string> {
  const mimeType = (body.mimeType as string | undefined) ?? 'image/png';
  const started = await h.app.request('/v1/receipts/uploads', json({ filename: 'IMG_0001.png', mimeType, sizeBytes: bytes.byteLength, ...body }, { ...p.on(profileId), ...idem() }));
  if (started.status !== 201) throw new Error(`upload failed: ${started.status} ${await started.text()}`);
  const s = await read(started);
  const key = new URL(s.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
  h.storage.put(key, { sizeBytes: bytes.byteLength, contentType: mimeType }, bytes);
  const done = await h.app.request(`/v1/receipts/${s.receipt.id}/complete`, { method: 'POST', headers: p.on(profileId) });
  if (done.status !== 200) throw new Error(`complete failed: ${done.status} ${await done.text()}`);
  if (scan) await scanAll(h.store, h.storage);
  return s.receipt.id as string;
}

const suggestion = (date: string, vendor?: string) => ({ readerVersion: 'phone-1.0', date: { value: date, source: 'ocr', confidence: 0.9 }, ...(vendor ? { vendorName: { value: vendor, source: 'ocr', confidence: 0.9 } } : {}) });

export const mint = (h: DownloadHarness, p: Person, profileId: string, body: Record<string, unknown>) => h.app.request('/v1/receipts/zip-ticket', json(body, p.on(profileId)));
async function mintOk(h: DownloadHarness, p: Person, profileId: string, body: Record<string, unknown>): Promise<Loose> {
  const res = await mint(h, p, profileId, body);
  if (res.status !== 200) throw new Error(`mint failed: ${res.status} ${await res.text()}`);
  return read(res);
}
const errorOf = async (res: Response) => (await read(res)).error;

describe('selection zip by ids (MUT-1336, AC1, AC4)', () => {
  it('zips the chosen receipts: originals under receipts/<date>-<vendor>-<n>.<ext>, index.csv last, named by day and count', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const a = await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-09-14', 'مقهى الأمل') });
    const b = await libraryReceipt(h, p, profileId, PDF, { mimeType: 'application/pdf', filename: 'Invoice:12*3.pdf', suggested: suggestion('2026-10-02') });
    await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-03') });

    const minted = await mintOk(h, p, profileId, { ids: [a, b] });
    expect(minted).toMatchObject({ count: 2, skipped: 0 });
    const res = await streamRequest(h, { ticket: minted.ticket });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toContain('mtb3a-receipts-2026-11-06-2.zip');
    const files = await zipOf(res);
    expect(Object.keys(files)).toEqual(['receipts/2026-09-14-مقهى-الأمل-1.png', 'receipts/2026-10-02-Invoice-12-3-1.pdf', 'index.csv']);
    expect([...files['receipts/2026-09-14-مقهى-الأمل-1.png']!]).toEqual([...PNG]);
    expect(decode(files['receipts/2026-10-02-Invoice-12-3-1.pdf']!)).toContain('%PDF');
    const text = decode(files['index.csv']!);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(indexOf(files)).toEqual([
      ['Invoice date', 'Upload date', 'Supplier', 'Amount', 'Currency', 'Status', 'Source', 'File name', 'File', 'File status'],
      ['2026-09-14', '2026-11-06', 'مقهى الأمل', '', '', 'To review', 'Upload', 'IMG_0001.png', 'receipts/2026-09-14-مقهى-الأمل-1.png', 'ok'],
      ['2026-10-02', '2026-11-06', '', '', '', 'To review', 'Upload', 'Invoice:12*3.pdf', 'receipts/2026-10-02-Invoice-12-3-1.pdf', 'ok'],
    ]);
  });

  it('a filed receipt carries its expense: vendor, amount and currency, and its date leads the path', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const expense = await expenseOn(h, p, profileId, { occurredOn: '2026-10-05', amount: '12.50', vendor: 'Cafe Roma' });
    const started = await read(await h.app.request(`/v1/expenses/${expense.id}/receipts`, json({ filename: 'x.png', mimeType: 'image/png', sizeBytes: PNG.byteLength }, p.on(profileId))));
    const key = new URL(started.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
    h.storage.put(key, { sizeBytes: PNG.byteLength, contentType: 'image/png' }, PNG);
    await h.app.request(`/v1/expenses/${expense.id}/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: p.on(profileId) });
    await scanAll(h.store, h.storage);
    const files = await zipOf(await streamRequest(h, { ticket: (await mintOk(h, p, profileId, { ids: [started.receipt.id] })).ticket }));
    expect(Object.keys(files)).toEqual(['receipts/2026-10-05-Cafe-Roma-1.png', 'index.csv']);
    expect(indexOf(files)[1]).toEqual(['2026-10-05', '2026-11-06', 'Cafe Roma', '12.50', 'ILS', 'Filed', 'Upload', 'x.png', 'receipts/2026-10-05-Cafe-Roma-1.png', 'ok']);
  });

  it('receipts that share a date and name get -1, -2', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const ids = [await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-02', 'Cafe') }), await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-02', 'cafe') })];
    const files = await zipOf(await streamRequest(h, { ticket: (await mintOk(h, p, profileId, { ids })).ticket }));
    expect(Object.keys(files).slice(0, 2).map((n) => n.toLowerCase()).sort()).toEqual(['receipts/2026-10-02-cafe-1.png', 'receipts/2026-10-02-cafe-2.png']);
  });

  it('a form post carries the ticket of 200 ids (the portal\'s hidden form)', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const ids: string[] = [];
    for (let i = 0; i < 200; i += 1) {
      const r = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: `r${i}.png`, mimeType: 'image/png', sizeBytes: PNG.byteLength, receivedOn: '2026-11-01', uploadedByUserId: p.userId, requestId: null }, h.now());
      await h.store.expenseReceipts.setKey(profileId, r.id, `org/${profileId}/receipts/${r.id}`);
      await h.store.expenseReceipts.complete(profileId, r.id, h.now());
      h.storage.put(`org/${profileId}/receipts/${r.id}`, { sizeBytes: PNG.byteLength, contentType: 'image/png' }, PNG);
      ids.push(r.id);
    }
    await scanAll(h.store, h.storage);
    const minted = await mintOk(h, p, profileId, { ids });
    expect(minted.count).toBe(200);
    expect(minted.ticket.length).toBeGreaterThan(2048);
    const files = await zipOf(await streamRequest(h, { ticket: minted.ticket }, true));
    expect(Object.keys(files)).toHaveLength(201);
  });
});

describe('selection zip by filter (MUT-1336, AC1, AC4)', () => {
  it('every receipt the library lists under the filter; one date range names the file by it', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-08-31', 'Aug') });
    const sep = await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-09-14', 'Sep') });
    const oct = await libraryReceipt(h, p, profileId, PDF, { mimeType: 'application/pdf', suggested: suggestion('2026-10-30', 'Oct') });
    await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-11-02', 'Nov') });
    await libraryReceipt(h, p, profileId, PNG, {});

    const minted = await mintOk(h, p, profileId, { filter: { invoiceFrom: '2026-09-01', invoiceTo: '2026-10-31' } });
    expect(minted.count).toBe(2);
    const res = await streamRequest(h, { ticket: minted.ticket });
    expect(res.headers.get('content-disposition')).toContain('mtb3a-receipts-2026-09-01_2026-10-31.zip');
    const files = await zipOf(res);
    expect(Object.keys(files)).toEqual(['receipts/2026-09-14-Sep-1.png', 'receipts/2026-10-30-Oct-1.pdf', 'index.csv']);

    const none = await mintOk(h, p, profileId, { filter: { invoice: 'none' } });
    expect(none.count).toBe(1);
    expect((await streamRequest(h, { ticket: none.ticket })).headers.get('content-disposition')).toContain('mtb3a-receipts-2026-11-06-1.zip');
    expect(sep).toBeTruthy();
    expect(oct).toBeTruthy();
  });

  it('two ranges (or an empty filter) name the file by the day and the count', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-09-14') });
    const res = await streamRequest(h, { ticket: (await mintOk(h, p, profileId, { filter: { invoiceFrom: '2026-09-01', invoiceTo: '2026-09-30', uploadedFrom: '2026-11-01', uploadedTo: '2026-11-30' } })).ticket });
    expect(res.headers.get('content-disposition')).toContain('mtb3a-receipts-2026-11-06-1.zip');
    expect((await mintOk(h, p, profileId, { filter: {} })).count).toBe(1);
  });

  it('a filter the list refuses is refused the same way (422 naming the field)', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const res = await mint(h, p, profileId, { filter: { invoiceFrom: '2026-10-02', invoiceTo: '2026-10-01' } });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).details).toMatchObject({ field: 'invoiceTo', reason: 'END_BEFORE_START' });
    expect((await mint(h, p, profileId, { filter: { sort: 'invoice_asc' } })).status).toBe(422);
    expect((await mint(h, p, profileId, {})).status).toBe(422);
    expect((await mint(h, p, profileId, { ids: [ID(1)], filter: {} })).status).toBe(422);
  });
});

describe('caps, before anything is read (MUT-1336, AC2)', () => {
  async function bulk(h: DownloadHarness, p: Person, profileId: string, n: number, sizeBytes = 100): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < n; i += 1) {
      const r = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: `r${i}.png`, mimeType: 'image/png', sizeBytes, receivedOn: '2026-11-01', uploadedByUserId: p.userId, requestId: null }, h.now());
      await h.store.expenseReceipts.setKey(profileId, r.id, `org/${profileId}/receipts/${r.id}`);
      await h.store.expenseReceipts.complete(profileId, r.id, h.now());
      ids.push(r.id);
    }
    await markAllClean(h.store);
    return ids;
  }

  it('over 200 files: 422 SELECTION_TOO_LARGE with the counts; no object is read', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    await bulk(h, p, profileId, 201);
    const read_ = vi.spyOn(h.storage, 'read');
    const res = await mint(h, p, profileId, { filter: {} });
    expect(res.status).toBe(422);
    const error = await errorOf(res);
    expect(error.details).toMatchObject({ reason: 'SELECTION_TOO_LARGE', count: 201, maxCount: 200 });
    expect(read_).not.toHaveBeenCalled();
    // 201 ids are refused by the request's own limit.
    expect((await mint(h, p, profileId, { ids: Array.from({ length: 201 }, (_, i) => ID(i)) })).status).toBe(422);
  });

  it('over the byte cap: 422 with count, bytes and both caps; the cap is the period download\'s (PERIOD_PACK_MAX_RECEIPT_BYTES)', async () => {
    const h = harness({ periodPackLimits: { maxRows: 20_000, maxReceiptBytes: 1_000 } });
    const { p, profileId } = await owner(h);
    const ids = await bulk(h, p, profileId, 3, 400);
    const read_ = vi.spyOn(h.storage, 'read');
    const res = await mint(h, p, profileId, { ids });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).details).toEqual({ reason: 'SELECTION_TOO_LARGE', count: 3, bytes: 1200, maxCount: 200, maxBytes: 1000 });
    expect((await mint(h, p, profileId, { ids: ids.slice(0, 2) })).status).toBe(200);
    expect(read_).not.toHaveBeenCalled();
  });
});

describe('what can go in (MUT-1336, AC3)', () => {
  it('an id of another profile, or a deleted receipt: 404 RECEIPT_NOT_FOUND, nothing minted', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const mine = await libraryReceipt(h, p, profileId, PNG);
    const other = await businessOf(h, p, 'Other');
    const theirs = await libraryReceipt(h, p, other, PNG);
    const gone = await libraryReceipt(h, p, profileId, PNG);
    expect((await h.app.request(`/v1/receipts/${gone}`, { method: 'DELETE', headers: p.on(profileId) })).status).toBe(204);
    for (const ids of [[mine, theirs], [mine, gone], [ID(9)]]) {
      const res = await mint(h, p, profileId, { ids });
      expect(res.status).toBe(404);
      expect((await errorOf(res)).details).toMatchObject({ reason: 'RECEIPT_NOT_FOUND' });
    }
    expect((await mint(h, p, profileId, { ids: [mine] })).status).toBe(200);
  });

  it('a file not scanned clean is left out and counted as skipped; it is listed missing in index.csv and never read', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const clean = await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-02', 'Clean') });
    const waiting = await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-03', 'Waiting') }, false);
    const minted = await mintOk(h, p, profileId, { ids: [clean, waiting] });
    expect(minted).toMatchObject({ count: 1, skipped: 1 });
    const errors = vi.spyOn(h.logger, 'error');
    const read_ = vi.spyOn(h.storage, 'read');
    const files = await zipOf(await streamRequest(h, { ticket: minted.ticket }));
    expect(Object.keys(files)).toEqual(['receipts/2026-10-02-Clean-1.png', 'index.csv']);
    expect(indexOf(files).slice(1).map((r) => [r[2], r[9]])).toEqual([['Clean', 'ok'], ['Waiting', 'missing']]);
    expect(read_).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls[0]![0]).toMatchObject({ missing: 1 });
  });

  it('nothing downloadable: 422 NOTHING_TO_DOWNLOAD', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const waiting = await libraryReceipt(h, p, profileId, PNG, {}, false);
    const res = await mint(h, p, profileId, { ids: [waiting] });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).details).toMatchObject({ reason: 'NOTHING_TO_DOWNLOAD' });
    expect((await mint(h, p, profileId, { filter: { invoice: 'none' } })).status).toBe(422);
  });

  it('a receipt deleted between the mint and the stream is simply not in the zip', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const a = await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-02', 'A') });
    const b = await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-03', 'B') });
    const minted = await mintOk(h, p, profileId, { ids: [a, b] });
    expect((await h.app.request(`/v1/receipts/${b}`, { method: 'DELETE', headers: p.on(profileId) })).status).toBe(204);
    expect(Object.keys(await zipOf(await streamRequest(h, { ticket: minted.ticket })))).toEqual(['receipts/2026-10-02-A-1.png', 'index.csv']);
  });
});

describe('who may download (MUT-1336, AC5)', () => {
  it('an accountant with an ACTIVE grant (a reader) downloads; once revoked, even a minted ticket is 404', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const id = await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-02', 'Shared') });
    const acc = await shared(h, p, profileId);
    const minted = await mintOk(h, acc, profileId, { ids: [id] });
    const files = await zipOf(await streamRequest(h, { ticket: minted.ticket }));
    expect(Object.keys(files)).toEqual(['receipts/2026-10-02-Shared-1.png', 'index.csv']);

    const again = await mintOk(h, acc, profileId, { ids: [id] });
    const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: p.auth }));
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grants.items[0].id}`, { method: 'DELETE', headers: p.auth })).status).toBe(204);
    const res = await streamRequest(h, { ticket: again.ticket });
    expect(res.status).toBe(404);
    expect((await errorOf(res)).details).toMatchObject({ reason: 'DOWNLOAD_UNAVAILABLE' });
    expect((await mint(h, acc, profileId, { ids: [id] })).status).toBe(404);
  });

  it('a stranger cannot mint on someone else\'s profile', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    const id = await libraryReceipt(h, p, profileId, PNG);
    const stranger = await person(h);
    expect((await mint(h, stranger, profileId, { ids: [id] })).status).toBe(404);
  });

  it('a firm submitter zips only their own uploads, at the mint and again at the stream', async () => {
    const h = harness();
    const { p } = await owner(h);
    const firmOrg = await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    const firm = firmOrg.id as string;
    const sub = await person(h, { displayName: 'Omar Submitter' });
    expect((await h.app.request(`/admin/v1/users/${p.userId}/memberships`, json({ organizationId: firm }, ADMIN))).status).toBe(201);
    expect((await h.app.request(`/admin/v1/users/${sub.userId}/memberships`, json({ organizationId: firm }, ADMIN))).status).toBe(201);
    expect((await h.app.request(`/admin/v1/organizations/${firm}`, json({ firmEnabled: true, ownerUserIds: [p.userId] }, ADMIN, 'PATCH'))).status).toBe(200);
    expect((await h.app.request(`/admin/v1/organizations/${firm}/members/${sub.userId}/role`, json({ role: 'SUBMITTER' }, ADMIN, 'PUT'))).status).toBe(200);
    const mine = await libraryReceipt(h, sub, firm, PNG, { suggested: suggestion('2026-10-02', 'Mine') });
    const owners = await libraryReceipt(h, p, firm, PNG, { suggested: suggestion('2026-10-03', 'Owners') });
    const res = await mint(h, sub, firm, { ids: [mine, owners] });
    expect(res.status).toBe(404);
    expect((await errorOf(res)).details).toMatchObject({ reason: 'RECEIPT_NOT_FOUND' });
    expect((await mintOk(h, sub, firm, { filter: {} })).count).toBe(1);
    const files = await zipOf(await streamRequest(h, { ticket: (await mintOk(h, sub, firm, { ids: [mine] })).ticket }));
    expect(Object.keys(files)).toEqual(['receipts/2026-10-02-Mine-1.png', 'index.csv']);
    // The owner sees both.
    expect((await mintOk(h, p, firm, { filter: {} })).count).toBe(2);
  });

  it('a lapsed profile still mints (the period download\'s LOCKED_OPEN); PERIOD_DOWNLOADS off answers 404', async () => {
    expect(LOCKED_OPEN_ENDPOINTS.has('POST /v1/receipts/zip-ticket')).toBe(true);
    const h = harness({ periodDownloads: false });
    const { p, profileId } = await owner(h);
    expect((await mint(h, p, profileId, { filter: {} })).status).toBe(404);
  });
});

describe('the period download\'s budget and guards (MUT-1336, AC6)', () => {
  it('the mint shares the period downloads\' per-person budget', async () => {
    const h = harness({ periodDownloadMintLimiter: new SlidingWindowRateLimiter(2, 3_600_000) });
    const { p, profileId } = await owner(h);
    await libraryReceipt(h, p, profileId, PNG);
    expect((await mintRequest(h, p, profileId)).status).toBe(200);
    expect((await mint(h, p, profileId, { filter: {} })).status).toBe(200);
    const res = await mint(h, p, profileId, { filter: {} });
    expect(res.status).toBe(429);
    expect((await mintRequest(h, p, profileId)).status).toBe(429);
  });

  it('the stream shares the concurrency guard: a full server answers 429 with Retry-After', async () => {
    const h = harness({ periodPackConcurrency: 1 });
    const { p, profileId } = await owner(h);
    await libraryReceipt(h, p, profileId, PNG);
    const open = await streamRequest(h, { ticket: (await mintOk(h, p, profileId, { filter: {} })).ticket });
    expect(open.status).toBe(200);
    const busy = await streamRequest(h, { ticket: (await mintOk(h, p, profileId, { filter: {} })).ticket });
    expect(busy.status).toBe(429);
    expect(busy.headers.get('retry-after')).toBeTruthy();
    await open.arrayBuffer();
  });

  it('a ticket streams once; a period ticket is not a selection and the report still works', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    await libraryReceipt(h, p, profileId, PNG);
    const { ticket } = await mintOk(h, p, profileId, { filter: {} });
    expect((await streamRequest(h, { ticket })).status).toBe(200);
    expect((await streamRequest(h, { ticket })).status).toBe(404);
    expect((await download(h, p, profileId)).status).toBe(200);
  });

  it('one period.downloaded row per stream, with no token, vendor or file name', async () => {
    const h = harness();
    const { p, profileId } = await owner(h);
    await libraryReceipt(h, p, profileId, PNG, { suggested: suggestion('2026-10-02', 'Secret Vendor') });
    const { ticket } = await mintOk(h, p, profileId, { filter: {} });
    await (await streamRequest(h, { ticket })).arrayBuffer();
    const rows = (await h.store.audit.listByOrganization(profileId, 100)).filter((e) => e.action === 'period.downloaded');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorType: 'USER', actorId: p.userId, metadata: { type: 'receipts-selection', kind: 'member', mode: 'filter', receiptFiles: 1, skipped: 0 } });
    expect(JSON.stringify(rows[0])).not.toMatch(new RegExp(`${ticket.slice(0, 20)}|Secret Vendor|IMG_0001`));
  });
});
