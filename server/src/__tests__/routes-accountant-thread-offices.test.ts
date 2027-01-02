import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { scanAll } from '../attachments/__tests__/scan-support.js';
import { FakeScanner } from '../attachments/scan/scanner-client.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, idem, JOB, json, person, read, receiptedExpenseOn, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-2894: a client (Nour) with an accountant in two offices. Each conversation is between the client and one of them:
 * that accountant, and the owner or the client's account manager of the office holding that accountant's access. Nobody of
 * the other office reads it, writes in it, or is told of it. A question about a record stays everyone's (ADR-747).
 */
const PDF = new TextEncoder().encode('%PDF-1.4 hello');
const TEXT = 'Zaytoun settlement, between us';
const FILENAME = 'zaytoun-private.pdf';

interface Office {
  accountant: Person;
  id: string;
  manager: Person;
  coOwner: Person;
}

async function makeOffice(h: AccountantHarness, name: string, client: Person, book: string): Promise<Office> {
  const accountant = await person(h, { displayName: `${name} accountant` });
  await shared(h, client, book, accountant);
  const made = await h.app.request('/v1/accountant-office', json({ name, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, accountant.auth, 'PUT'));
  expect(made.status).toBe(200);
  const id = (await read(made)).office.profileId as string;
  await h.store.features.grant({ userId: accountant.userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
  const member = async (role: string) => {
    const p = await person(h, { displayName: `${name} ${role}` });
    // The accountant routes know a person by an access of their own somewhere.
    const other = await person(h);
    await shared(h, other, await businessOf(h, other, `${name} ${role} client`), p);
    return p;
  };
  const [manager, coOwner] = [await member('manager'), await member('co-owner')];
  await h.store.memberships.grant(manager.userId, id, h.now());
  await h.store.memberships.grantOwner(coOwner.userId, id, h.now(), 5, { organizationId: id, actorType: 'SYSTEM', actorId: null, action: 'membership.granted', entityType: 'membership', entityId: coOwner.userId, requestId: null });
  return { accountant, id, manager, coOwner };
}

/** `managed`: each office names its manager for the client, who then gets its alerts instead of the office's owners. */
async function world({ managed, officesOn }: { managed: boolean; officesOn: boolean }) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const scanner = new FakeScanner();
  const sender = new FakePushSender();
  const logger = pino({ level: 'silent' });
  const deps = { store, logger, push: createPushService({ store, sender, logger }), accountantMessages: true, documentInquiries: true, businessHome: true, attachments: storage, attachmentUrlTtlSeconds: 600, attachmentScanner: scanner, attachmentScan: true };
  const setup = accountantHarness({ ...deps, accountantOffice: true });
  const client = await person(setup, { displayName: 'Nour' });
  const book = await businessOf(setup, client, 'Studio');
  const a = await makeOffice(setup, 'Dar', client, book);
  const x = await makeOffice(setup, 'Xenon', client, book);
  if (managed) for (const o of [a, x]) expect((await setup.app.request(`/v1/clients/${book}/manager`, json({ managerUserId: o.manager.userId }, o.accountant.auth, 'PUT'))).status).toBe(200);
  // Offices switched off afterwards: what they hold stays in the rows.
  const h = officesOn ? setup : accountantHarness({ ...deps, accountantOffice: false });
  const call = (method: string, path: string, who: Person, body?: unknown) => h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...idem() } } : json(body, { ...who.auth, ...idem() }, method));
  const ok = async (method: string, path: string, who: Person, body?: unknown): Promise<Loose> => {
    const res = await call(method, path, who, body);
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? null : read(res);
  };
  for (const [name, p] of Object.entries({ 'a-accountant': a.accountant, 'a-manager': a.manager, 'a-coowner': a.coOwner, 'x-accountant': x.accountant, 'x-manager': x.manager, 'x-coowner': x.coOwner })) await ok('POST', '/v1/push-devices', p, { platform: 'ios', token: name });
  const threadId = (await ok('POST', `/v1/clients/${book}/threads`, a.accountant)).id as string;
  /** The client sends a scanned file with the message. */
  const clientSends = async (): Promise<string> => {
    const started = await ok('POST', `/v1/threads/${threadId}/files`, client, { filename: FILENAME, mimeType: 'application/pdf', sizeBytes: PDF.length });
    storage.put(new URL(started.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, ''), { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
    await ok('POST', `/v1/threads/${threadId}/files/${started.file.id}/complete`, client);
    await scanAll(store, storage, scanner);
    await ok('POST', `/v1/threads/${threadId}/messages`, client, { body: TEXT, fileId: started.file.id });
    return started.file.id as string;
  };
  const drain = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 5));
      const s = await read(await h.app.request('/jobs/v1/accountant-messages/dispatch', { method: 'POST', headers: JOB }));
      if (s.sends === 0 && s.delivered.sent + s.delivered.failed + s.delivered.skipped === 0) return;
    }
  };
  /** Who the client's messages were recorded for, in the app too. */
  const told = new Set<string>();
  const real = store.accountantMessages.recordDeliveries.bind(store.accountantMessages);
  vi.spyOn(store.accountantMessages, 'recordDeliveries').mockImplementation(async (rows, at) => { for (const r of rows) told.add(r.recipientUserId); return real(rows, at); });
  const pushed = () => new Set(sender.deliveries.filter((p) => p.data?.kind === 'accountant_thread_reply').map((p) => p.token));
  const mailed = (p: Person) => h.transport.list({ to: p.email }).filter((m) => m.template === 'client-message').length;
  return { h, store, client, book, a, x, threadId, call, ok, clientSends, drain, told, pushed, mailed };
}
type World = Awaited<ReturnType<typeof world>>;

/** Everyone of the other office: whom its alerts reach, its other owner, its manager, its accountant. */
const others = (w: World): Array<[string, Person]> => [['accountant', w.x.accountant], ['co-owner', w.x.coOwner], ['manager', w.x.manager]];
const cases = [{ managed: false, officesOn: true }, { managed: true, officesOn: true }, { managed: false, officesOn: false }, { managed: true, officesOn: false }];

describe.each(cases)('the other office and a client’s conversation (a manager named: $managed, offices on: $officesOn)', (over) => {
  it('nobody of the other office opens, answers, marks or adds to it, nor opens its file', async () => {
    const w = await world(over);
    const fileId = await w.clientSends();
    const base = `/v1/clients/${w.book}/threads/${w.threadId}`;
    const before = await w.ok('GET', `/v1/threads/${w.threadId}`, w.client);
    const got: Record<string, number[]> = {};
    for (const [role, p] of others(w)) {
      got[role] = [
        await w.call('POST', `${base}/messages`, p, { body: 'Hello from the other office' }),
        await w.call('GET', `${base}/files/${fileId}/download`, p),
        await w.call('POST', `${base}/files`, p, { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 5 }),
        await w.call('POST', `${base}/files/${fileId}/complete`, p),
        await w.call('GET', `${base}/file-sources`, p),
        await w.call('POST', `${base}/files/from-source`, p, { sourceId: 'receipt:00000000-0000-4000-8000-000000000001' }),
        await w.call('POST', `${base}/seen`, p),
        await w.call('GET', `/v1/threads/${w.threadId}`, p),
        await w.call('GET', `/v1/threads/${w.threadId}/files/${fileId}/download`, p),
        await w.call('POST', `/v1/threads/${w.threadId}/messages`, p, { body: 'Hello' }),
      ].map((r) => r.status);
    }
    expect(got).toEqual(Object.fromEntries(others(w).map(([role]) => [role, Array(10).fill(404)])));
    expect(await w.ok('GET', `/v1/threads/${w.threadId}`, w.client)).toEqual(before);
  });

  it('nobody of the other office is told of the client’s message, in the app, by push or by mail', async () => {
    const w = await world(over);
    await w.clientSends();
    await w.drain();
    const reached = over.managed ? [w.a.manager] : [w.a.accountant, w.a.coOwner];
    expect([...w.told].sort()).toEqual(reached.map((p) => p.userId).sort());
    expect([...w.pushed()].sort()).toEqual(over.managed ? ['a-manager'] : ['a-accountant', 'a-coowner']);
    expect(others(w).map(([, p]) => w.mailed(p))).toEqual([0, 0, 0]);
    expect(reached.map(w.mailed)).toEqual(reached.map(() => 1));
  });

  it('a notice left waiting for somebody of the other office is not sent', async () => {
    const w = await world(over);
    await w.clientSends();
    await w.drain();
    const { messages } = await w.ok('GET', `/v1/threads/${w.threadId}`, w.client);
    const rows = others(w).flatMap(([, p]) => (['PUSH', 'EMAIL'] as const).map((channel) => ({ messageId: messages[0].id as string, recipientUserId: p.userId, channel, status: 'PENDING' as const, reason: null, notBefore: null })));
    await w.store.accountantMessages.recordDeliveries(rows, w.h.now());
    await w.drain();
    expect([...w.pushed()].filter((t) => t.startsWith('x-'))).toEqual([]);
    expect(others(w).map(([, p]) => w.mailed(p))).toEqual([0, 0, 0]);
  });

  it('no list, count, search or notification of theirs names it, its text or its file', async () => {
    const w = await world(over);
    const fileId = await w.clientSends();
    await w.drain();
    const answered = new Set<string>();
    for (const [role, p] of others(w)) {
      for (const path of [
        `/v1/clients/${w.book}/threads`, '/v1/clients/threads', '/v1/clients/threads?kinds=accountant,document_inquiry', `/v1/threads?profileId=${w.book}`, '/v1/clients/waiting', '/v1/clients', `/v1/clients/${w.book}`,
        '/v1/me', '/v1/me/notifications', '/v1/me/accountant-messages', '/v1/clients/documents?q=Zaytoun', `/v1/clients/${w.book}/inquiries`,
      ]) {
        const res = await w.call('GET', path, p);
        if (res.status === 200) answered.add(path);
        const text = await res.text();
        for (const secret of [w.threadId, fileId, 'settlement', FILENAME]) expect(text.includes(secret), `${role} ${path} ${secret}`).toBe(false);
      }
      for (const path of ['/v1/search', '/v1/me/search', '/v1/clients/search']) {
        for (const q of ['Zaytoun', 'settlement']) {
          const res = await w.h.app.request(path, json({ q }, path === '/v1/search' ? p.on(w.book) : p.auth));
          if (res.status === 200) answered.add(path);
          const text = await res.text();
          for (const secret of [w.threadId, fileId, 'settlement', FILENAME]) expect(text.includes(secret), `${role} ${path} ${secret}`).toBe(false);
        }
      }
    }
    // The walk asked pages that answer, not only closed doors.
    expect([...answered]).toEqual(expect.arrayContaining(['/v1/clients/threads', '/v1/clients/waiting', '/v1/me', '/v1/me/notifications', '/v1/search', '/v1/me/search', '/v1/clients/search']));
  });

  it('the people of its own office go on as before, and the other office has its own conversation', async () => {
    const w = await world(over);
    const fileId = await w.clientSends();
    const base = `/v1/clients/${w.book}/threads/${w.threadId}`;
    for (const p of [w.a.accountant, over.managed ? w.a.manager : w.a.coOwner]) {
      expect((await w.call('GET', `${base}/files/${fileId}/download`, p)).status).toBe(200);
      expect((await w.call('POST', `${base}/messages`, p, { body: 'Seen, thanks' })).status).toBe(201);
    }
    const theirs = (await w.ok('POST', `/v1/clients/${w.book}/threads`, w.x.accountant)).id as string;
    expect(theirs).not.toBe(w.threadId);
    w.told.clear();
    await w.ok('POST', `/v1/threads/${theirs}/messages`, w.client, { body: 'To the other one' });
    expect([...w.told].sort()).toEqual((over.managed ? [w.x.manager] : [w.x.accountant, w.x.coOwner]).map((p) => p.userId).sort());
    for (const p of [w.a.accountant, w.a.manager, w.a.coOwner]) expect((await w.call('POST', `/v1/clients/${w.book}/threads/${theirs}/messages`, p, { body: 'No' })).status).toBe(404);
  });
});

describe('the same person, and the same question', () => {
  it('somebody who manages the client in one office and holds it alone beside is let into both, and told of each', async () => {
    const w = await world({ managed: true, officesOn: true });
    // Their own access, through no office; the older rows of the client come first or last, it makes no difference.
    await shared(w.h, w.client, w.book, w.a.manager);
    await w.clientSends();
    expect([...w.told]).toEqual([w.a.manager.userId]);
    expect((await w.call('POST', `/v1/clients/${w.book}/threads/${w.threadId}/messages`, w.a.manager, { body: 'Mine to answer' })).status).toBe(201);
  });

  it('the conversation with an accountant who has no office is theirs alone', async () => {
    const w = await world({ managed: false, officesOn: true });
    const alone = await shared(w.h, w.client, w.book);
    const theirs = (await w.ok('POST', `/v1/clients/${w.book}/threads`, alone)).id as string;
    await w.ok('POST', `/v1/threads/${theirs}/messages`, w.client, { body: 'Only for you' });
    expect([...w.told]).toEqual([alone.userId]);
    for (const p of [w.a.accountant, w.a.coOwner, w.x.accountant, w.x.coOwner]) expect((await w.call('POST', `/v1/clients/${w.book}/threads/${theirs}/messages`, p, { body: 'No' })).status).toBe(404);
    expect((await w.call('POST', `/v1/clients/${w.book}/threads/${w.threadId}/messages`, alone, { body: 'No' })).status).toBe(404);
  });

  it('once the accountant’s access ends, the client keeps the conversation read-only and neither office opens it', async () => {
    const w = await world({ managed: false, officesOn: true });
    await w.clientSends();
    const { items } = await w.ok('GET', `/v1/profiles/${w.book}/accountants`, w.client);
    const grant = (items as Loose[]).find((g) => JSON.stringify(g).includes(w.a.accountant.email));
    await w.ok('DELETE', `/v1/profiles/${w.book}/accountants/${grant.id}`, w.client);
    expect((await w.ok('GET', `/v1/threads/${w.threadId}`, w.client)).state).toBe('ended');
    for (const p of [w.a.accountant, w.a.coOwner, w.x.accountant, w.x.coOwner]) expect((await w.call('POST', `/v1/clients/${w.book}/threads/${w.threadId}/messages`, p, { body: 'No' })).status).toBe(404);
  });

  it('a question about a record is still told to, and answered by, both offices (ADR-747)', async () => {
    const w = await world({ managed: true, officesOn: true });
    const expenseId = await receiptedExpenseOn(w.h, w.client, w.book, 'Paper');
    const asked = await w.ok('POST', `/v1/clients/${w.book}/inquiries`, w.a.accountant, { subjectType: 'expense', subjectId: expenseId, reasons: ['missing_receipt'] });
    w.told.clear();
    await w.ok('POST', `/v1/threads/${asked.thread.id}/messages`, w.client, { body: 'Printer paper' });
    expect([...w.told].sort()).toEqual([w.a.manager.userId, w.x.manager.userId].sort());
    await w.drain();
    expect([...w.pushed()].sort()).toEqual(['a-manager', 'x-manager']);
    expect((await w.call('POST', `/v1/clients/${w.book}/threads/${asked.thread.id}/messages`, w.x.manager, { body: 'Thanks' })).status).toBe(201);
  });
});
