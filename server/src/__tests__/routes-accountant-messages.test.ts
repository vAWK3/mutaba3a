import pino from 'pino';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, ADMIN, businessOf, DAY, idem, JOB, json, ORIGIN, person, read, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-981 (epic MUT-977): sending accountant messages (now and scheduled), the minute dispatcher, per-client delivery on
 * app, push and email, retry, cancel, the monthly cap, mutes, and the client's own messages. ACCOUNTANT_MESSAGES off
 * answers 404 everywhere. Message text never reaches a log line.
 *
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
  owners: Person[];
  books: string[];
}

async function desk(n: number, over: { flag?: boolean; starter?: boolean; failToken?: string; moments?: AppDependencies['moments'] } = {}): Promise<Desk> {
  const store = new MemoryLedgerStore(over.starter ? { starterPlan: true } : undefined);
  const logs: string[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void logs.push(line) });
  const sender = new FakePushSender((d) => (over.failToken && d.token === over.failToken ? 'failed' : 'sent'));
  const push = createPushService({ store, sender, logger });
  const h = accountantHarness({ store, logger, push, accountantMessages: over.flag ?? true, vatPeriodReminders: true, ...(over.moments ? { moments: over.moments } : {}) });
  const accountant = await person(h, { displayName: 'Hadi Khatib' });
  const owners: Person[] = [];
  const books: string[] = [];
  for (let i = 0; i < n; i++) {
    const owner = await person(h, { displayName: `Owner ${i}` });
    const book = await businessOf(h, owner, `Book ${i}`);
    await shared(h, owner, book, accountant);
    owners.push(owner);
    books.push(book);
  }
  return { h, store, sender, logs, accountant, owners, books };
}

const call = (d: Desk, method: string, path: string, who: Person, body?: unknown, extra: Record<string, string> = {}) =>
  d.h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...extra } } : json(body, { ...who.auth, ...extra }, method));
const recipients = async (d: Desk, filter: unknown, message?: unknown, scheduledFor?: string) =>
  read(await call(d, 'POST', '/v1/clients/messages/recipients', d.accountant, { filter, ...(message ? { message } : {}), ...(scheduledFor ? { scheduledFor } : {}) }));
const send = (d: Desk, body: Record<string, unknown>) => call(d, 'POST', '/v1/clients/messages', d.accountant, { message: { bodies: { en: TEXT } }, ...body }, idem());
const dispatch = async (d: Desk): Promise<Loose> => read(await d.h.app.request('/jobs/v1/accountant-messages/dispatch', { method: 'POST', headers: JOB }));
/** Runs the job until a run does nothing (the send-now's own in-process dispatch included). */
async function drain(d: Desk): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    const s = await dispatch(d);
    if (s.sends === 0 && s.delivered.sent + s.delivered.failed + s.delivered.skipped === 0) return;
  }
}
const detail = async (d: Desk, id: string) => read(await call(d, 'GET', `/v1/clients/messages/${id}`, d.accountant));
const deliveryOf = (row: Loose, channel: string) => row.deliveries.find((x: Loose) => x.channel === channel);
const sendNow = async (d: Desk, filter: unknown = { kind: 'all' }, extra: Record<string, unknown> = {}) => {
  const check = await recipients(d, filter, { bodies: { en: TEXT } });
  const res = await send(d, { filter, confirmedIds: check.recipients.filter((r: Loose) => r.excluded === null).map((r: Loose) => r.profileId), ...extra });
  if (res.status !== 201) throw new Error(`send failed: ${res.status} ${await res.text()}`);
  return read(res);
};
const registerPhone = (d: Desk, who: Person, token: string) => call(d, 'POST', '/v1/push-devices', who, { platform: 'ios', token });

describe('the dark flag', () => {
  it('answers 404 on every route and the job while ACCOUNTANT_MESSAGES is off', async () => {
    const d = await desk(1, { flag: false });
    const id = '00000000-0000-4000-8000-000000000001';
    for (const [m, p, b] of [
      ['POST', '/v1/clients/messages/recipients', { filter: { kind: 'all' } }],
      ['POST', '/v1/clients/messages', { message: { bodies: { en: 'x' } }, filter: { kind: 'all' }, confirmedIds: [] }],
      ['GET', '/v1/clients/messages'],
      ['GET', `/v1/clients/messages/${id}`],
      ['POST', `/v1/clients/messages/${id}/cancel`, {}],
      ['POST', `/v1/clients/messages/${id}/messages/${id}/retry`, {}],
      ['GET', '/v1/me/accountant-messages'],
      ['GET', `/v1/me/accountant-messages/${id}`],
      ['POST', `/v1/me/accountant-messages/${id}/read`, {}],
      ['GET', '/v1/me/accountant-message-mutes'],
      ['PUT', `/v1/me/accountant-message-mutes/${id}`, { muted: true }],
    ] as [string, string, unknown?][]) {
      expect((await call(d, m, p, d.accountant, b, m === 'POST' && p === '/v1/clients/messages' ? idem() : {})).status, `${m} ${p}`).toBe(404);
    }
    expect((await d.h.app.request('/v1/mail-preferences/accountant-messages', json({ token: 'x' }, { origin: ORIGIN }))).status).toBe(404);
    expect((await d.h.app.request('/v1/mail-preferences/accountant-messages/unsubscribe?token=x', { method: 'POST' })).status).toBe(404);
    expect((await d.h.app.request('/jobs/v1/accountant-messages/dispatch', { method: 'POST', headers: JOB })).status).toBe(404);
  });

  it('only an accountant sends; the job needs its token', async () => {
    const d = await desk(1);
    expect((await call(d, 'POST', '/v1/clients/messages/recipients', d.owners[0]!, { filter: { kind: 'all' } })).status).toBe(404);
    expect((await d.h.app.request('/jobs/v1/accountant-messages/dispatch', { method: 'POST' })).status).toBe(401);
    // Anyone signed in reads their own (empty) list.
    expect(await read(await call(d, 'GET', '/v1/me/accountant-messages', d.owners[0]!))).toEqual({ items: [], nextCursor: null, unread: 0 });
  });
});

describe('the preview count is the count sent, for every filter', () => {
  /** Four client books: monthly, two-monthly, monthly with its October done, and one that files nothing. */
  async function vatDesk() {
    const d = await desk(4);
    const [a, b, c] = d.books as [string, string, string, string];
    await d.store.vatPeriods.setKind({ organizationId: a, kind: 'MONTHLY', userId: d.accountant.userId, at: T0 });
    await d.store.vatPeriods.setKind({ organizationId: b, kind: 'BIMONTHLY', userId: d.accountant.userId, at: T0 });
    await d.store.vatPeriods.setKind({ organizationId: c, kind: 'MONTHLY', userId: d.accountant.userId, at: T0 });
    await d.store.vatPeriods.announce({ organizationId: c, periodKey: '2026-M10', at: T0, followUpDueAt: new Date(T0.getTime() + 5 * DAY) });
    await d.store.vatPeriods.markDone({ organizationId: c, periodKey: '2026-M10', userId: d.owners[2]!.userId, at: T0 });
    return d;
  }

  for (const [label, filter, expected] of [
    ['all', { kind: 'all' }, [0, 1, 2, 3]],
    ['picked', 'PICK', [1, 3]],
    ['by VAT period', { kind: 'vatPeriod', periodKind: 'MONTHLY' }, [0, 2]],
    ['no receipts sent', { kind: 'noReceipts' }, [0, 1]],
  ] as [string, unknown, number[]][]) {
    it(label, async () => {
      const d = await vatDesk();
      const f = filter === 'PICK' ? { kind: 'pick', profileIds: [d.books[1], d.books[3]] } : filter;
      const check = await recipients(d, f, { bodies: { en: 'Hello {{clientName}}' } });
      expect(check.recipients.map((r: Loose) => r.profileId).sort()).toEqual(expected.map((i) => d.books[i]).sort());
      expect(check.count).toBe(expected.length);
      const res = await send(d, { message: { bodies: { en: 'Hello {{clientName}}' } }, filter: f, confirmedIds: check.recipients.map((r: Loose) => r.profileId) });
      expect(res.status).toBe(201);
      const created = await read(res);
      expect(created).toMatchObject({ recipientCount: expected.length, filter: f });
      await drain(d);
      const sent = await detail(d, created.id);
      expect(sent.status).toBe('SENT');
      expect(sent.rows.map((r: Loose) => r.profileId).sort()).toEqual(expected.map((i) => d.books[i]).sort());
      for (const i of expected) {
        const mine = await read(await call(d, 'GET', '/v1/me/accountant-messages', d.owners[i]!));
        expect(mine.items.map((m: Loose) => m.body)).toEqual([`Hello ⁨Owner ${i}⁩`]);
      }
    });
  }

  it('a list that changed since Check is refused (409 RECIPIENTS_CHANGED), and so is a revoked client', async () => {
    const d = await desk(2);
    const check = await recipients(d, { kind: 'all' });
    expect((await send(d, { filter: { kind: 'all' }, confirmedIds: [d.books[0]] })).status).toBe(409);
    // The owner of the second book ends the accountant's access between Check and Send.
    const grant = (await d.store.accountantGrants.listByOrganization(d.books[1]!)).find((g) => g.status === 'ACTIVE')!;
    await d.store.accountantGrants.revoke({ organizationId: d.books[1]!, grantId: grant.id, at: T0, auditFor: () => [] });
    const res = await send(d, { filter: { kind: 'all' }, confirmedIds: check.recipients.map((r: Loose) => r.profileId) });
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'RECIPIENTS_CHANGED', details: { count: 1 } });
  });

  it('a client book missing a variable goes only when named in sendAnyway', async () => {
    const d = await desk(2);
    await d.store.vatPeriods.setKind({ organizationId: d.books[0]!, kind: 'MONTHLY', userId: d.accountant.userId, at: T0 });
    const message = { bodies: { en: 'Due {{vatDueDate}}' } };
    const check = await recipients(d, { kind: 'all' }, message);
    expect(Object.fromEntries(check.recipients.map((r: Loose) => [r.profileId, r.missing]))).toEqual({ [d.books[0]!]: [], [d.books[1]!]: ['vatDueDate'] });
    const res = await send(d, { message, filter: { kind: 'all' }, confirmedIds: check.recipients.map((r: Loose) => r.profileId) });
    expect((await read(res)).recipientCount).toBe(1);
    const all = await call(d, 'POST', '/v1/clients/messages', d.accountant, { message, filter: { kind: 'all' }, confirmedIds: d.books, sendAnyway: [d.books[1]], scheduledFor: new Date(T0.getTime() + DAY).toISOString() }, idem());
    expect((await read(all)).recipientCount).toBe(2);
  });

  it('cadence: one message a client book a day; the next day it is offered again', async () => {
    const d = await desk(1);
    await sendNow(d);
    const again = await recipients(d, { kind: 'all' });
    expect(again).toMatchObject({ count: 0, recipients: [{ profileId: d.books[0], excluded: 'CADENCE_DAY' }] });
    expect((await recipients(d, { kind: 'all' }, undefined, new Date(T0.getTime() + DAY).toISOString())).count).toBe(1);
  });
});

describe('timing: now, scheduled, cancelled', () => {
  it('a scheduled send goes out within a minute of its time', async () => {
    const d = await desk(1);
    const at = new Date(T0.getTime() + HOUR);
    const created = await read(await send(d, { filter: { kind: 'all' }, confirmedIds: d.books, scheduledFor: at.toISOString() }));
    expect(created).toMatchObject({ status: 'SCHEDULED', scheduledFor: at.toISOString() });
    d.h.setNow(new Date(at.getTime() - MIN));
    await drain(d);
    expect((await detail(d, created.id)).status).toBe('SCHEDULED');
    expect(await read(await call(d, 'GET', '/v1/clients/messages?state=scheduled', d.accountant))).toMatchObject({ items: [{ id: created.id }] });
    d.h.setNow(new Date(at.getTime() + 30_000));
    await drain(d);
    expect((await detail(d, created.id)).status).toBe('SENT');
    expect((await read(await call(d, 'GET', '/v1/me/accountant-messages', d.owners[0]!))).items).toHaveLength(1);
  });

  it('a cancelled send never goes out; a sent one can\'t be cancelled', async () => {
    const d = await desk(1);
    const at = new Date(T0.getTime() + HOUR);
    const created = await read(await send(d, { filter: { kind: 'all' }, confirmedIds: d.books, scheduledFor: at.toISOString() }));
    const cancelled = await call(d, 'POST', `/v1/clients/messages/${created.id}/cancel`, d.accountant, {});
    expect(await read(cancelled)).toMatchObject({ status: 'CANCELLED' });
    d.h.setNow(new Date(at.getTime() + DAY));
    await drain(d);
    expect((await detail(d, created.id)).rows).toEqual([]);
    expect((await read(await call(d, 'GET', '/v1/me/accountant-messages', d.owners[0]!))).items).toEqual([]);
    const now = await sendNow(d);
    await drain(d);
    expect((await call(d, 'POST', `/v1/clients/messages/${now.id}/cancel`, d.accountant, {})).status).toBe(409);
  });

  it('a time in quiet hours or the past is refused', async () => {
    const d = await desk(1);
    const at = (iso: string) => send(d, { filter: { kind: 'all' }, confirmedIds: d.books, scheduledFor: iso });
    expect((await read(await at('2026-11-06T20:00:00Z'))).error.code).toBe('QUIET_HOURS');
    expect((await read(await at('2026-11-07T05:00:00Z'))).error.code).toBe('QUIET_HOURS');
    expect((await read(await at('2026-11-06T08:00:00Z'))).error.code).toBe('PAST');
  });

  it('sent at night: the app at once, push and email at 08:30', async () => {
    const d = await desk(2);
    await registerPhone(d, d.owners[0]!, 'tok-0');
    d.h.setNow(new Date('2026-11-06T20:00:00Z'));
    const created = await sendNow(d);
    await drain(d);
    const rows = (await detail(d, created.id)).rows;
    for (const row of rows) expect(deliveryOf(row, 'app').status).toBe('SENT');
    expect(deliveryOf(rows.find((r: Loose) => r.profileId === d.books[0])!, 'push')).toMatchObject({ status: 'PENDING', notBefore: '2026-11-07T06:30:00.000Z' });
    expect(deliveryOf(rows.find((r: Loose) => r.profileId === d.books[1])!, 'email')).toMatchObject({ status: 'PENDING', notBefore: '2026-11-07T06:30:00.000Z' });
    expect(d.sender.deliveries).toHaveLength(0);
    expect(d.h.transport.list({ to: d.owners[1]!.email }).filter((m) => m.template === 'accountant-message')).toHaveLength(0);
    d.h.setNow(new Date('2026-11-07T06:31:00Z'));
    await drain(d);
    expect(d.sender.deliveries).toHaveLength(1);
    expect(d.h.transport.list({ to: d.owners[1]!.email }).filter((m) => m.template === 'accountant-message')).toHaveLength(1);
    expect((await detail(d, created.id)).status).toBe('SENT');
  });
});

describe('a send held for the morning says so (MUT-1405)', () => {
  it('22:00: Check and the send carry the 08:30 hold, the client has it in the app at once, and the minute job leaves the send alone', async () => {
    const d = await desk(1);
    await registerPhone(d, d.owners[0]!, 'tok-0');
    d.h.setNow(new Date('2026-11-06T20:00:00Z'));
    const check = await recipients(d, { kind: 'all' }, { bodies: { en: TEXT } });
    expect(check.holdUntil).toBe('2026-11-07T06:30:00.000Z');
    const created = await sendNow(d);
    expect(created.holdUntil).toBe('2026-11-07T06:30:00.000Z');
    await drain(d);
    expect((await read(await call(d, 'GET', '/v1/me', d.owners[0]!))).unreadAccountantMessages).toBe(1);
    expect((await read(await call(d, 'GET', '/v1/me/accountant-messages', d.owners[0]!))).items).toHaveLength(1);
    expect((await detail(d, created.id)).holdUntil).toBe('2026-11-07T06:30:00.000Z');
    // Ten minutes and more on, the send is SENDING with only held rows: no claim, no work.
    d.h.setNow(new Date('2026-11-06T20:11:00Z'));
    expect(await dispatch(d)).toMatchObject({ sends: 0, messages: 0, delivered: { sent: 0, failed: 0, skipped: 0 } });
    d.h.setNow(new Date('2026-11-06T22:30:00Z'));
    expect((await dispatch(d)).sends).toBe(0);
    d.h.setNow(new Date('2026-11-07T06:31:00Z'));
    await drain(d);
    expect(d.sender.deliveries).toHaveLength(1);
    expect((await detail(d, created.id)).status).toBe('SENT');
  });

  it('12:00: nothing is held', async () => {
    const d = await desk(1);
    const check = await recipients(d, { kind: 'all' }, { bodies: { en: TEXT } });
    expect(check.holdUntil).toBeNull();
    expect((await sendNow(d)).holdUntil).toBeNull();
  });
});

describe('delivery per client', () => {
  it('push with a phone (the deck line only); email without one, from the accountant, with its way out; mute keeps the app', async () => {
    const d = await desk(3);
    await registerPhone(d, d.owners[0]!, 'tok-0');
    // The third client mutes this accountant's email.
    expect(await read(await call(d, 'GET', '/v1/me/accountant-message-mutes', d.owners[2]!))).toEqual({ items: [{ accountantUserId: d.accountant.userId, accountantName: 'Hadi Khatib', muted: false }] });
    expect((await call(d, 'PUT', `/v1/me/accountant-message-mutes/${d.accountant.userId}`, d.owners[2]!, { muted: true })).status).toBe(200);
    expect((await call(d, 'PUT', `/v1/me/accountant-message-mutes/${d.owners[0]!.userId}`, d.owners[2]!, { muted: true })).status).toBe(404);

    const check = await recipients(d, { kind: 'all' }, { bodies: { en: TEXT } });
    expect(d.books.map((b) => check.recipients.find((r: Loose) => r.profileId === b).channels)).toEqual([['app', 'push'], ['app', 'email'], ['app']]);
    const created = await sendNow(d);
    await drain(d);
    const rows = (await detail(d, created.id)).rows;
    const row = (i: number) => rows.find((r: Loose) => r.profileId === d.books[i])!;
    expect(row(0).deliveries.map((x: Loose) => `${x.channel} ${x.status} ${x.reason}`)).toEqual(['app SENT null', 'push SENT null', 'email SKIPPED HAS_PUSH']);
    expect(row(1).deliveries.map((x: Loose) => `${x.channel} ${x.status} ${x.reason}`)).toEqual(['app SENT null', 'push SKIPPED NO_DEVICE', 'email SENT null']);
    // MUT-1712: a mute stops push too.
    expect(row(2).deliveries.map((x: Loose) => `${x.channel} ${x.status} ${x.reason}`)).toEqual(['app SENT null', 'push SKIPPED MUTED', 'email SKIPPED MUTED']);

    // The lock screen: the sender's name (MUT-1815) and the message id, never the text or the reader's name.
    expect(d.sender.deliveries).toHaveLength(1);
    expect(d.sender.deliveries[0]).toMatchObject({ token: 'tok-0', title: 'MTB3A', body: 'New message from Hadi Khatib', data: { messageId: row(0).messageId, kind: 'accountant_message' } });
    expect(JSON.stringify(d.sender.deliveries[0])).not.toMatch(/Owner|receipts/);

    const [mail] = d.h.transport.list({ to: d.owners[1]!.email }).filter((m) => m.template === 'accountant-message');
    expect(mail).toMatchObject({ subject: 'A message from Hadi Khatib', replyTo: d.accountant.email });
    expect(mail!.text).toContain('Hello ⁨Owner 1⁩, please send the receipts');
    expect(mail!.headers?.['List-Unsubscribe']).toMatch(/\/v1\/mail-preferences\/accountant-messages\/unsubscribe\?token=/);
    expect(d.h.transport.list({ to: d.owners[2]!.email }).filter((m) => m.template === 'accountant-message')).toHaveLength(0);
    expect((await read(await call(d, 'GET', '/v1/me/accountant-messages', d.owners[2]!))).items).toHaveLength(1);
  });

  it('MUT-2916: a co-owner sees and mutes the accountant for themselves only; a team member cannot', async () => {
    const d = await desk(1);
    const mutesOf = async (who: Person) => (await read(await call(d, 'GET', '/v1/me/accountant-message-mutes', who))).items;
    const mute = (who: Person, muted: boolean) => call(d, 'PUT', `/v1/me/accountant-message-mutes/${d.accountant.userId}`, who, { muted });
    const row = (muted: boolean) => ({ accountantUserId: d.accountant.userId, accountantName: 'Hadi Khatib', muted });

    // On the team, not an owner: nothing to see, nothing to mute.
    const staff = await person(d.h, { displayName: 'Nour' });
    await d.store.memberships.grant(staff.userId, d.books[0]!, T0);
    await reroleMember(d.store, staff.userId, d.books[0]!, 'BOOKKEEPER');
    expect(await mutesOf(staff)).toEqual([]);
    expect((await mute(staff, true)).status).toBe(404);

    const coOwner = await person(d.h, { displayName: 'Lina Haddad' });
    const added = await d.h.app.request(`/admin/v1/users/${coOwner.userId}/memberships`, json({ organizationId: d.books[0], role: 'OWNER' }, ADMIN));
    expect(added.status, await added.clone().text()).toBe(201);
    expect(await mutesOf(coOwner)).toEqual([row(false)]);
    expect((await mute(coOwner, true)).status).toBe(200);
    expect(await mutesOf(coOwner)).toEqual([row(true)]);

    // The other owner still gets the message by email.
    expect(await mutesOf(d.owners[0]!)).toEqual([row(false)]);
    await sendNow(d);
    await drain(d);
    const mailed = (who: Person) => d.h.transport.list({ to: who.email }).filter((m) => m.template === 'accountant-message');
    expect(mailed(d.owners[0]!)).toHaveLength(1);
    expect(mailed(coOwner)).toHaveLength(0);

    expect((await mute(coOwner, false)).status).toBe(200);
    expect(await mutesOf(coOwner)).toEqual([row(false)]);
    // No longer a co-owner, and never muted: off the list.
    await d.store.memberships.revoke(coOwner.userId, d.books[0]!);
    expect(await mutesOf(coOwner)).toEqual([]);
    expect((await mute(coOwner, true)).status).toBe(404);
  });

  it('the mail\'s link mutes one accountant: the page reads first, then mutes; one click mutes too', async () => {
    const d = await desk(1);
    await sendNow(d);
    await drain(d);
    const [mail] = d.h.transport.list({ to: d.owners[0]!.email }).filter((m) => m.template === 'accountant-message');
    const token = /mail-off\?mail=accountant-messages#([A-Za-z0-9_.-]+)/.exec(mail!.text)![1]!;
    const page = (body: unknown) => d.h.app.request('/v1/mail-preferences/accountant-messages', json(body, { origin: ORIGIN }));
    expect(await read(await page({ token }))).toEqual({ accountantName: 'Hadi Khatib', muted: false });
    expect((await d.h.app.request('/v1/mail-preferences/accountant-messages', json({ token, muted: true }, { origin: 'https://evil.example' }))).status).toBe(403);
    expect(await read(await page({ token, muted: true }))).toEqual({ accountantName: 'Hadi Khatib', muted: true });
    expect((await page({ token: `${token}x` })).status).toBe(404);
    await page({ token, muted: false });
    const oneClick = /<([^>]+)>/.exec(mail!.headers!['List-Unsubscribe']!)![1]!.replace(ORIGIN, '');
    expect(await read(await d.h.app.request(oneClick, { method: 'POST' }))).toEqual({ accountantName: 'Hadi Khatib', muted: true });
    expect((await read(await call(d, 'GET', '/v1/me/accountant-message-mutes', d.owners[0]!))).items[0].muted).toBe(true);
  });

  it('retrying one client sends to that client only; a suppressed address is not retried', async () => {
    const d = await desk(3, { failToken: 'tok-bad' });
    await registerPhone(d, d.owners[0]!, 'tok-bad');
    await registerPhone(d, d.owners[1]!, 'tok-good');
    await d.store.email.suppress({ email: d.owners[2]!.email, reason: 'BOUNCE' as never, eventId: 'evt', at: T0 });
    const created = await sendNow(d);
    await drain(d);
    const rows = (await detail(d, created.id)).rows;
    const row = (i: number) => rows.find((r: Loose) => r.profileId === d.books[i])!;
    expect(deliveryOf(row(0), 'push')).toMatchObject({ status: 'FAILED', reason: 'PROVIDER_ERROR' });
    expect(row(0).retryable).toBe(true);
    expect(deliveryOf(row(2), 'email')).toMatchObject({ status: 'FAILED', reason: 'SUPPRESSED' });
    expect(row(2).retryable).toBe(false);
    expect((await call(d, 'POST', `/v1/clients/messages/${created.id}/messages/${row(2).messageId}/retry`, d.accountant, {})).status).toBe(409);
    expect((await call(d, 'POST', `/v1/clients/messages/${created.id}/messages/${row(1).messageId}/retry`, d.accountant, {})).status).toBe(409);
    const before = d.sender.deliveries.map((x) => x.token);
    expect((await call(d, 'POST', `/v1/clients/messages/${created.id}/messages/${row(0).messageId}/retry`, d.accountant, {})).status).toBe(204);
    await drain(d);
    expect(d.sender.deliveries.map((x) => x.token).slice(before.length)).toEqual(['tok-bad']);
    expect(d.h.transport.list({ to: d.owners[2]!.email }).filter((m) => m.template === 'accountant-message')).toHaveLength(0);
  });
});

describe('the monthly cap', () => {
  it('over the plan\'s limit: 409 PLAN_LIMIT (MUT-733 shape), nothing sent', async () => {
    const d = await desk(2, { starter: true });
    await d.store.planLimits.apply({ changes: [{ plan: 'starter', field: 'accountantMessagesPerMonth', value: 1, previousValue: 100, effectiveFrom: new Date(T0.getTime() - DAY) }], cancel: [], createdBy: 'test', batchId: '00000000-0000-4000-8000-0000000000aa', at: new Date(T0.getTime() - DAY) });
    const check = await recipients(d, { kind: 'all' });
    expect(check.cap).toEqual({ used: 0, scheduledThisMonth: 0, limit: 1, after: 2 });
    const res = await send(d, { filter: { kind: 'all' }, confirmedIds: d.books });
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'accountantMessages', plan: 'starter', nextPlan: 'solo', used: 0, cap: 1, resetsOn: '2026-12-01' } });
    expect((await send(d, { filter: { kind: 'pick', profileIds: [d.books[0]] }, confirmedIds: [d.books[0]] })).status).toBe(201);
    await drain(d);
    expect((await recipients(d, { kind: 'pick', profileIds: [d.books[1]] })).cap).toEqual({ used: 1, scheduledThisMonth: 0, limit: 1, after: 2 });
  });
});

describe('what the client reads', () => {
  it('only their own; no field names anyone else; read once; the unread count on /v1/me', async () => {
    const d = await desk(2);
    await sendNow(d);
    await drain(d);
    const a = await read(await call(d, 'GET', '/v1/me/accountant-messages', d.owners[0]!));
    const b = await read(await call(d, 'GET', '/v1/me/accountant-messages', d.owners[1]!));
    expect(a.unread).toBe(1);
    expect(Object.keys(a.items[0]).sort()).toEqual(['accountantName', 'body', 'createdAt', 'id', 'readAt']);
    expect(a.items[0]).toMatchObject({ accountantName: 'Hadi Khatib', body: 'Hello ⁨Owner 0⁩, please send the receipts.', readAt: null });
    expect(JSON.stringify(a)).not.toContain('Owner 1');
    expect((await call(d, 'GET', `/v1/me/accountant-messages/${b.items[0].id}`, d.owners[0]!)).status).toBe(404);
    expect((await call(d, 'POST', `/v1/me/accountant-messages/${b.items[0].id}/read`, d.owners[0]!, {})).status).toBe(404);
    expect((await read(await call(d, 'GET', '/v1/me', d.owners[0]!))).unreadAccountantMessages).toBe(1);
    expect((await call(d, 'POST', `/v1/me/accountant-messages/${a.items[0].id}/read`, d.owners[0]!, {})).status).toBe(204);
    expect((await read(await call(d, 'GET', `/v1/me/accountant-messages/${a.items[0].id}`, d.owners[0]!))).readAt).not.toBeNull();
    expect((await read(await call(d, 'GET', '/v1/me', d.owners[0]!))).unreadAccountantMessages).toBeUndefined();
    expect((await read(await call(d, 'GET', '/v1/me', d.owners[1]!))).unreadAccountantMessages).toBe(1);
  });

  it('pages newest first', async () => {
    const d = await desk(1);
    for (let day = 0; day < 3; day++) {
      d.h.setNow(new Date(T0.getTime() + day * DAY));
      await sendNow(d);
      await drain(d);
    }
    const p1 = await read(await call(d, 'GET', '/v1/me/accountant-messages?limit=2', d.owners[0]!));
    expect(p1.items).toHaveLength(2);
    const p2 = await read(await call(d, 'GET', `/v1/me/accountant-messages?limit=2&cursor=${p1.nextCursor}`, d.owners[0]!));
    expect(p2).toMatchObject({ items: [expect.anything()], nextCursor: null });
    expect(new Date(p1.items[0].createdAt).getTime()).toBeGreaterThan(new Date(p2.items[0].createdAt).getTime());
  });
});

describe('logs', () => {
  it('never carry the message text, a name or an address', async () => {
    const d = await desk(2);
    await registerPhone(d, d.owners[0]!, 'tok-0');
    const secret = 'Hello {{clientName}}, the secret word is pomegranate.';
    const check = await recipients(d, { kind: 'all' }, { bodies: { en: secret } });
    await send(d, { message: { bodies: { en: secret } }, filter: { kind: 'all' }, confirmedIds: check.recipients.map((r: Loose) => r.profileId) });
    await drain(d);
    const all = d.logs.join('\n');
    expect(all).toContain('accountant_message_send_created');
    expect(all).not.toContain('pomegranate');
    expect(all).not.toContain('Owner 1');
    expect(all).not.toContain(d.owners[1]!.email);
  });
});

describe('send me a test (MUT-1189)', () => {
  const test = (d: Desk, body: Record<string, unknown>, who: Person = d.accountant) => call(d, 'POST', '/v1/clients/messages/test', who, body);
  const mails = (d: Desk, to: string) => d.h.transport.list({ to }).filter((m) => m.template === 'accountant-message');

  it('fills the message for that client book and mails it to the accountant at once (no phone); stored nowhere but a usage event (MUT-1715)', async () => {
    const d = await desk(2);
    const res = await test(d, { bodies: { en: TEXT }, profileId: d.books[0] });
    expect(res.status).toBe(201);
    const out = await read(res);
    expect(out).toMatchObject({ locale: expect.any(String), missing: [], channels: ['email'] });
    // Mailed before the answer, filled with the client's name; no dispatcher run needed, nobody else got anything.
    const sent = mails(d, d.accountant.email);
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0])).toContain('Owner 0');
    for (const o of d.owners) expect(mails(d, o.email)).toHaveLength(0);
    // In no list: not the accountant's, not a client's, not a conversation.
    expect(await read(await call(d, 'GET', '/v1/me/accountant-messages', d.accountant))).toMatchObject({ items: [], unread: 0 });
    for (const o of d.owners) expect(await read(await call(d, 'GET', '/v1/me/accountant-messages', o))).toMatchObject({ items: [], unread: 0 });
    expect(await d.store.support.accountantMessagesOf({ organizationIds: d.books, limit: 10, before: null })).toEqual([]);
    expect(d.store.accountantMessages.legacyRowCountForTests()).toBe(0);
    // Its record: one ACCOUNTANT_MESSAGE_TEST usage event, on no meter.
    expect(d.store.usage.allEvents().filter((e) => e.kind === 'ACCOUNTANT_MESSAGE_TEST')).toMatchObject([{ subjectKey: `user:${d.accountant.userId}`, organizationId: d.books[0], entityKey: out.messageId }]);
    await drain(d);
    expect(mails(d, d.accountant.email)).toHaveLength(1);
    // Not a send: no send rows, no cap use.
    expect(await read(await call(d, 'GET', '/v1/clients/messages', d.accountant))).toMatchObject({ items: [] });
    const cap = (await recipients(d, { kind: 'all' }, { bodies: { en: TEXT } })).cap;
    expect(cap).toMatchObject({ used: 0, scheduledThisMonth: 0 });
  });

  it('a phone gets the push instead of the email; a template and a language work', async () => {
    const d = await desk(1);
    await registerPhone(d, d.accountant, 'tok-acc');
    const tpl = await read(await call(d, 'POST', '/v1/clients/message-templates', d.accountant, { name: 'Receipts', bodies: { ar: 'مرحبا {{clientName}}', en: TEXT } }));
    const res = await test(d, { templateId: tpl.id, profileId: d.books[0], locale: 'ar' });
    expect(res.status).toBe(201);
    expect(await read(res)).toMatchObject({ locale: 'ar', channels: ['push'] });
    expect(d.sender.deliveries).toHaveLength(1);
    expect(d.sender.deliveries[0]).toMatchObject({ token: 'tok-acc', data: { kind: 'accountant_message' } });
    expect(mails(d, d.accountant.email)).toHaveLength(0);
  });

  it('is not a send at night: it goes at once', async () => {
    const d = await desk(1);
    d.h.setNow(new Date('2026-11-06T20:00:00Z'));
    await test(d, { bodies: { en: TEXT }, profileId: d.books[0] });
    expect(mails(d, d.accountant.email)).toHaveLength(1);
  });

  it('20 a day, then 429; the next day again; checks as save checks', async () => {
    const d = await desk(1);
    for (let i = 0; i < 20; i++) expect((await test(d, { bodies: { en: TEXT }, profileId: d.books[0] })).status).toBe(201);
    const over = await test(d, { bodies: { en: TEXT }, profileId: d.books[0] });
    expect(over.status).toBe(429);
    expect((await read(over)).error.code).toBe('RATE_LIMITED');
    // Sends are counted apart.
    const check = await recipients(d, { kind: 'all' }, { bodies: { en: TEXT } });
    expect((await send(d, { filter: { kind: 'all' }, confirmedIds: check.recipients.map((r: Loose) => r.profileId) })).status).toBe(201);
    d.h.setNow(new Date(T0.getTime() + DAY));
    expect((await test(d, { bodies: { en: TEXT }, profileId: d.books[0] })).status).toBe(201);
    expect((await read(await test(d, { bodies: { en: 'Pay {{unknown}}' }, profileId: d.books[0] }))).error.code).toBe('UNKNOWN_VARIABLE');
    expect((await test(d, { profileId: d.books[0] })).status).toBe(422);
  });

  it('404 for a non-accountant, a book that is not yours, someone else\'s template; never logs the text', async () => {
    const d = await desk(1);
    expect((await test(d, { bodies: { en: TEXT }, profileId: d.books[0] }, d.owners[0]!)).status).toBe(404);
    const stranger = await person(d.h, { displayName: 'Stranger' });
    const theirs = await businessOf(d.h, stranger, 'Not shared');
    expect((await test(d, { bodies: { en: TEXT }, profileId: theirs })).status).toBe(404);
    expect((await test(d, { templateId: '00000000-0000-4000-8000-000000000009', profileId: d.books[0] })).status).toBe(404);
    const secret = 'Hello {{clientName}}, the secret word is pomegranate.';
    await test(d, { bodies: { en: secret }, profileId: d.books[0] });
    await drain(d);
    const all = d.logs.join('\n');
    expect(all).toContain('accountant_message_test_sent');
    expect(all).not.toContain('pomegranate');
    expect(all).not.toContain('Owner 0');
  });

  it('is off with the flag', async () => {
    const d = await desk(1, { flag: false });
    expect((await test(d, { bodies: { en: TEXT }, profileId: d.books[0] })).status).toBe(404);
  });
});

describe('the push is a ledger row and spends the push budget (MUT-1247, ADR-441)', () => {
  const planOf = async (d: Desk, who: Person): Promise<Loose> => {
    const res = await call(d, 'GET', '/v1/me/moments/push-plan', who);
    expect(res.status).toBe(200);
    return read(res);
  };
  const pushRows = (d: Desk, who: Person) => d.store.moments.eventsOf(who.userId, new Date(0));

  it('AC1/AC3: a delivered accountant push is one `sent` row; held ones are planned until they go, then counted as sent', async () => {
    const d = await desk(2, { moments: { engine: true, budget: DEFAULT_MOMENTS_BUDGET } });
    await registerPhone(d, d.owners[0]!, 'tok-0');
    d.h.setNow(new Date('2026-11-06T20:00:00Z'));
    await sendNow(d);
    await drain(d);
    expect(await pushRows(d, d.owners[0]!)).toEqual([]);
    expect(await planOf(d, d.owners[0]!)).toMatchObject({ pushLeft: 1, sentThisWeek: 0, serverSentThisWeek: 0, serverPushesPlanned: [{ at: '2026-11-07T06:30:00.000Z', momentId: 'push.accountant_message' }] });
    // The second client has no phone: its push was skipped, nothing is held for it.
    expect((await planOf(d, d.owners[1]!)).serverPushesPlanned).toEqual([]);

    d.h.setNow(new Date('2026-11-07T06:31:00Z'));
    await drain(d);
    await drain(d);
    const rows = await pushRows(d, d.owners[0]!);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ momentId: 'push.accountant_message', class: 'accountant', kind: 'sent', channel: 'push_server' });
    expect(await planOf(d, d.owners[0]!)).toMatchObject({ pushLeft: 0, sentThisWeek: 1, serverSentThisWeek: 1, serverPushesPlanned: [] });
  });

  it('AC4: a person whose push budget is spent still gets the accountant push, and it spends', async () => {
    const d = await desk(1, { moments: { engine: true, budget: DEFAULT_MOMENTS_BUDGET } });
    await registerPhone(d, d.owners[0]!, 'tok-0');
    const at = d.h.now();
    for (let i = 1; i <= 3; i++) {
      await d.store.moments.record([{ userId: d.owners[0]!.userId, profileId: null, momentId: 'push.reminder', class: 'service', kind: 'sent', channel: 'push_local', answer: null, interrupting: false, at: new Date(at.getTime() - i * 2 * 3_600_000), clientEventId: `local-push-${i}`, meta: null }]);
    }
    expect((await planOf(d, d.owners[0]!)).pushLeft).toBe(0);
    await sendNow(d);
    await drain(d);
    expect(d.sender.deliveries).toHaveLength(1);
    expect(await planOf(d, d.owners[0]!)).toMatchObject({ sentThisWeek: 4, serverSentThisWeek: 1 });
  });

  it('AC4: MOMENTS_ACCOUNTANT_SPENDS off records the push and counts nothing, plans nothing', async () => {
    const d = await desk(1, { moments: { engine: true, budget: { ...DEFAULT_MOMENTS_BUDGET, accountantSpends: false } } });
    await registerPhone(d, d.owners[0]!, 'tok-0');
    d.h.setNow(new Date('2026-11-06T20:00:00Z'));
    await sendNow(d);
    await drain(d);
    expect((await planOf(d, d.owners[0]!)).serverPushesPlanned).toEqual([]);
    d.h.setNow(new Date('2026-11-07T06:31:00Z'));
    await drain(d);
    expect(await pushRows(d, d.owners[0]!)).toHaveLength(1);
    expect(await planOf(d, d.owners[0]!)).toMatchObject({ pushLeft: 1, sentThisWeek: 0, serverSentThisWeek: 0 });
  });

  it('works with MOMENTS_ENGINE off: the ledger is still written', async () => {
    const d = await desk(1);
    await registerPhone(d, d.owners[0]!, 'tok-0');
    await sendNow(d);
    await drain(d);
    expect(await pushRows(d, d.owners[0]!)).toHaveLength(1);
  });

  it('`days` narrows what is planned', async () => {
    const d = await desk(1, { moments: { engine: true, budget: DEFAULT_MOMENTS_BUDGET } });
    await registerPhone(d, d.owners[0]!, 'tok-0');
    d.h.setNow(new Date('2026-11-06T20:00:00Z'));
    await sendNow(d);
    await drain(d);
    // Due in 10.5 hours: inside one day.
    expect((await read(await call(d, 'GET', '/v1/me/moments/push-plan?days=1', d.owners[0]!))).serverPushesPlanned).toHaveLength(1);
  });
});

// MUT-1814: «from your accountant» is the client's line; a broadcast never pushes or mails it to an accountant who owns the book.
describe('a broadcast to a book the accountant also owns (MUT-1814)', () => {
  it('the sender who co-owns the book gets the app row only; the client gets the push', async () => {
    const d = await desk(1);
    const granted = await d.store.memberships.grantOwner(d.accountant.userId, d.books[0]!, T0, 5, { organizationId: d.books[0]!, actorType: 'USER', actorId: d.owners[0]!.userId, action: 'membership.owner_granted', entityType: 'membership', entityId: d.accountant.userId, requestId: null });
    expect(granted.kind).toBe('granted');
    await registerPhone(d, d.accountant, 'acct-phone');
    await registerPhone(d, d.owners[0]!, 'owner-phone');
    await sendNow(d);
    await drain(d);
    expect(d.sender.deliveries.filter((p) => p.token === 'acct-phone')).toHaveLength(0);
    expect(d.h.transport.list({ to: d.accountant.email }).filter((m) => m.template === 'accountant-message')).toHaveLength(0);
    expect(d.sender.deliveries.filter((p) => p.token === 'owner-phone').map((p) => p.body)).toEqual(['New message from Hadi Khatib']);
  });
});

// MUT-1815: the client's push and mail name the office (here the office name set for messages) instead of the accountant.
describe('the client reads the office by name (MUT-1815)', () => {
  it('an office name set for messages names the push and the mail; never the text', async () => {
    const d = await desk(2);
    expect((await call(d, 'PUT', '/v1/clients/message-settings', d.accountant, { officeName: 'Khatib & Co' })).status).toBe(200);
    await registerPhone(d, d.owners[0]!, 'owner-phone');
    await sendNow(d);
    await drain(d);
    const [push] = d.sender.deliveries.filter((p) => p.token === 'owner-phone');
    expect(push!.body).toBe('New message from Khatib & Co');
    expect(push!.body).not.toMatch(/receipts/);
    const [mail] = d.h.transport.list({ to: d.owners[1]!.email }).filter((m) => m.template === 'accountant-message');
    expect(mail!.subject).toBe('A message from Khatib & Co');
  });
});
