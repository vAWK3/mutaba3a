import { createHash, randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { eligibleMoments } from '../moments/eligibility.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, idem, JOB, json, person, read, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1711 (MUT-1427 S1, ADR-508): accountant-client conversations on the support thread model, through the API.
 * The flag, who reads and writes (owners, co-owners, the accountant while the grant is ACTIVE, nobody else), block, the
 * rate limits and the cadence of conversation-starting messages, quiet hours, the deliveries each side gets (S1: the
 * app row only for a client's message), the old client routes answering from the threads, and (MUT-1715, S5a) a send
 * written only to the threads: one thread message per book, which the push and the mail name.
 * T0 is Friday 6 November 2026, 11:00 in Jerusalem (09:00Z).
 */
const MIN = 60_000;
const HOUR = 60 * MIN;
const TEXT = 'Hello {{clientName}}, please send the receipts.';

interface Desk {
  h: AccountantHarness;
  store: MemoryLedgerStore;
  sender: FakePushSender;
  logs: string[];
  accountant: Person;
  owner: Person;
  coOwner: Person;
  book: string;
}

async function desk(over: { messages?: boolean } = {}): Promise<Desk> {
  const store = new MemoryLedgerStore();
  const logs: string[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void logs.push(line) });
  const sender = new FakePushSender();
  const push = createPushService({ store, sender, logger });
  const h = accountantHarness({ store, logger, push, accountantMessages: over.messages ?? true });
  const accountant = await person(h, { displayName: 'Hadi Khatib' });
  const owner = await person(h, { displayName: 'Nour' });
  const coOwner = await person(h, { displayName: 'Sami' });
  const book = await businessOf(h, owner, 'Studio');
  const granted = await store.memberships.grantOwner(coOwner.userId, book, T0, 3, { organizationId: book, actorType: 'USER', actorId: owner.userId, action: 'membership.owner_granted', entityType: 'membership', entityId: coOwner.userId, requestId: null });
  expect(granted.kind).toBe('granted');
  await shared(h, owner, book, accountant);
  return { h, store, sender, logs, accountant, owner, coOwner, book };
}

const call = (d: Desk, method: string, path: string, who: Person, body?: unknown, extra: Record<string, string> = {}) =>
  d.h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...extra } } : json(body, { ...who.auth, ...extra }, method));
const open = async (d: Desk) => read(await call(d, 'POST', `/v1/clients/${d.book}/threads`, d.accountant, undefined, idem()));
const accountantWrites = (d: Desk, threadId: string, body = 'Please send the receipts') => call(d, 'POST', `/v1/clients/${d.book}/threads/${threadId}/messages`, d.accountant, { body }, idem());
const clientWrites = (d: Desk, who: Person, threadId: string, body = 'Sent them') => call(d, 'POST', `/v1/threads/${threadId}/messages`, who, { body }, idem());
const dispatch = async (d: Desk): Promise<Loose> => read(await d.h.app.request('/jobs/v1/accountant-messages/dispatch', { method: 'POST', headers: JOB }));
async function drain(d: Desk): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    const s = await dispatch(d);
    if (s.sends === 0 && s.delivered.sent + s.delivered.failed + s.delivered.skipped === 0) return;
  }
}

describe('the switch (AC10; MUT-1715: on with accountant messages)', () => {
  it('accountant messages off: every thread route answers 404 before auth, and /v1/me names no accountant_threads', async () => {
    const d = await desk({ messages: false });
    const id = '00000000-0000-4000-8000-000000000001';
    for (const [m, p] of [
      ['GET', `/v1/threads?profileId=${d.book}`],
      ['GET', `/v1/threads/${id}`],
      ['POST', `/v1/threads/${id}/messages`],
      ['POST', `/v1/threads/${id}/seen`],
      ['POST', `/v1/me/accountant-message-blocks/${id}`],
      ['DELETE', `/v1/me/accountant-message-blocks/${id}`],
      ['GET', '/v1/clients/threads'],
      ['GET', `/v1/clients/${d.book}/threads`],
      ['POST', `/v1/clients/${d.book}/threads`],
      ['POST', `/v1/clients/${d.book}/threads/${id}/messages`],
      ['POST', `/v1/clients/${d.book}/threads/${id}/seen`],
    ] as [string, string][]) {
      expect((await d.h.app.request(p, { method: m })).status, `${m} ${p} signed out`).toBe(404);
      expect((await call(d, m, p, d.accountant, m === 'POST' ? { body: 'x' } : undefined, idem())).status, `${m} ${p}`).toBe(404);
    }
    const me = await read(await call(d, 'GET', '/v1/me', d.owner));
    expect(me.user.features).not.toContain('accountant_threads');
    expect(me.accountantUnread).toBeUndefined();
  });

  it('on: /v1/me names accountant_threads and carries the per-profile unread', async () => {
    const d = await desk();
    const me = await read(await call(d, 'GET', '/v1/me', d.owner));
    expect(me.user.features).toContain('accountant_threads');
    expect(me.accountantUnread).toEqual([]);
  });
});

describe('one conversation per accountant and client, both ways (AC3, AC5)', () => {
  it('the accountant opens it once; owners and co-owners read and write; each has their own unread', async () => {
    const d = await desk();
    expect((await call(d, 'GET', `/v1/clients/${d.book}/threads`, d.accountant)).status).toBe(404);
    const opened = await call(d, 'POST', `/v1/clients/${d.book}/threads`, d.accountant, undefined, idem());
    expect(opened.status).toBe(201);
    const thread = await read(opened);
    expect(thread).toMatchObject({ kind: 'accountant', profileId: d.book, accountantUserId: d.accountant.userId, accountantName: 'Hadi Khatib', state: 'open', unread: false, messages: [] });
    const again = await call(d, 'POST', `/v1/clients/${d.book}/threads`, d.accountant, undefined, idem());
    expect(again.status).toBe(200);
    expect((await read(again)).id).toBe(thread.id);

    const sent = await accountantWrites(d, thread.id);
    expect(sent.status).toBe(201);
    expect(await read(sent)).toMatchObject({ message: { from: 'accountant', mine: true, authorName: 'Hadi Khatib', body: 'Please send the receipts' }, deferredUntil: null });

    for (const who of [d.owner, d.coOwner]) {
      const list = await read(await call(d, 'GET', `/v1/threads?profileId=${d.book}`, who));
      expect(list.threads).toEqual([expect.objectContaining({ id: thread.id, unread: true, state: 'open' })]);
      expect((await read(await call(d, 'GET', '/v1/me', who))).accountantUnread).toEqual([{ profileId: d.book, count: 1 }]);
    }
    expect((await call(d, 'POST', `/v1/threads/${thread.id}/seen`, d.owner)).status).toBe(204);
    expect((await read(await call(d, 'GET', `/v1/threads/${thread.id}`, d.owner))).unread).toBe(false);
    expect((await read(await call(d, 'GET', `/v1/threads/${thread.id}`, d.coOwner))).unread).toBe(true);

    d.h.setNow(new Date(T0.getTime() + MIN));
    const reply = await clientWrites(d, d.coOwner, thread.id);
    expect(reply.status).toBe(201);
    expect(await read(reply)).toMatchObject({ message: { from: 'client', mine: true, authorName: null }, deferredUntil: null });
    const inbox = await read(await call(d, 'GET', '/v1/clients/threads', d.accountant));
    expect(inbox.threads).toEqual([expect.objectContaining({ id: thread.id, profileId: d.book, profileName: 'Studio', unread: true })]);
    const seen = await read(await call(d, 'GET', `/v1/clients/${d.book}/threads`, d.accountant));
    expect(seen.messages.map((m: Loose) => [m.from, m.mine])).toEqual([
      ['accountant', true],
      ['client', false],
    ]);
    expect((await call(d, 'POST', `/v1/clients/${d.book}/threads/${thread.id}/seen`, d.accountant)).status).toBe(204);
    expect((await read(await call(d, 'GET', '/v1/clients/threads', d.accountant))).threads[0].unread).toBe(false);
  });

  it('anyone else gets 404: a stranger, another accountant, the client through the accountant door', async () => {
    const d = await desk();
    const thread = await open(d);
    const stranger = await person(d.h);
    const other = await person(d.h, { displayName: 'Other office' });
    const theirBook = await businessOf(d.h, stranger, 'Elsewhere');
    await shared(d.h, stranger, theirBook, other);
    for (const who of [stranger, other]) {
      expect((await call(d, 'GET', `/v1/threads/${thread.id}`, who)).status).toBe(404);
      expect((await clientWrites(d, who, thread.id)).status).toBe(404);
      expect((await call(d, 'GET', `/v1/threads?profileId=${d.book}`, who)).status).toBe(404);
    }
    expect((await call(d, 'POST', `/v1/clients/${d.book}/threads`, other, undefined, idem())).status).toBe(404);
    expect((await call(d, 'POST', `/v1/clients/${theirBook}/threads/${thread.id}/messages`, other, { body: 'x' }, idem())).status).toBe(404);
    expect((await call(d, 'POST', `/v1/clients/${d.book}/threads/${thread.id}/messages`, d.owner, { body: 'x' }, idem())).status).toBe(404);
    // The accountant reads through their own door, not the client's.
    expect((await call(d, 'GET', `/v1/threads/${thread.id}`, d.accountant)).status).toBe(404);
  });

  it('a grant that ends takes the thread from the accountant; the client keeps it, read-only (409 THREAD_ENDED)', async () => {
    const d = await desk();
    const thread = await open(d);
    expect((await accountantWrites(d, thread.id)).status).toBe(201);
    const grant = (await d.store.accountantGrants.listByOrganization(d.book)).find((g) => g.status === 'ACTIVE')!;
    await d.store.accountantGrants.revoke({ organizationId: d.book, grantId: grant.id, at: T0, auditFor: () => [] });
    expect((await call(d, 'GET', `/v1/clients/${d.book}/threads`, d.accountant)).status).toBe(404);
    expect((await accountantWrites(d, thread.id)).status).toBe(404);
    const kept = await read(await call(d, 'GET', `/v1/threads/${thread.id}`, d.owner));
    expect(kept).toMatchObject({ state: 'ended', messages: [expect.objectContaining({ from: 'accountant' })] });
    const refused = await clientWrites(d, d.owner, thread.id);
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.code).toBe('THREAD_ENDED');
  });
});

describe('block, rate and cadence (AC6)', () => {
  it('a block refuses the accountant (403 THREAD_BLOCKED) and leaves the grant; the unblock lets them write again', async () => {
    const d = await desk();
    const thread = await open(d);
    const blocked = await call(d, 'POST', `/v1/me/accountant-message-blocks/${d.accountant.userId}`, d.owner, undefined, idem());
    expect(blocked.status).toBe(200);
    expect(await read(blocked)).toEqual({ accountantUserId: d.accountant.userId, blocked: true });
    const refused = await accountantWrites(d, thread.id);
    expect(refused.status).toBe(403);
    expect((await read(refused)).error).toMatchObject({ code: 'THREAD_BLOCKED' });
    expect((await d.store.accountantGrants.listByOrganization(d.book)).some((g) => g.status === 'ACTIVE')).toBe(true);
    // The client still writes; the accountant still reads.
    expect((await clientWrites(d, d.owner, thread.id)).status).toBe(201);
    expect((await call(d, 'GET', `/v1/clients/${d.book}/threads`, d.accountant)).status).toBe(200);
    // The mute list does not show the block as a mute the person chose.
    expect((await read(await call(d, 'GET', '/v1/me/accountant-message-mutes', d.owner))).items).toEqual([expect.objectContaining({ accountantUserId: d.accountant.userId, muted: false })]);
    expect((await call(d, 'DELETE', `/v1/me/accountant-message-blocks/${d.accountant.userId}`, d.owner, undefined, idem())).status).toBe(200);
    expect((await accountantWrites(d, thread.id)).status).toBe(201);
    const audit = (await d.store.audit.listByOrganization(d.book, 100)).map((e) => e.action);
    expect(audit).toEqual(expect.arrayContaining(['thread.created', 'thread.message', 'thread.blocked', 'thread.unblocked']));
    expect((await call(d, 'POST', `/v1/me/accountant-message-blocks/${d.owner.userId}`, d.coOwner, undefined, idem())).status).toBe(404);
  });

  it('a client writes 20 an hour in a thread; the 21st is 429 with Retry-After', async () => {
    const d = await desk();
    const thread = await open(d);
    for (let i = 0; i < 20; i++) expect((await clientWrites(d, d.owner, thread.id, `m${i}`)).status).toBe(201);
    const refused = await clientWrites(d, d.owner, thread.id, 'one more');
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'THREAD_RATE' });
    d.h.setNow(new Date(T0.getTime() + HOUR + MIN));
    expect((await clientWrites(d, d.owner, thread.id, 'later')).status).toBe(201);
  });

  it('cadence counts only messages that start a conversation; a reply after the client wrote is free of it', async () => {
    const d = await desk();
    const thread = await open(d);
    const tick = () => d.h.setNow(new Date(d.h.now().getTime() + MIN));
    expect((await accountantWrites(d, thread.id, 'first')).status).toBe(201);
    tick();
    // No client message since: a second start the same day is over ADR-393's one a day.
    const second = await accountantWrites(d, thread.id, 'again');
    expect(second.status).toBe(429);
    expect((await read(second)).error.details).toMatchObject({ reason: 'CADENCE_DAY' });
    tick();
    expect((await clientWrites(d, d.owner, thread.id)).status).toBe(201);
    tick();
    expect((await accountantWrites(d, thread.id, 'thanks')).status).toBe(201);
    tick();
    // Another message with no client message since starts again: the cadence counts it.
    expect((await accountantWrites(d, thread.id, 'and one more thing')).status).toBe(429);
  });
});

describe('quiet hours and deliveries (AC6, comments 17064 and 17066)', () => {
  it("an accountant's message at 22:00 is in the app at once; push and email wait for 08:30 (deferredUntil); at 12:00 they go now", async () => {
    const d = await desk();
    const thread = await open(d);
    d.h.setNow(new Date('2026-11-06T20:00:00Z'));
    const late = await read(await accountantWrites(d, thread.id));
    expect(late.deferredUntil).toBe('2026-11-07T06:30:00.000Z');
    expect((await read(await call(d, 'GET', `/v1/threads/${thread.id}`, d.owner))).messages).toHaveLength(1);
    expect((await clientWrites(d, d.owner, thread.id)).status).toBe(201);
    d.h.setNow(new Date('2026-11-08T10:00:00Z'));
    const noon = await read(await accountantWrites(d, thread.id, 'midday'));
    expect(noon.deferredUntil).toBeNull();
  });

  // MUT-1732: a client's message now notifies the accountant (routes-accountant-threads-client.test.ts).

  it("the accountant's thread message reaches each owner with the shipped push and mail; a blocked owner gets neither", async () => {
    const d = await desk();
    await call(d, 'POST', '/v1/push-devices', d.owner, { platform: 'ios', token: 'owner-phone' });
    const thread = await open(d);
    const sent = await read(await accountantWrites(d, thread.id));
    await drain(d);
    const pushes = d.sender.deliveries.filter((p) => p.token === 'owner-phone');
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.data.messageId).toBe(sent.message.id);
    // MUT-1732 (MUT-1713's ask): the push opens the conversation.
    expect(pushes[0]!.data).toMatchObject({ threadId: thread.id, profileId: d.book });
    expect(pushes[0]!.body).not.toContain('Please send the receipts');
    const mails = d.h.transport.list({ to: d.coOwner.email }).filter((m) => m.template === 'accountant-message');
    expect(mails).toHaveLength(1);
    expect(mails[0]!.replyTo).toBe(d.accountant.email);
    expect(mails[0]!.text).toContain(`/messages/${sent.message.id}`);
    // The log line carries codes only.
    expect(d.logs.join('\n')).not.toContain('Please send the receipts');
    expect(d.logs.some((l) => l.includes('"event":"accountant_thread_message"') && l.includes('"from":"accountant"'))).toBe(true);
  });
});

describe('MUT-1715 (S5a): a send is written to the threads only', () => {
  async function broadcast(d: Desk, bodies: Record<string, string> = { en: TEXT }) {
    const check = await read(await call(d, 'POST', '/v1/clients/messages/recipients', d.accountant, { filter: { kind: 'all' }, message: { bodies } }));
    const res = await call(d, 'POST', '/v1/clients/messages', d.accountant, { message: { bodies }, filter: { kind: 'all' }, confirmedIds: check.recipients.map((r: Loose) => r.profileId) }, idem());
    expect(res.status).toBe(201);
    const sendId = (await read(res)).id as string;
    await drain(d);
    return sendId;
  }

  it('one thread message for the book, both owners read it; the push and the mail name it; the send view keeps a row per owner', async () => {
    const d = await desk();
    await call(d, 'POST', '/v1/push-devices', d.owner, { platform: 'ios', token: 'owner-phone' });
    const sendId = await broadcast(d);
    const detail = await read(await call(d, 'GET', `/v1/clients/messages/${sendId}`, d.accountant));
    // Same shape: one row per owner, each with its channels; both name the book's one thread message.
    expect(detail.rows).toHaveLength(2);
    for (const row of detail.rows) expect(Object.keys(row).sort()).toEqual(['deliveries', 'locale', 'messageId', 'missing', 'name', 'profileId', 'read', 'retryable']);
    const [messageId] = [...new Set(detail.rows.map((r: Loose) => r.messageId))];
    expect(new Set(detail.rows.map((r: Loose) => r.messageId)).size).toBe(1);
    for (const who of [d.owner, d.coOwner]) {
      const list = await read(await call(d, 'GET', `/v1/threads?profileId=${d.book}`, who));
      expect(list.threads).toHaveLength(1);
      const messages = (await read(await call(d, 'GET', `/v1/threads/${list.threads[0].id}`, who))).messages;
      expect(messages.map((m: Loose) => m.id)).toEqual([messageId]);
    }
    const push = d.sender.deliveries.filter((p) => p.token === 'owner-phone');
    expect(push).toHaveLength(1);
    expect(push[0]!.data).toMatchObject({ kind: 'accountant_message', messageId, profileId: d.book });
    const mail = d.h.transport.list({ to: d.coOwner.email }).filter((m) => m.template === 'accountant-message');
    expect(mail).toHaveLength(1);
    expect(mail[0]!.idempotencyKey).toBe(createHash('sha256').update(`acct-msg:${messageId}:${d.coOwner.userId}:EMAIL`).digest('hex'));
    expect(mail[0]!.text).toContain(`/messages/${messageId}`);
    expect(d.store.accountantMessages.legacyRowCountForTests()).toBe(0);
  });

  it("every owner's mail carries the thread's text (the first owner's), the text they read in the app", async () => {
    const d = await desk();
    const sendId = await broadcast(d, { en: 'Hello {{clientName}}' });
    const thread = (await read(await call(d, 'GET', `/v1/threads?profileId=${d.book}`, d.coOwner))).threads[0];
    const [message] = (await read(await call(d, 'GET', `/v1/threads/${thread.id}`, d.coOwner))).messages;
    // Filled once, for the book's first owner: the other owner reads (and is mailed) that same text.
    const named = message.body.includes('Nour') ? 'Nour' : 'Sami';
    const other = named === 'Nour' ? 'Sami' : 'Nour';
    // Both owners are mailed (a shared thread message once made the second owner's mail a duplicate: the key names the reader).
    const mail = [d.owner, d.coOwner].flatMap((who) => d.h.transport.list({ to: who.email }).filter((m) => m.template === 'accountant-message'));
    expect(mail).toHaveLength(2);
    expect(new Set(mail.map((m) => m.idempotencyKey)).size).toBe(2);
    for (const m of mail) {
      expect(m.text).toContain(named);
      expect(m.text).not.toContain(other);
    }
    expect((await d.store.accountantMessages.rowsOf(sendId)).map((r) => r.recipientUserId).sort()).toEqual([d.owner.userId, d.coOwner.userId].sort());
  });

  it('retry: a book\'s failed push goes again from its thread message', async () => {
    const d = await desk();
    const sendId = await broadcast(d);
    const rows = await d.store.accountantMessages.rowsOf(sendId);
    const messageId = rows[0]!.messageId;
    // Nothing failed yet: 409; a stranger's send or an unknown message: 404.
    expect((await call(d, 'POST', `/v1/clients/messages/${sendId}/messages/${messageId}/retry`, d.accountant, {})).status).toBe(409);
    expect((await call(d, 'POST', `/v1/clients/messages/${sendId}/messages/${randomUUID()}/retry`, d.accountant, {})).status).toBe(404);
    expect((await call(d, 'POST', `/v1/clients/messages/${sendId}/messages/${messageId}/retry`, d.owner, {})).status).toBe(404);
  });
});

describe('a delivery written before S5a and still PENDING (MUT-1715, read only until MUT-1997)', () => {
  it('the dispatcher still sends it from its old per-owner row: that row\'s text, id and language', async () => {
    const d = await desk();
    const check = await read(await call(d, 'POST', '/v1/clients/messages/recipients', d.accountant, { filter: { kind: 'all' }, message: { bodies: { en: TEXT } } }));
    const res = await call(d, 'POST', '/v1/clients/messages', d.accountant, { message: { bodies: { en: TEXT } }, filter: { kind: 'all' }, confirmedIds: check.recipients.map((r: Loose) => r.profileId) }, idem());
    const sendId = (await read(res)).id as string;
    await drain(d);
    const messageId = (await d.store.accountantMessages.rowsOf(sendId))[0]!.messageId;
    // A reader whose old row (written while the old table was still filled) waits with its mail PENDING at deploy.
    const reader = await person(d.h, { displayName: 'Rami' });
    const oldId = randomUUID();
    d.store.accountantMessages.seedLegacyForTests({ id: oldId, sendId, organizationId: d.book, recipientUserId: reader.userId, accountantUserId: d.accountant.userId, accountantName: 'Hadi Khatib', locale: 'en', body: 'The old row text', missingVars: [], createdAt: T0 }, messageId, [{ messageId, recipientUserId: reader.userId, channel: 'EMAIL', status: 'PENDING', reason: null, notBefore: null }], T0);
    const summary = await dispatch(d);
    expect(summary.delivered.sent).toBe(1);
    const mail = d.h.transport.list({ to: reader.email }).filter((m) => m.template === 'accountant-message');
    expect(mail).toHaveLength(1);
    expect(mail[0]!.text).toContain('The old row text');
    expect(mail[0]!.text).toContain(`/messages/${oldId}`);
    expect(mail[0]!.idempotencyKey).toBe(createHash('sha256').update(`acct-msg:${oldId}:EMAIL`).digest('hex'));
    expect(await dispatch(d)).toMatchObject({ delivered: { sent: 0, failed: 0, skipped: 0 } });
  });
});

describe('the accountant.message moment reads the thread unread count (MUT-1715)', () => {
  it('eligible while an owner has an unread accountant message in a thread; not once their read reaches it', async () => {
    const d = await desk();
    const ask = async (who: Person) =>
      (await eligibleMoments({ store: d.store, userId: who.userId, surface: 'phone', clientCandidates: new Set(), profileId: null, userPrompts: null, discoveryPossible: false, periodReviewedOnPhone: false, invoicingForAll: false, taxEnvironment: null, now: d.h.now() })).candidates.map((c) => c.entry.id);
    expect(await ask(d.owner)).not.toContain('accountant.message');
    const thread = await open(d);
    expect((await accountantWrites(d, thread.id)).status).toBe(201);
    expect(await ask(d.owner)).toContain('accountant.message');
    expect(await ask(d.coOwner)).toContain('accountant.message');
    expect((await call(d, 'POST', `/v1/threads/${thread.id}/seen`, d.owner)).status).toBe(204);
    expect(await ask(d.owner)).not.toContain('accountant.message');
    expect(await ask(d.coOwner)).toContain('accountant.message');
    expect(d.store.accountantMessages.legacyRowCountForTests()).toBe(0);
  });
});

describe('the old client routes answer from the threads (AC9; MUT-1715: only from them)', () => {
  it('same shape; a read marks the thread; /v1/me counts the same; the accountant\'s send view reads the thread read', async () => {
    const d = await desk();
    const check = await read(await call(d, 'POST', '/v1/clients/messages/recipients', d.accountant, { filter: { kind: 'all' }, message: { bodies: { en: TEXT } } }));
    const res = await call(d, 'POST', '/v1/clients/messages', d.accountant, { message: { bodies: { en: TEXT } }, filter: { kind: 'all' }, confirmedIds: check.recipients.map((r: Loose) => r.profileId) }, idem());
    const sendId = (await read(res)).id as string;
    await drain(d);
    const messageId = (await d.store.accountantMessages.rowsOf(sendId))[0]!.messageId;
    for (const who of [d.owner, d.coOwner]) {
      const list = await read(await call(d, 'GET', '/v1/me/accountant-messages', who));
      expect(list).toMatchObject({ nextCursor: null, unread: 1 });
      expect(list.items).toHaveLength(1);
      expect(Object.keys(list.items[0]).sort()).toEqual(['accountantName', 'body', 'createdAt', 'id', 'readAt']);
      expect(list.items[0]).toMatchObject({ id: messageId, accountantName: 'Hadi Khatib', readAt: null });
      expect((await read(await call(d, 'GET', '/v1/me', who))).unreadAccountantMessages).toBe(1);
    }
    expect((await call(d, 'GET', `/v1/me/accountant-messages/${messageId}`, d.coOwner)).status).toBe(200);
    expect((await call(d, 'POST', `/v1/me/accountant-messages/${messageId}/read`, d.coOwner)).status).toBe(204);
    expect((await read(await call(d, 'GET', '/v1/me', d.coOwner))).unreadAccountantMessages).toBeUndefined();
    expect((await read(await call(d, 'GET', '/v1/me', d.owner))).unreadAccountantMessages).toBe(1);
    const thread = (await read(await call(d, 'GET', `/v1/threads?profileId=${d.book}`, d.coOwner))).threads[0];
    expect(thread.unread).toBe(false);
    const detail = await read(await call(d, 'GET', `/v1/clients/messages/${sendId}`, d.accountant));
    expect(detail.rows.find((r: Loose) => r.read)).toBeDefined();
    expect(detail.rows.filter((r: Loose) => r.read)).toHaveLength(1);
  });

  it('an id from a mail or push sent before S5a (the owner\'s own row) opens and reads its thread message, for that owner only', async () => {
    const d = await desk();
    const check = await read(await call(d, 'POST', '/v1/clients/messages/recipients', d.accountant, { filter: { kind: 'all' }, message: { bodies: { en: TEXT } } }));
    const res = await call(d, 'POST', '/v1/clients/messages', d.accountant, { message: { bodies: { en: TEXT } }, filter: { kind: 'all' }, confirmedIds: check.recipients.map((r: Loose) => r.profileId) }, idem());
    const sendId = (await read(res)).id as string;
    await drain(d);
    const messageId = (await d.store.accountantMessages.rowsOf(sendId))[0]!.messageId;
    // The co-owner's old per-owner row, as S1's backfill left it: its delivery names the thread message and the old id.
    const oldId = randomUUID();
    d.store.accountantMessages.seedLegacyForTests({ id: oldId, sendId, organizationId: d.book, recipientUserId: d.coOwner.userId, accountantUserId: d.accountant.userId, accountantName: 'Hadi Khatib', locale: 'en', body: 'old text', missingVars: [], createdAt: T0 }, messageId, [{ messageId, recipientUserId: d.coOwner.userId, channel: 'WHATSAPP', status: 'SKIPPED', reason: null, notBefore: null }], T0);
    const opened = await call(d, 'GET', `/v1/me/accountant-messages/${oldId}`, d.coOwner);
    expect(opened.status).toBe(200);
    // The id it was asked by, the thread message's text.
    const body = await read(opened);
    expect(body).toMatchObject({ id: oldId, readAt: null, accountantName: 'Hadi Khatib' });
    expect(body.body).not.toBe('old text');
    expect((await call(d, 'GET', `/v1/me/accountant-messages/${oldId}`, d.owner)).status).toBe(404);
    expect((await call(d, 'POST', `/v1/me/accountant-messages/${oldId}/read`, d.owner)).status).toBe(404);
    expect((await call(d, 'POST', `/v1/me/accountant-messages/${oldId}/read`, d.coOwner)).status).toBe(204);
    expect((await read(await call(d, 'GET', '/v1/me', d.coOwner))).unreadAccountantMessages).toBeUndefined();
    expect((await call(d, 'GET', `/v1/me/accountant-messages/${randomUUID()}`, d.coOwner)).status).toBe(404);
  });
});

// MUT-1814: «from your accountant» is the client's line; an accountant who also owns the book never gets it.
describe('an accountant who also owns the book gets no «from your accountant» push or mail (MUT-1814)', () => {
  const grantOwner = async (d: Desk, who: Person) => {
    const granted = await d.store.memberships.grantOwner(who.userId, d.book, T0, 5, { organizationId: d.book, actorType: 'USER', actorId: d.owner.userId, action: 'membership.owner_granted', entityType: 'membership', entityId: who.userId, requestId: null });
    expect(granted.kind).toBe('granted');
  };

  it('the writer who is also a co-owner of the book is not told «from your accountant»; the client still is', async () => {
    const d = await desk();
    await grantOwner(d, d.accountant);
    await call(d, 'POST', '/v1/push-devices', d.accountant, { platform: 'ios', token: 'acct-phone' });
    await call(d, 'POST', '/v1/push-devices', d.owner, { platform: 'ios', token: 'owner-phone' });
    const thread = await open(d);
    await accountantWrites(d, thread.id);
    await drain(d);
    expect(d.sender.deliveries.filter((p) => p.token === 'acct-phone')).toHaveLength(0);
    expect(d.h.transport.list({ to: d.accountant.email }).filter((m) => m.template === 'accountant-message')).toHaveLength(0);
    const client = d.sender.deliveries.filter((p) => p.token === 'owner-phone');
    expect(client).toHaveLength(1);
    expect(client[0]!.body).toBe('New message from Hadi Khatib');
  });

  it("another accountant of the book who also owns it gets neither push nor mail for the first accountant's message", async () => {
    const d = await desk();
    const second = await person(d.h, { displayName: 'Layla Accountant' });
    await shared(d.h, d.owner, d.book, second);
    await grantOwner(d, second);
    await call(d, 'POST', '/v1/push-devices', second, { platform: 'ios', token: 'second-phone' });
    const thread = await open(d);
    await accountantWrites(d, thread.id);
    await drain(d);
    expect(d.sender.deliveries.filter((p) => p.token === 'second-phone')).toHaveLength(0);
    expect(d.h.transport.list({ to: second.email }).filter((m) => m.template === 'accountant-message')).toHaveLength(0);
  });
});
