import pino from 'pino';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetThreadCatchUpForTests } from '../accountant-messages/dispatch.js';
import { scanAll } from '../attachments/__tests__/scan-support.js';
import { EICAR, FakeScanner } from '../attachments/scan/scanner-client.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, idem, JOB, json, person, read, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1714 (MUT-1427 S4a, ADR-508 amendment): the file on a conversation message, through the API. Upload and complete
 * (the receipt rules), who may write, sending it with `fileId`, the scan gate on download, the unsent-file prune, the
 * audit, and the client's data export. T0 is Friday 6 November 2026, 11:00 in Jerusalem.
 */
const PDF = new TextEncoder().encode('%PDF-1.4 hello');
const DAY = 86_400_000;

interface Desk {
  h: AccountantHarness;
  store: MemoryLedgerStore;
  storage: MemoryAttachmentStorage;
  scanner: FakeScanner;
  accountant: Person;
  owner: Person;
  coOwner: Person;
  stranger: Person;
  book: string;
  threadId: string;
}

async function desk(over: { grant?: boolean } = {}): Promise<Desk> {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const scanner = new FakeScanner();
  const h = accountantHarness({ store, logger: pino({ level: 'silent' }), accountantMessages: true, accountantThreads: true, attachments: storage, attachmentUrlTtlSeconds: 600, attachmentScanner: scanner, attachmentScan: true });
  const accountant = await person(h, { displayName: 'Hadi Khatib' });
  const owner = await person(h, { displayName: 'Nour' });
  const coOwner = await person(h, { displayName: 'Sami' });
  const stranger = await person(h, { displayName: 'Layla' });
  const book = await businessOf(h, owner, 'Studio');
  await store.memberships.grantOwner(coOwner.userId, book, T0, 3, { organizationId: book, actorType: 'USER', actorId: owner.userId, action: 'membership.owner_granted', entityType: 'membership', entityId: coOwner.userId, requestId: null });
  if (over.grant !== false) await shared(h, owner, book, accountant);
  const opened = await read(await h.app.request(`/v1/clients/${book}/threads`, { method: 'POST', headers: { ...accountant.auth, ...idem() } }));
  return { h, store, storage, scanner, accountant, owner, coOwner, stranger, book, threadId: opened.id as string };
}

const call = (d: Desk, method: string, path: string, who: Person, body?: unknown, extra: Record<string, string> = {}) =>
  d.h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...extra } } : json(body, { ...who.auth, ...extra }, method));

/** The path of a thread's routes for each side: the client's under /v1/threads, the accountant's under /v1/clients. */
const base = (d: Desk, side: 'client' | 'accountant') => (side === 'client' ? `/v1/threads/${d.threadId}` : `/v1/clients/${d.book}/threads/${d.threadId}`);
const who = (d: Desk, side: 'client' | 'accountant') => (side === 'client' ? d.owner : d.accountant);

const startFile = (d: Desk, side: 'client' | 'accountant', over: Record<string, unknown> = {}) =>
  call(d, 'POST', `${base(d, side)}/files`, who(d, side), { filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, ...over });
const complete = (d: Desk, side: 'client' | 'accountant', fileId: string, by?: Person) => call(d, 'POST', `${base(d, side)}/files/${fileId}/complete`, by ?? who(d, side));
const download = (d: Desk, side: 'client' | 'accountant', fileId: string, by?: Person, query = '') => call(d, 'GET', `${base(d, side)}/files/${fileId}/download${query}`, by ?? who(d, side));
const send = (d: Desk, side: 'client' | 'accountant', body: Record<string, unknown>, by?: Person) => call(d, 'POST', `${base(d, side)}/messages`, by ?? who(d, side), body, idem());
const detail = async (d: Desk, side: 'client' | 'accountant'): Promise<Loose> => read(await call(d, 'GET', side === 'client' ? `/v1/threads/${d.threadId}` : `/v1/clients/${d.book}/threads`, who(d, side)));

/** Start, put the bytes where the signed URL points and complete: a READY file. */
async function uploaded(d: Desk, side: 'client' | 'accountant', bytes: Uint8Array = PDF): Promise<string> {
  const started = await startFile(d, side, { sizeBytes: bytes.length });
  expect(started.status).toBe(201);
  const body = await read(started);
  const key = new URL(body.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
  d.storage.put(key, { sizeBytes: bytes.length, contentType: 'application/pdf' }, bytes);
  expect((await complete(d, side, body.file.id)).status).toBe(200);
  return body.file.id as string;
}

beforeEach(() => resetThreadCatchUpForTests());

describe('starting an upload (AC2)', () => {
  it.each(['client', 'accountant'] as const)('the %s gets a signed PUT URL under the profile’s thread-files prefix, and the file shows as checking', async (side) => {
    const d = await desk();
    const res = await startFile(d, side);
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body.file).toMatchObject({ filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, state: 'checking' });
    expect(body.upload).toMatchObject({ method: 'PUT', headers: expect.any(Object) });
    expect(body.upload.url).toContain(`org/${d.book}/thread-files/${body.file.id}`);
    expect(body.upload.url).not.toContain('receipt.pdf');
  });

  it('refuses a wrong type, a file over 10 MB and an unsafe name (the receipt rules)', async () => {
    const d = await desk();
    expect((await startFile(d, 'client', { mimeType: 'application/zip' })).status).toBe(422);
    expect((await startFile(d, 'client', { sizeBytes: 10 * 1024 * 1024 + 1 })).status).toBe(422);
    const unsafe = await startFile(d, 'client', { filename: '../evil.pdf' });
    expect(unsafe.status).toBe(422);
    expect((await read(unsafe)).error.details).toMatchObject({ reason: 'FILENAME_INVALID' });
  });

  it('a stranger, another profile’s accountant and signed-out callers get 404, never 403', async () => {
    const d = await desk();
    expect((await call(d, 'POST', `/v1/threads/${d.threadId}/files`, d.stranger, { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 5 })).status).toBe(404);
    expect((await call(d, 'POST', `/v1/clients/${d.book}/threads/${d.threadId}/files`, d.stranger, { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 5 })).status).toBe(404);
    expect((await call(d, 'POST', `/v1/threads/${d.threadId}/files`, d.accountant, { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 5 })).status).toBe(404);
    expect((await d.h.app.request(`/v1/threads/${d.threadId}/files`, json({ filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 5 }))).status).toBe(401);
  });

  it('a block refuses the accountant (403 THREAD_BLOCKED); an ended thread refuses a write (409 THREAD_ENDED)', async () => {
    const d = await desk();
    expect((await call(d, 'POST', `/v1/me/accountant-message-blocks/${d.accountant.userId}`, d.owner, undefined, idem())).status).toBe(200);
    const blocked = await startFile(d, 'accountant');
    expect(blocked.status).toBe(403);
    expect((await read(blocked)).error.code).toBe('THREAD_BLOCKED');
    // The client is not stopped by their own block.
    expect((await startFile(d, 'client')).status).toBe(201);

    const e = await desk();
    const grant = (await e.store.accountantGrants.listByOrganization(e.book))[0]!;
    await e.store.accountantGrants.revoke({ organizationId: e.book, grantId: grant.id, at: T0, auditFor: () => [] });
    const ended = await startFile(e, 'client');
    expect(ended.status).toBe(409);
    expect((await read(ended)).error.code).toBe('THREAD_ENDED');
  });

  it('answers 503 ATTACHMENTS_NOT_CONFIGURED without a bucket', async () => {
    const store = new MemoryLedgerStore();
    const h = accountantHarness({ store, accountantMessages: true, accountantThreads: true });
    const owner = await person(h, { displayName: 'Nour' });
    const accountant = await person(h, { displayName: 'Hadi' });
    const book = await businessOf(h, owner);
    await shared(h, owner, book, accountant);
    const opened = await read(await h.app.request(`/v1/clients/${book}/threads`, { method: 'POST', headers: { ...accountant.auth, ...idem() } }));
    const res = await h.app.request(`/v1/threads/${opened.id}/files`, json({ filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 5 }, owner.auth));
    expect(res.status).toBe(503);
  });
});

describe('completing an upload (AC2)', () => {
  it('422 UPLOAD_INCOMPLETE before the bytes are there, 422 UPLOAD_MISMATCH when they differ, READY after, idempotent', async () => {
    const d = await desk();
    const started = await read(await startFile(d, 'client'));
    const key = new URL(started.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');
    const early = await complete(d, 'client', started.file.id);
    expect(early.status).toBe(422);
    expect((await read(early)).error.details).toMatchObject({ reason: 'UPLOAD_INCOMPLETE' });
    d.storage.put(key, { sizeBytes: PDF.length + 1, contentType: 'application/pdf' }, PDF);
    expect((await read(await complete(d, 'client', started.file.id))).error.details).toMatchObject({ reason: 'UPLOAD_MISMATCH' });
    d.storage.put(key, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
    const ok = await complete(d, 'client', started.file.id);
    expect(ok.status).toBe(200);
    expect(await read(ok)).toMatchObject({ id: started.file.id, state: 'checking' });
    expect((await complete(d, 'client', started.file.id)).status).toBe(200);
  });

  it('only the person who started the upload; another file id is 404', async () => {
    const d = await desk();
    const started = await read(await startFile(d, 'client'));
    expect((await complete(d, 'client', started.file.id, d.coOwner)).status).toBe(404);
    expect((await complete(d, 'accountant', started.file.id)).status).toBe(404);
    expect((await complete(d, 'client', '00000000-0000-4000-8000-000000000001')).status).toBe(404);
    expect((await complete(d, 'client', started.file.id, d.stranger)).status).toBe(404);
  });
});

describe('sending a file with a message (AC3, AC4, AC8)', () => {
  it.each([
    ['client', 'accountant'],
    ['accountant', 'client'],
  ] as const)('the %s sends a file with no text; the %s reads it, and opens it only once it is scanned clean', async (from, to) => {
    const d = await desk();
    const fileId = await uploaded(d, from);
    const sent = await send(d, from, { fileId });
    expect(sent.status).toBe(201);
    const message = (await read(sent)).message;
    expect(message).toMatchObject({ body: '', mine: true, file: { id: fileId, filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, state: 'checking' } });

    // The other side sees the message and its file, checking; the download is refused with the state.
    const seen = (await detail(d, to)).messages.at(-1);
    expect(seen).toMatchObject({ mine: false, body: '', file: { id: fileId, state: 'checking' } });
    const early = await download(d, to, fileId);
    expect(early.status).toBe(422);
    expect((await read(early)).error.details).toMatchObject({ reason: 'ATTACHMENT_NOT_READY', state: 'checking' });

    expect(await scanAll(d.store, d.storage, d.scanner)).toMatchObject({ clean: 1, infected: 0 });
    expect((await detail(d, to)).messages.at(-1).file.state).toBe('ready');
    const served = await download(d, to, fileId, undefined, '?disposition=inline');
    expect(served.status).toBe(200);
    const body = await read(served);
    expect(body).toMatchObject({ filename: 'receipt.pdf', mimeType: 'application/pdf' });
    expect(body.url).toContain(`org/${d.book}/thread-files/${fileId}`);
    expect(body.url).toContain('disposition=inline');
    expect(body.url).toContain('generation=');
    // The sender opens their own too.
    expect((await download(d, from, fileId)).status).toBe(200);
  });

  it('a message needs text or a file; text and a file together are one message', async () => {
    const d = await desk();
    expect((await send(d, 'client', {})).status).toBe(422);
    expect((await send(d, 'client', { body: '   ' })).status).toBe(422);
    const fileId = await uploaded(d, 'client');
    const both = await send(d, 'client', { body: 'The March receipt', fileId });
    expect(both.status).toBe(201);
    expect((await read(both)).message).toMatchObject({ body: 'The March receipt', file: { id: fileId } });
  });

  it('only a READY file this person uploaded to this thread and has not sent: anything else is 404 and writes nothing', async () => {
    const d = await desk();
    const before = (await detail(d, 'client')).messages.length;
    const notReady = await read(await startFile(d, 'client'));
    expect((await send(d, 'client', { fileId: notReady.file.id })).status).toBe(404);
    const theirs = await uploaded(d, 'accountant');
    expect((await send(d, 'client', { fileId: theirs })).status).toBe(404);
    expect((await send(d, 'client', { fileId: theirs }, d.coOwner)).status).toBe(404);
    const mine = await uploaded(d, 'client');
    expect((await send(d, 'client', { fileId: '00000000-0000-4000-8000-000000000002' })).status).toBe(404);
    expect((await send(d, 'client', { fileId: mine })).status).toBe(201);
    // One file goes on one message.
    expect((await send(d, 'client', { fileId: mine })).status).toBe(404);
    expect((await detail(d, 'client')).messages.length).toBe(before + 1);
  });

  it('an Idempotency-Key replay answers the same message and attaches the file once', async () => {
    const d = await desk();
    const fileId = await uploaded(d, 'client');
    const key = idem();
    const post = () => call(d, 'POST', `${base(d, 'client')}/messages`, d.owner, { fileId }, key);
    const first = await read(await post());
    const again = await post();
    expect(again.status).toBe(201);
    expect((await read(again)).message.id).toBe(first.message.id);
    expect((await detail(d, 'client')).messages.filter((m: Loose) => m.file).length).toBe(1);
  });

  it('a blocked accountant cannot send a file message; the audit row carries ids only', async () => {
    const d = await desk();
    const fileId = await uploaded(d, 'accountant');
    await call(d, 'POST', `/v1/me/accountant-message-blocks/${d.accountant.userId}`, d.owner, undefined, idem());
    expect((await send(d, 'accountant', { fileId })).status).toBe(403);

    const e = await desk();
    const f = await uploaded(e, 'client');
    const message = (await read(await send(e, 'client', { fileId: f }))).message;
    const row = (await e.store.audit.listByOrganization(e.book, 100)).find((a) => a.action === 'thread.attachment')!;
    expect(row).toMatchObject({ entityType: 'support_thread', entityId: e.threadId, metadata: { threadId: e.threadId, messageId: message.id, fileId: f } });
    expect(JSON.stringify(row)).not.toContain('receipt.pdf');
  });
});

describe('who may open a file (AC4)', () => {
  it('a stranger, another thread’s participant and a file of another thread are 404', async () => {
    const d = await desk();
    const fileId = await uploaded(d, 'client');
    await send(d, 'client', { fileId });
    await scanAll(d.store, d.storage, d.scanner);
    expect((await download(d, 'client', fileId, d.stranger)).status).toBe(404);
    expect((await download(d, 'accountant', fileId, d.stranger)).status).toBe(404);
    expect((await download(d, 'client', '00000000-0000-4000-8000-000000000003')).status).toBe(404);
    // Another profile's thread does not serve this one's file.
    const other = await desk();
    expect((await call(other, 'GET', `/v1/threads/${other.threadId}/files/${fileId}/download`, other.owner)).status).toBe(404);
    // A co-owner reads it as an owner does.
    expect((await download(d, 'client', fileId, d.coOwner)).status).toBe(200);
  });

  it('a file not yet sent is the uploader’s alone', async () => {
    const d = await desk();
    const fileId = await uploaded(d, 'client');
    await scanAll(d.store, d.storage, d.scanner);
    expect((await download(d, 'accountant', fileId)).status).toBe(404);
    expect((await download(d, 'client', fileId)).status).toBe(200);
  });

  it('an infected file is quarantined and shows blocked; its download answers 422 with the state, never a URL', async () => {
    const d = await desk();
    const bytes = new TextEncoder().encode(`%PDF ${EICAR}`);
    const fileId = await uploaded(d, 'accountant', bytes);
    await send(d, 'accountant', { fileId });
    expect(await scanAll(d.store, d.storage, d.scanner)).toMatchObject({ clean: 0, infected: 1 });
    expect([...d.storage.quarantined.keys()]).toEqual([`org/${d.book}/thread-files/${fileId}`]);
    expect((await detail(d, 'client')).messages.at(-1).file.state).toBe('blocked');
    const refused = await download(d, 'client', fileId);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'ATTACHMENT_NOT_READY', state: 'blocked' });
    // The sweep wrote no audit with the name.
    const audit = (await d.store.audit.listByOrganization(d.book, 100)).filter((a) => a.action === 'thread_file.quarantined');
    expect(audit.length).toBe(1);
    expect(JSON.stringify(audit)).not.toContain('receipt.pdf');
  });
});

describe('a file never sent is removed after 24 hours (AC6)', () => {
  it('the daily prune removes the object and the row of an unsent file and keeps a sent one', async () => {
    const d = await desk();
    const unsent = await uploaded(d, 'client');
    const kept = await uploaded(d, 'client');
    await send(d, 'client', { fileId: kept });
    const run = () => d.h.app.request('/jobs/v1/usage/prune', { method: 'POST', headers: JOB });

    expect((await read(await run())).threadFiles).toBe(0);
    d.h.setNow(new Date(T0.getTime() + DAY + 60_000));
    const pruned = await read(await run());
    expect(pruned.threadFiles).toBe(1);
    expect(d.storage.removed).toEqual([`org/${d.book}/thread-files/${unsent}`]);
    expect(await d.store.support.getThreadFile(unsent)).toBeNull();
    expect(await d.store.support.getThreadFile(kept)).not.toBeNull();
    expect((await read(await run())).threadFiles).toBe(0);
  });
});

describe('Your data carries the files (AC7)', () => {
  it('an owner’s file names each message’s file, and its bytes come from the export route once clean; a stranger gets 404', async () => {
    const d = await desk();
    const fileId = await uploaded(d, 'accountant');
    await send(d, 'accountant', { fileId });
    const headers = { 'x-mutaba3a-profile': d.book };
    const file = JSON.parse(await (await call(d, 'GET', '/v1/records-export', d.owner, undefined, headers)).text());
    expect(file.conversations[0].messages.at(-1)).toMatchObject({ from: 'accountant', body: '', file: { id: fileId, filename: 'receipt.pdf' } });

    const route = `/v1/records-export/conversation-files/${fileId}`;
    const notClean = await call(d, 'GET', route, d.owner, undefined, headers);
    expect(notClean.status).toBe(422);
    expect((await read(notClean)).error.details).toMatchObject({ reason: 'ATTACHMENT_NOT_READY', state: 'checking' });
    await scanAll(d.store, d.storage, d.scanner);
    const bytes = await call(d, 'GET', route, d.owner, undefined, headers);
    expect(bytes.status).toBe(200);
    expect(new Uint8Array(await bytes.arrayBuffer())).toEqual(PDF);
    expect((await call(d, 'GET', route, d.coOwner, undefined, headers)).status).toBe(200);
    expect((await call(d, 'GET', route, d.stranger, undefined, { 'x-mutaba3a-profile': d.book })).status).toBe(404);
    // The accountant has no export of the client's data (the accountant gate refuses it).
    expect((await call(d, 'GET', route, d.accountant, undefined, headers)).status).toBe(403);
  });
});

describe('the switch', () => {
  it('off: every file route answers 404', async () => {
    const store = new MemoryLedgerStore();
    const h = accountantHarness({ store, accountantMessages: true, accountantThreads: false, attachments: new MemoryAttachmentStorage() });
    const owner = await person(h, { displayName: 'Nour' });
    const id = '00000000-0000-4000-8000-000000000001';
    for (const [m, p] of [
      ['POST', `/v1/threads/${id}/files`],
      ['POST', `/v1/threads/${id}/files/${id}/complete`],
      ['GET', `/v1/threads/${id}/files/${id}/download`],
      ['POST', `/v1/clients/${id}/threads/${id}/files`],
      ['POST', `/v1/clients/${id}/threads/${id}/files/${id}/complete`],
      ['GET', `/v1/clients/${id}/threads/${id}/files/${id}/download`],
    ] as [string, string][]) {
      expect((await h.app.request(p, { method: m, headers: owner.auth })).status, `${m} ${p}`).toBe(404);
    }
  });
});
