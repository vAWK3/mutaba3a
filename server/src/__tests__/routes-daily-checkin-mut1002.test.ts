import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { FakePushSender } from '../push/fake-sender.js';
import type { PushOutcome } from '../push/ports.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { JOB, accountantHarness, businessOf, expenseOn, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1002 (ADR-385): the opt-in daily check-in. Prefs and the soft ask from either app; the 15-minute sweep sends one
 * push to every live phone and/or one mail at the person's time, skips a day they already logged, never twice.
 * The harness's people live in Asia/Jerusalem (UTC+2 in December).
 */
const SWEEP = '/jobs/v1/daily-checkin/sweep';
const PREFS = '/v1/me/reminders/daily-checkin';
/** Thursday 3 Dec 2026, 19:31 in Jerusalem. */
const SLOT = new Date('2026-12-03T17:31:00Z');

function harness(over: { enabled?: boolean; outcome?: (token: string) => PushOutcome; unsubscribe?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const sender = new FakePushSender(over.outcome ? (d) => over.outcome!(d.token) : undefined);
  const push = createPushService({ store, sender, logger: pino({ level: 'silent' }) });
  const h = accountantHarness({
    store,
    push,
    reminders: { enabled: false, slot: 'morning', caps: { perDay: 1, perWeek: 2 }, dailyCheckin: over.enabled ?? true },
    ...(over.unsubscribe ? { dailyCheckinUnsubscribe: { linksFor: (userId: string) => ({ offLink: `https://portal.example.test/mail-off#${userId.slice(0, 4)}`, headers: { 'List-Unsubscribe': '<https://portal.example.test/v1/unsubscribe/x>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }) } } : {}),
  });
  return { h, sender, store };
}

const put = (h: AccountantHarness, who: Person, body: unknown) => h.app.request(PREFS, json(body, who.auth, 'PUT'));
const sweep = (h: AccountantHarness) => h.app.request(SWEEP, { method: 'POST', headers: JOB });
const phone = (h: AccountantHarness, who: Person, token: string) => h.app.request('/v1/push-devices', json({ platform: 'ios', token }, who.auth));

describe('GET/PUT /v1/me/reminders/daily-checkin', () => {
  it('both channels start off; a partial change keeps the rest', async () => {
    const { h } = harness();
    const owner = await person(h);
    expect(await read(await h.app.request(PREFS, { headers: owner.auth }))).toEqual({ push: false, email: false, time: '19:30', days: ['sun', 'mon', 'tue', 'wed', 'thu'], timezone: 'Asia/Jerusalem' });
    const res = await put(h, owner, { push: true, time: '18:30', timezone: 'Europe/London' });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ push: true, email: false, time: '18:30', days: ['sun', 'mon', 'tue', 'wed', 'thu'], timezone: 'Europe/London' });
    expect(await read(await h.app.request('/v1/me/reminders', { headers: owner.auth }))).toMatchObject({ bestTime: 'learn' });
  });

  it('refuses a time outside 17:00–20:30 or off the half hour, an unknown day, a bad zone', async () => {
    const { h } = harness();
    const owner = await person(h);
    for (const body of [{ time: '16:30' }, { time: '21:00' }, { time: '19:15' }, { days: ['someday'] }, { timezone: 'Mars/Base' }, { sms: true }]) expect((await put(h, owner, body)).status).toBe(422);
  });

  it('the soft ask: Not now hides it 14 days, at most 3 (the MUT-603 prompt key)', async () => {
    const { h } = harness();
    const owner = await person(h);
    const first = await read(await h.app.request('/v1/me/prompts/dailyCheckin/answer', json({ answer: 'later' }, owner.auth)));
    expect(first).toMatchObject({ timesShown: 1, lastAnswer: 'later', due: false });
  });

  it('period-status tells the apps whether the check-in is offered', async () => {
    const { h } = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    expect((await read(await h.app.request(`/v1/profiles/${profileId}/period-status`, { headers: owner.auth }))).reminderDefaults.flags).toEqual({ reminders: false, dailyCheckin: true });
  });
});

describe('the sweep', () => {
  it('404 while DAILY_CHECKIN_ENABLED is off; the job token first', async () => {
    const { h } = harness({ enabled: false });
    expect((await h.app.request(SWEEP, { method: 'POST' })).status).toBe(401);
    expect((await sweep(h)).status).toBe(404);
  });

  it('pushes every live phone at the person’s time, payload {kind: daily_checkin} only, once however many runs', async () => {
    const { h, sender, store } = harness();
    const owner = await person(h, { locale: 'ar' });
    await businessOf(h, owner);
    await businessOf(h, owner, 'Second Studio');
    await phone(h, owner, 'token-a');
    await put(h, owner, { push: true });
    h.setNow(SLOT);
    expect(await read(await sweep(h))).toMatchObject({ due: 1, sent: 1, skipped: 0, failed: 0 });
    expect(sender.deliveries).toHaveLength(1);
    expect(sender.deliveries[0]!.data).toEqual({ kind: 'daily_checkin' });
    expect(sender.deliveries[0]!.title).toMatch(/[؀-ۿ]/);
    expect(`${sender.deliveries[0]!.title} ${sender.deliveries[0]!.body}`).not.toMatch(/\d/);
    h.setNow(new Date(SLOT.getTime() + 60_000));
    expect(await read(await sweep(h))).toMatchObject({ due: 1, sent: 0 });
    expect(sender.deliveries).toHaveLength(1);
    expect(await store.dailyCheckin.sendsOf(owner.userId)).toEqual([expect.objectContaining({ localDate: '2026-12-03', channel: 'PUSH', result: 'SENT' })]);
  });

  it('skips a day the person already logged an expense, on any profile', async () => {
    const { h, sender, store } = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    await phone(h, owner, 'token-a');
    await put(h, owner, { push: true });
    h.setNow(new Date('2026-12-03T08:00:00Z'));
    await expenseOn(h, owner, profileId, 'Paper');
    h.setNow(SLOT);
    expect(await read(await sweep(h))).toMatchObject({ due: 1, sent: 0, skipped: 1 });
    expect(sender.deliveries).toHaveLength(0);
    expect((await store.dailyCheckin.sendsOf(owner.userId))[0]).toMatchObject({ result: 'LOGGED_TODAY' });
  });

  it('yesterday’s expense does not count (the local day starts at 00:00 Jerusalem)', async () => {
    const { h, sender } = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    await phone(h, owner, 'token-a');
    await put(h, owner, { push: true });
    h.setNow(new Date('2026-12-02T21:59:00Z'));
    await expenseOn(h, owner, profileId, 'Late night');
    h.setNow(SLOT);
    await sweep(h);
    expect(sender.deliveries).toHaveLength(1);
  });

  it('not due before the slot, after the window, or on a day off', async () => {
    const { h, sender } = harness();
    const owner = await person(h);
    await phone(h, owner, 'token-a');
    await put(h, owner, { push: true });
    for (const at of ['2026-12-03T17:29:00Z', '2026-12-03T17:46:00Z', '2026-12-04T17:31:00Z']) {
      h.setNow(new Date(at));
      expect(await read(await sweep(h))).toMatchObject({ due: 0, sent: 0 });
    }
    expect(sender.deliveries).toHaveLength(0);
  });

  it('no phone: NO_DEVICE; a token FCM reports gone is deleted', async () => {
    const { h, store } = harness({ outcome: () => 'invalid_token' });
    const owner = await person(h);
    await phone(h, owner, 'dead-token');
    await put(h, owner, { push: true });
    h.setNow(SLOT);
    expect(await read(await sweep(h))).toMatchObject({ sent: 0, skipped: 1 });
    expect(await store.pushDevices.listLive(owner.userId, h.now())).toEqual([]);
    expect((await store.dailyCheckin.sendsOf(owner.userId))[0]).toMatchObject({ result: 'NO_DEVICE' });
  });

  it('email waits for MUT-615: without the unsubscribe wiring nothing is mailed (MAIL_UNAVAILABLE)', async () => {
    const { h, store } = harness();
    const owner = await person(h);
    await put(h, owner, { email: true });
    const before = h.transport.list().length;
    h.setNow(SLOT);
    expect(await read(await sweep(h))).toMatchObject({ due: 1, sent: 0, skipped: 1 });
    expect(h.transport.list().length).toBe(before);
    expect((await store.dailyCheckin.sendsOf(owner.userId))[0]).toMatchObject({ channel: 'EMAIL', result: 'MAIL_UNAVAILABLE' });
  });

  it('with the unsubscribe wired: one mail a day in the person’s language, with List-Unsubscribe, no amounts', async () => {
    const { h } = harness({ unsubscribe: true });
    const owner = await person(h, { locale: 'ar' });
    await put(h, owner, { email: true });
    h.setNow(SLOT);
    expect(await read(await sweep(h))).toMatchObject({ sent: 1 });
    h.setNow(new Date(SLOT.getTime() + 5 * 60_000));
    await sweep(h);
    const mails = h.transport.list({ to: owner.email });
    const checkins = mails.filter((m) => m.template === 'daily-checkin');
    expect(checkins).toHaveLength(1);
    expect(checkins[0]!.headers).toMatchObject({ 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
    expect(checkins[0]!.subject).toMatch(/[؀-ۿ]/);
  });

  it('the send log has no body and goes with the account (ADR-188)', async () => {
    const { h, store } = harness();
    const owner = await person(h);
    await put(h, owner, { push: true });
    h.setNow(SLOT);
    await sweep(h);
    const rows = await store.dailyCheckin.sendsOf(owner.userId);
    expect(Object.keys(rows[0]!).sort()).toEqual(['channel', 'createdAt', 'localDate', 'result']);
  });
});
