import pino from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetThreadCatchUpForTests } from '../accountant-messages/dispatch.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { clientNoticePlan } from '../support/kinds/accountant-notices.js';
import { accountantHarness, businessOf, idem, JOB, json, person, read, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1732 (MUT-1427 S2b, epic MUT-1403): the client's side of starting a conversation (POST /v1/threads, `startable`),
 * the accountant's push (at once for every message, one collapsing notification per conversation) and mail (one per 15 minutes per conversation) for a client's message, held in quiet hours except an Ask for help (MUT-1984), the
 * inbox's fixed queries, and the conversations in Your data. T0 is Friday 6 November 2026, 11:00 in Jerusalem (09:00Z).
 */
const MIN = 60_000;

interface Desk {
  h: AccountantHarness;
  store: MemoryLedgerStore;
  sender: FakePushSender;
  logs: string[];
  accountant: Person;
  owner: Person;
  book: string;
}

async function desk(over: { threads?: boolean; grant?: boolean } = {}): Promise<Desk> {
  const store = new MemoryLedgerStore();
  const logs: string[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void logs.push(line) });
  const sender = new FakePushSender();
  const push = createPushService({ store, sender, logger });
  const h = accountantHarness({ store, logger, push, accountantMessages: true, accountantThreads: over.threads ?? true });
  const accountant = await person(h, { displayName: 'Hadi Khatib' });
  const owner = await person(h, { displayName: 'Nour' });
  const book = await businessOf(h, owner, 'Studio');
  if (over.grant !== false) await shared(h, owner, book, accountant);
  return { h, store, sender, logs, accountant, owner, book };
}

const call = (d: Desk, method: string, path: string, who: Person, body?: unknown, extra: Record<string, string> = {}) =>
  d.h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...extra } } : json(body, { ...who.auth, ...extra }, method));
const list = async (d: Desk, who = d.owner): Promise<Loose> => read(await call(d, 'GET', `/v1/threads?profileId=${d.book}`, who));
const start = (d: Desk, grantId: string, who = d.owner) => call(d, 'POST', '/v1/threads', who, { profileId: d.book, grantId }, idem());
const clientWrites = (d: Desk, threadId: string, body = 'Can you check March?') => call(d, 'POST', `/v1/threads/${threadId}/messages`, d.owner, { body }, idem());
const dispatch = async (d: Desk): Promise<Loose> => read(await d.h.app.request('/jobs/v1/accountant-messages/dispatch', { method: 'POST', headers: JOB }));
async function drain(d: Desk): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    const s = await dispatch(d);
    if (s.sends === 0 && s.delivered.sent + s.delivered.failed + s.delivered.skipped === 0) return;
  }
}
async function started(d: Desk): Promise<string> {
  const { startable } = await list(d);
  return (await read(await start(d, startable[0].grantId))).id as string;
}
const accountantPushes = (d: Desk) => d.sender.deliveries.filter((p) => p.token === 'acct-phone');
const accountantMails = (d: Desk) => d.h.transport.list({ to: d.accountant.email }).filter((m) => m.template === 'client-message');

beforeEach(() => resetThreadCatchUpForTests());

describe('the client starts a conversation (AC1, AC2)', () => {
  it('an active grant with no messages is startable; POST opens it empty (201, then 200); the accountant sees the message unread', async () => {
    const d = await desk();
    const before = await list(d);
    expect(before.threads).toEqual([]);
    expect(before.startable).toEqual([{ grantId: expect.any(String), accountantName: 'Hadi Khatib' }]);

    const opened = await start(d, before.startable[0].grantId);
    expect(opened.status).toBe(201);
    const thread = await read(opened);
    expect(thread).toMatchObject({ kind: 'accountant', profileId: d.book, accountantUserId: d.accountant.userId, state: 'open', messages: [], muted: false, youBlocked: false });
    const again = await start(d, before.startable[0].grantId);
    expect(again.status).toBe(200);
    expect((await read(again)).id).toBe(thread.id);
    expect((await list(d)).startable).toEqual([]);

    expect((await clientWrites(d, thread.id)).status).toBe(201);
    const inbox = await read(await call(d, 'GET', '/v1/clients/threads', d.accountant));
    expect(inbox.threads).toEqual([expect.objectContaining({ id: thread.id, profileName: 'Studio', unread: true, lastFrom: 'client' })]);
  });

  it('no active grant: nothing startable and POST answers 404; a stranger and the accountant get 404 too', async () => {
    const d = await desk({ grant: false });
    expect((await list(d)).startable).toEqual([]);
    expect((await start(d, '00000000-0000-4000-8000-000000000001')).status).toBe(404);

    const g = await desk();
    const grantId = (await list(g)).startable[0].grantId as string;
    const stranger = await person(g.h);
    expect((await start(g, grantId, stranger)).status).toBe(404);
    expect((await start(g, grantId, g.accountant)).status).toBe(404);
  });

  it('a grant that ended is no longer startable, and its POST answers 404', async () => {
    const d = await desk();
    const grantId = (await list(d)).startable[0].grantId as string;
    expect((await call(d, 'DELETE', `/v1/profiles/${d.book}/accountants/${grantId}`, d.owner, undefined, idem())).status).toBeLessThan(300);
    expect((await list(d)).startable).toEqual([]);
    expect((await start(d, grantId)).status).toBe(404);
  });

  it('with ACCOUNTANT_THREADS off, POST /v1/threads answers 404', async () => {
    const d = await desk({ threads: false });
    expect((await start(d, '00000000-0000-4000-8000-000000000001')).status).toBe(404);
  });
});

describe("the accountant's push and mail for a client's message (AC3)", () => {
  it('MUT-1984: every message pushes at once with one collapse key per conversation; mail stays one per 15 minutes; never the text; data opens the conversation', async () => {
    const d = await desk();
    await call(d, 'POST', '/v1/push-devices', d.accountant, { platform: 'ios', token: 'acct-phone' });
    const threadId = await started(d);
    expect((await read(await clientWrites(d, threadId, 'First, 1200 ILS'))).deferredUntil).toBeNull();
    await drain(d);
    d.h.setNow(new Date(T0.getTime() + 60_000));
    await clientWrites(d, threadId, 'Second');
    await drain(d);
    // A minute later the second push goes out at once (no cadence), under the same collapse key; the mail is still batched.
    expect(accountantPushes(d)).toHaveLength(2);
    expect(new Set(accountantPushes(d).map((p) => p.collapseKey)).size).toBe(1);
    expect(accountantPushes(d)[0]!.collapseKey).toBe(`thread:${threadId}`);
    expect(accountantMails(d)).toHaveLength(1);
    const [push] = accountantPushes(d);
    // MUT-1815: the client's business by name, never the text.
    expect(push!.body).toBe('New message from Studio');
    expect(push!.body).not.toContain('1200');
    expect(push!.data).toMatchObject({ kind: 'accountant_thread_reply', threadId, profileId: d.book });
    const [mail] = accountantMails(d);
    expect(mail!.text).not.toContain('1200');
    expect(mail!.text).toContain(`/client-books?talk=${d.book}`);
    expect(mail!.replyTo).not.toBe(d.owner.email);
    expect(d.logs.some((l) => l.includes('"event":"accountant_thread_notice"') && l.includes('"outcome":"coalesced"'))).toBe(true);

    d.h.setNow(new Date(T0.getTime() + 21 * MIN));
    await clientWrites(d, threadId, 'Third');
    await drain(d);
    expect(accountantPushes(d)).toHaveLength(3);
    expect(accountantMails(d)).toHaveLength(2);
  });

  it('a message after 21:00 waits until 08:30 (deferredUntil); the night messages push together then under one collapse key, with one mail', async () => {
    const d = await desk();
    await call(d, 'POST', '/v1/push-devices', d.accountant, { platform: 'ios', token: 'acct-phone' });
    const threadId = await started(d);
    d.h.setNow(new Date('2026-11-06T19:05:00Z')); // 21:05 in Jerusalem
    expect((await read(await clientWrites(d, threadId))).deferredUntil).toBe('2026-11-07T06:30:00.000Z');
    d.h.setNow(new Date('2026-11-06T21:00:00Z'));
    expect((await read(await clientWrites(d, threadId, 'later'))).deferredUntil).toBe('2026-11-07T06:30:00.000Z');
    await drain(d);
    expect(accountantPushes(d)).toHaveLength(0);
    d.h.setNow(new Date('2026-11-07T06:31:00Z'));
    await drain(d);
    expect(accountantPushes(d)).toHaveLength(2);
    expect(new Set(accountantPushes(d).map((p) => p.collapseKey)).size).toBe(1);
    expect(accountantMails(d)).toHaveLength(1);
  });

  it('MUT-1984: an Ask for help pushes at once in quiet hours (no deferredUntil); its mail still waits for the morning', async () => {
    const d = await desk();
    await call(d, 'POST', '/v1/push-devices', d.accountant, { platform: 'ios', token: 'acct-phone' });
    const threadId = await started(d);
    d.h.setNow(new Date('2026-11-06T19:05:00Z')); // 21:05 in Jerusalem
    const asked = await call(d, 'POST', `/v1/threads/${threadId}/messages`, d.owner, { body: 'ALLOCATION_HELD, please decide', help: { code: 'ALLOCATION_HELD', requestId: 'req-123' } }, idem());
    expect(asked.status).toBe(201);
    expect((await read(asked)).deferredUntil).toBeNull();
    await drain(d);
    expect(accountantPushes(d)).toHaveLength(1);
    expect(accountantPushes(d)[0]!.body).not.toContain('ALLOCATION_HELD');
    expect(accountantMails(d)).toHaveLength(0);
    d.h.setNow(new Date('2026-11-07T06:31:00Z'));
    await drain(d);
    expect(accountantMails(d)).toHaveLength(1);
    // The audit keeps the ids and the code, never the text.
    const events = await d.store.audit.listByOrganization(d.book, 100);
    const ask = events.find((e) => e.action === 'thread.message' && e.metadata?.askForHelp === 'true');
    expect(ask?.metadata).toMatchObject({ errorCode: 'ALLOCATION_HELD', refusedRequestId: 'req-123' });
    expect(JSON.stringify(ask)).not.toContain('please decide');
  });

  it('MUT-1984: an Ask for help needs a code in the refusal-code shape', async () => {
    const d = await desk();
    const threadId = await started(d);
    const bad = await call(d, 'POST', `/v1/threads/${threadId}/messages`, d.owner, { body: 'help', help: { code: 'not a code' } }, idem());
    expect(bad.status).toBe(422);
  });

  it('the accountant-notices mail turned off: push only (pure plan)', () => {
    const plan = clientNoticePlan({ active: true, hasPush: true, mailWanted: false, hasEmail: true }, T0, T0, new Set());
    expect(plan.rows.map((r) => [r.channel, r.status, r.reason])).toEqual([
      ['APP', 'SENT', null],
      ['PUSH', 'PENDING', null],
      ['EMAIL', 'SKIPPED', 'MAIL_OFF'],
    ]);
  });
});

describe('the notice plan (pure)', () => {
  it('MUT-1984: push is never covered (no cadence); only the mail is; urgent pushes through quiet hours, the mail waits', () => {
    const facts = { active: true, hasPush: true, mailWanted: true, hasEmail: true };
    const covered = clientNoticePlan(facts, T0, T0, new Set(['PUSH', 'EMAIL']));
    expect(covered.rows.map((r) => r.channel)).toEqual(['APP', 'PUSH']);
    expect(covered.coalesced).toEqual(['EMAIL']);
    const night = new Date(T0.getTime() + 60 * MIN);
    const urgent = clientNoticePlan(facts, T0, night, new Set(), true);
    expect(urgent.rows.find((r) => r.channel === 'PUSH')).toMatchObject({ status: 'PENDING', notBefore: null });
    expect(urgent.rows.find((r) => r.channel === 'EMAIL')).toMatchObject({ status: 'PENDING', reason: 'QUIET_HOURS_DEFERRED', notBefore: night });
    const ordinary = clientNoticePlan(facts, T0, night, new Set());
    expect(ordinary.rows.find((r) => r.channel === 'PUSH')).toMatchObject({ reason: 'QUIET_HOURS_DEFERRED', notBefore: night });
  });

  it('a covered mail gets no row and is reported coalesced; an inactive account gets the app row only', () => {
    const plan = clientNoticePlan({ active: true, hasPush: true, mailWanted: true, hasEmail: true }, T0, T0, new Set(['EMAIL']));
    expect(plan.rows.map((r) => r.channel)).toEqual(['APP', 'PUSH']);
    expect(plan.coalesced).toEqual(['EMAIL']);
    const inactive = clientNoticePlan({ active: false, hasPush: true, mailWanted: true, hasEmail: true }, T0, T0, new Set());
    expect(inactive.rows.filter((r) => r.status !== 'SKIPPED').map((r) => r.channel)).toEqual(['APP']);
    const night = clientNoticePlan({ active: true, hasPush: false, mailWanted: true, hasEmail: true }, T0, new Date(T0.getTime() + 60 * MIN), new Set());
    expect(night.rows.find((r) => r.channel === 'EMAIL')).toMatchObject({ status: 'PENDING', reason: 'QUIET_HOURS_DEFERRED' });
  });
});

describe('the inbox makes a fixed number of reads, whatever the page size (AC5)', () => {
  it('limit=1 and limit=4 over four clients make the same store calls', async () => {
    const d = await desk();
    for (let i = 0; i < 3; i++) {
      const other = await person(d.h);
      const book = await businessOf(d.h, other, `Book ${i}`);
      await shared(d.h, other, book, d.accountant);
      await call(d, 'POST', `/v1/clients/${book}/threads`, d.accountant, undefined, idem());
    }
    await call(d, 'POST', `/v1/clients/${d.book}/threads`, d.accountant, undefined, idem());
    const count = async (limit: number) => {
      const messages = vi.spyOn(d.store.support, 'messages');
      const names = vi.spyOn(d.store.organizations, 'getById');
      const listed = await read(await call(d, 'GET', `/v1/clients/threads?limit=${limit}`, d.accountant));
      const calls = { messages: messages.mock.calls.length, names: names.mock.calls.length, rows: listed.threads.length };
      messages.mockRestore();
      names.mockRestore();
      return calls;
    };
    const one = await count(1);
    const four = await count(4);
    expect(one.rows).toBe(1);
    expect(four.rows).toBe(4);
    expect(four.messages).toBe(one.messages);
    expect(four.names).toBe(one.names);
  });
});

describe('Your data carries the conversations (AC4)', () => {
  it('an owner\'s records file has `conversations` beside `maps` with the flag on, none with it off', async () => {
    const d = await desk();
    const threadId = await started(d);
    await clientWrites(d, threadId, 'Hello');
    const file = JSON.parse(await (await call(d, 'GET', '/v1/records-export', d.owner, undefined, { 'x-mutaba3a-profile': d.book })).text());
    expect(file.kind).toBe('mutaba3a-local-records');
    expect(file.conversations).toEqual([{ profileId: d.book, accountantName: null, messages: [expect.objectContaining({ from: 'client', mine: true, body: 'Hello' })] }]);

    const off = await desk({ threads: false });
    const offFile = JSON.parse(await (await call(off, 'GET', '/v1/records-export', off.owner, undefined, { 'x-mutaba3a-profile': off.book })).text());
    expect(offFile.conversations).toBeUndefined();
  });
});
