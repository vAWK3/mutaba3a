import pino from 'pino';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetThreadCatchUpForTests } from '../accountant-messages/dispatch.js';
import { scanAll } from '../attachments/__tests__/scan-support.js';
import { receiptStorageKey } from '../attachments/rules.js';
import { EICAR, FakeScanner } from '../attachments/scan/scanner-client.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1999 (MUT-1427 S4b): a document already in MTB3A sent as the file of a conversation message, through the API. The
 * list (the thread's profile only, scan-clean only, the same for both sides), the copy to a READY and clean thread file,
 * what refuses it, and the audit. T0 is Friday 6 November 2026, 11:00 in Jerusalem.
 */
const PDF = new TextEncoder().encode('%PDF-1.4 hello');

interface Desk {
  h: AccountantHarness;
  store: MemoryLedgerStore;
  storage: MemoryAttachmentStorage;
  scanner: FakeScanner;
  accountant: Person;
  owner: Person;
  stranger: Person;
  book: string;
  threadId: string;
}

async function desk(): Promise<Desk> {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const scanner = new FakeScanner();
  const h = accountantHarness({ store, logger: pino({ level: 'silent' }), accountantMessages: true, accountantThreads: true, attachments: storage, attachmentUrlTtlSeconds: 600, attachmentScanner: scanner, attachmentScan: true });
  const accountant = await person(h, { displayName: 'Hadi Khatib' });
  const owner = await person(h, { displayName: 'Nour' });
  const stranger = await person(h, { displayName: 'Layla' });
  const book = await businessOf(h, owner, 'Studio');
  await shared(h, owner, book, accountant);
  const opened = await read(await h.app.request(`/v1/clients/${book}/threads`, { method: 'POST', headers: { ...accountant.auth, ...idem() } }));
  return { h, store, storage, scanner, accountant, owner, stranger, book, threadId: opened.id as string };
}

const call = (d: Desk, method: string, path: string, who: Person, body?: unknown) => d.h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...(method === 'POST' ? idem() : {}) } } : json(body, { ...who.auth, ...(method === 'POST' ? idem() : {}) }, method));
const base = (d: Desk, side: 'client' | 'accountant') => (side === 'client' ? `/v1/threads/${d.threadId}` : `/v1/clients/${d.book}/threads/${d.threadId}`);
const who = (d: Desk, side: 'client' | 'accountant') => (side === 'client' ? d.owner : d.accountant);
const sources = (d: Desk, side: 'client' | 'accountant', query = '') => call(d, 'GET', `${base(d, side)}/file-sources${query}`, who(d, side));
const fromSource = (d: Desk, side: 'client' | 'accountant', sourceId: string, by?: Person) => call(d, 'POST', `${base(d, side)}/files/from-source`, by ?? who(d, side), { sourceId });

/** A READY receipt of `org` with its object in the bucket (not scanned yet: `scanAll` gives the verdict). */
async function receipt(d: Desk, org: string, over: { filename?: string; bytes?: Uint8Array; vendor?: string } = {}): Promise<string> {
  const bytes = over.bytes ?? PDF;
  const owner = await d.store.memberships.listOwnersOf([org]);
  const created = await d.store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: over.filename ?? 'march.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, receivedOn: '2026-11-02', uploadedByUserId: owner[0]!.userId, requestId: null }, T0);
  const key = receiptStorageKey(org, created.id);
  await d.store.expenseReceipts.setKey(org, created.id, key);
  d.storage.put(key, { sizeBytes: bytes.length, contentType: 'application/pdf' }, bytes);
  await d.store.expenseReceipts.complete(org, created.id, T0, undefined, null, d.storage.objects.get(key)!.generation ?? null);
  return created.id;
}

beforeEach(() => resetThreadCatchUpForTests());

describe('listing the documents already in MTB3A', () => {
  it.each(['client', 'accountant'] as const)('the %s sees the thread’s profile’s clean receipts, newest first, with title, date, type and size', async (side) => {
    const d = await desk();
    const id = await receipt(d, d.book, { filename: 'march.pdf' });
    await scanAll(d.store, d.storage, d.scanner);
    const res = await sources(d, side);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.nextCursor).toBeNull();
    expect(body.items).toEqual([{ sourceId: `mtb3a:${id}`, kind: 'document', title: 'march.pdf', date: '2026-11-02', mimeType: 'application/pdf', sizeBytes: PDF.length }]);
  });

  it('leaves out a file still being checked and an infected one, and never lists another profile’s', async () => {
    const d = await desk();
    const clean = await receipt(d, d.book, { filename: 'clean.pdf' });
    await receipt(d, d.book, { filename: 'infected.pdf', bytes: new TextEncoder().encode(`%PDF ${EICAR}`) });
    const otherBook = await businessOf(d.h, d.stranger, 'Elsewhere');
    await receipt(d, otherBook, { filename: 'theirs.pdf' });
    await scanAll(d.store, d.storage, d.scanner);
    await receipt(d, d.book, { filename: 'checking.pdf' });
    const items = (await read(await sources(d, 'client'))).items as Loose[];
    expect(items.map((i) => i.sourceId)).toEqual([`mtb3a:${clean}`]);
  });

  it('pages with the cursor and narrows by kind', async () => {
    const d = await desk();
    for (const name of ['a.pdf', 'b.pdf', 'c.pdf']) await receipt(d, d.book, { filename: name });
    await scanAll(d.store, d.storage, d.scanner);
    const first = await read(await sources(d, 'client', '?limit=2'));
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await read(await sources(d, 'client', `?limit=2&cursor=${first.nextCursor}`));
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect((await read(await sources(d, 'client', '?kind=bill'))).items).toEqual([]);
    expect((await read(await sources(d, 'client', '?kind=document'))).items).toHaveLength(3);
    expect((await sources(d, 'client', '?kind=zip')).status).toBe(422);
    expect((await sources(d, 'client', '?cursor=nope')).status).toBe(422);
  });

  it('a stranger and another profile’s accountant get 404; an ended grant keeps the client read-only (409)', async () => {
    const d = await desk();
    expect((await call(d, 'GET', `/v1/threads/${d.threadId}/file-sources`, d.stranger)).status).toBe(404);
    expect((await call(d, 'GET', `/v1/clients/${d.book}/threads/${d.threadId}/file-sources`, d.stranger)).status).toBe(404);
    expect((await call(d, 'GET', `/v1/threads/${d.threadId}/file-sources`, d.accountant)).status).toBe(404);
    const grant = (await d.store.accountantGrants.listByOrganization(d.book))[0]!;
    await d.store.accountantGrants.revoke({ organizationId: d.book, grantId: grant.id, at: T0, auditFor: () => [] });
    const ended = await sources(d, 'client');
    expect(ended.status).toBe(409);
    expect((await read(ended)).error.code).toBe('THREAD_ENDED');
    // The accountant lost the book: the thread is not theirs any more.
    expect((await sources(d, 'accountant')).status).toBe(404);
  });

  it('a client’s block of the accountant refuses the accountant’s list (403 THREAD_BLOCKED), not the client’s', async () => {
    const d = await desk();
    expect((await call(d, 'POST', `/v1/me/accountant-message-blocks/${d.accountant.userId}`, d.owner, undefined)).status).toBeLessThan(500);
    const blocked = await sources(d, 'accountant');
    expect(blocked.status).toBe(403);
    expect((await sources(d, 'client')).status).toBe(200);
  });
});

describe('sending a document already in MTB3A', () => {
  it.each(['client', 'accountant'] as const)('the %s gets a READY, clean thread file copied under the thread-files prefix, and sends it with fileId', async (side) => {
    const d = await desk();
    const id = await receipt(d, d.book, { filename: 'march.pdf' });
    await scanAll(d.store, d.storage, d.scanner);
    const res = await fromSource(d, side, `mtb3a:${id}`);
    expect(res.status).toBe(201);
    const file = await read(res);
    expect(file).toMatchObject({ filename: 'march.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, state: 'ready' });
    const copiedKey = `org/${d.book}/thread-files/${file.id}`;
    expect(d.storage.objects.get(copiedKey)).toBeDefined();
    // The source stays where it was.
    expect(d.storage.objects.get(receiptStorageKey(d.book, id))).toBeDefined();

    const sent = await call(d, 'POST', `${base(d, side)}/messages`, who(d, side), { fileId: file.id });
    expect(sent.status).toBe(201);
    expect((await read(sent)).message).toMatchObject({ body: '', file: { id: file.id, state: 'ready' } });
    // The other side opens it at once: no second scan.
    const other = side === 'client' ? 'accountant' : 'client';
    const served = await call(d, 'GET', `${base(d, other)}/files/${file.id}/download`, who(d, other));
    expect(served.status).toBe(200);
    expect((await read(served)).url).toContain(copiedKey);
  });

  it('audits the copy without the name', async () => {
    const d = await desk();
    const id = await receipt(d, d.book, { filename: 'secret-name.pdf' });
    await scanAll(d.store, d.storage, d.scanner);
    const file = await read(await fromSource(d, 'client', `mtb3a:${id}`));
    const row = (await d.store.audit.listByOrganization(d.book, 100)).find((a) => a.action === 'thread.attachment_copied')!;
    expect(row.metadata).toMatchObject({ threadId: d.threadId, fileId: file.id, source: 'mtb3a', kind: 'document' });
    expect(JSON.stringify(row)).not.toContain('secret-name');
  });

  it('refuses another profile’s file, a file not yet clean, an infected one, a deleted one and a made-up id (404)', async () => {
    const d = await desk();
    const otherBook = await businessOf(d.h, d.stranger, 'Elsewhere');
    const theirs = await receipt(d, otherBook);
    const infected = await receipt(d, d.book, { bytes: new TextEncoder().encode(`%PDF ${EICAR}`) });
    await scanAll(d.store, d.storage, d.scanner);
    const checking = await receipt(d, d.book);
    for (const sourceId of [`mtb3a:${theirs}`, `mtb3a:${infected}`, `mtb3a:${checking}`, 'mtb3a:00000000-0000-4000-8000-000000000001', 'mtb3a:nope', 'other:x', 'nocolon']) {
      expect((await fromSource(d, 'client', sourceId)).status, sourceId).toBe(404);
      expect((await fromSource(d, 'accountant', sourceId)).status, sourceId).toBe(404);
    }
    const mine = await receipt(d, d.book);
    await scanAll(d.store, d.storage, d.scanner);
    await d.store.expenseReceipts.softDelete(d.book, mine, T0);
    expect((await fromSource(d, 'client', `mtb3a:${mine}`)).status).toBe(404);
    expect(d.storage.objects.size).toBeGreaterThan(0);
  });

  it('an object replaced since its scan is not copied', async () => {
    const d = await desk();
    const id = await receipt(d, d.book);
    await scanAll(d.store, d.storage, d.scanner);
    d.storage.put(receiptStorageKey(d.book, id), { sizeBytes: 3, contentType: 'application/pdf', generation: 'replaced' }, new Uint8Array(3));
    expect((await fromSource(d, 'client', `mtb3a:${id}`)).status).toBe(404);
  });

  it('401 signed out, 404 for a stranger, 409 once the access ended, 403 for a blocked accountant', async () => {
    const d = await desk();
    const id = await receipt(d, d.book);
    await scanAll(d.store, d.storage, d.scanner);
    expect((await d.h.app.request(`/v1/threads/${d.threadId}/files/from-source`, json({ sourceId: `mtb3a:${id}` }))).status).toBe(401);
    expect((await fromSource(d, 'client', `mtb3a:${id}`, d.stranger)).status).toBe(404);
    await call(d, 'POST', `/v1/me/accountant-message-blocks/${d.accountant.userId}`, d.owner, undefined);
    expect((await fromSource(d, 'accountant', `mtb3a:${id}`)).status).toBe(403);
    const grant = (await d.store.accountantGrants.listByOrganization(d.book))[0]!;
    await d.store.accountantGrants.revoke({ organizationId: d.book, grantId: grant.id, at: T0, auditFor: () => [] });
    expect((await fromSource(d, 'client', `mtb3a:${id}`)).status).toBe(409);
  });

  it('answers 429 past 20 copies a minute, with Retry-After', async () => {
    const d = await desk();
    const id = await receipt(d, d.book);
    await scanAll(d.store, d.storage, d.scanner);
    for (let i = 0; i < 20; i++) expect((await fromSource(d, 'client', `mtb3a:${id}`)).status).toBe(201);
    const over = await fromSource(d, 'client', `mtb3a:${id}`);
    expect(over.status).toBe(429);
    expect(over.headers.get('Retry-After')).not.toBeNull();
    expect((await read(over)).error.details).toMatchObject({ reason: 'THREAD_FILE_SOURCE_RATE' });
  });

  it('answers 503 without a bucket', async () => {
    const store = new MemoryLedgerStore();
    const h = accountantHarness({ store, accountantMessages: true, accountantThreads: true });
    const owner = await person(h, { displayName: 'Nour' });
    const accountant = await person(h, { displayName: 'Hadi' });
    const book = await businessOf(h, owner);
    await shared(h, owner, book, accountant);
    const opened = await read(await h.app.request(`/v1/clients/${book}/threads`, { method: 'POST', headers: { ...accountant.auth, ...idem() } }));
    const res = await h.app.request(`/v1/threads/${opened.id}/files/from-source`, json({ sourceId: 'mtb3a:x' }, owner.auth));
    expect(res.status).toBe(503);
  });
});
