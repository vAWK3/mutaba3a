import { describe, expect, it } from 'vitest';
import { CALL_REMINDER_LEAD_MS, isBookingLink, offerCall, phoneOf, quarterOf, suggestedCallSlots } from '../support/calls.js';
import { SILENT_SUPPORT_EVENTS, type SupportEvents } from '../support/service.js';
import { DEFAULT_SUPPORT_SETTINGS } from '../support/settings.js';
import type { PushRequest } from '../push/ports.js';
import type { PushService } from '../push/service.js';
import { get, harness, json, minutes, NEWS_JOB_TOKEN, operator, passwordSignIn, person, post, read, SAME_ORIGIN, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1245 (S6, epic MUT-1238, ADR-500): calls from a support thread. The harness clock is Tuesday 2026-10-27 09:00 UTC
 * (11:00 in Jerusalem, winter time).
 */
let keySeq = 0;
const key = () => ({ 'idempotency-key': `support-calls-${++keySeq}` });
const ON = { supportDesk: true } as const;
const SLOT_A = '2026-10-29T08:00:00.000Z'; // Thursday 10:00 Jerusalem
const SLOT_B = '2026-11-03T12:00:00.000Z';
const LINK = 'https://calendar.app.google/abc123';

async function signedIn(h: Harness) {
  const p = await person(h);
  return { ...p, token: await passwordSignIn(h, p.email, p.password) };
}
const ask = (h: Harness, token: string, body: Loose) => h.app.request('/v1/support/threads', json(body, withSession(token, { ...SAME_ORIGIN, ...key() })));
const offer = (h: Harness, token: string, id: string, body: Loose) => post(h, `/v1/operator/support/threads/${id}/calls`, token, body);
const pick = (h: Harness, token: string, id: string, callId: string, body: Loose) => h.app.request(`/v1/support/threads/${id}/calls/${callId}/pick`, json(body, withSession(token, { ...SAME_ORIGIN, ...key() })));
const sweep = (h: Harness) => h.app.request('/jobs/v1/support/sweep', { method: 'POST', headers: { 'x-job-token': NEWS_JOB_TOKEN } });
const mails = (h: Harness, to: string, template: string) => h.outbox.list({ to }).filter((m) => m.template === template);

async function setup(options: Loose = {}) {
  const h = harness({ ...ON, ...options });
  const op = await operator(h);
  const p = await signedIn(h);
  const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'Can we talk?' }));
  return { h, op, p, id: id as string };
}

async function allowException(h: Harness, op: { token: string }, id: string, body: Loose) {
  return offer(h, op.token, id, { ...body, exception: true });
}

describe('pure helpers', () => {
  it('accepts only Google appointment, Calendar and Meet links over https', () => {
    expect(isBookingLink(LINK)).toBe(true);
    expect(isBookingLink('https://calendar.google.com/calendar/appointments/x')).toBe(true);
    expect(isBookingLink('https://meet.google.com/abc-defg-hij')).toBe(true);
    for (const bad of ['http://calendar.app.google/a', 'https://calendly.com/x', 'https://calendar.app.google.evil.test/a', 'https://u:p@calendar.app.google/a', 'https://calendar.app.google:8443/a', 'javascript:alert(1)', 'nope']) expect(isBookingLink(bad)).toBe(false);
  });

  it('reads an international number and refuses the rest', () => {
    expect(phoneOf('+972 50-123 4567')).toBe('+972501234567');
    expect(phoneOf('050-1234567')).toBeNull();
    expect(phoneOf('+12')).toBeNull();
  });

  it('the quarter is the calendar quarter in the desk zone', () => {
    const q = quarterOf(new Date('2026-12-10T09:00:00Z'), 'Asia/Jerusalem');
    expect(q.from.toISOString()).toBe('2026-09-30T21:00:00.000Z');
    expect(q.to.toISOString()).toBe('2026-12-31T22:00:00.000Z');
  });

  it('suggests Tuesday and Thursday times inside the desk hours, skipping holidays', () => {
    const slots = suggestedCallSlots(new Date('2026-10-27T09:00:00Z'), { ...DEFAULT_SUPPORT_SETTINGS, workingDays: [0, 1, 2, 3, 4], holidays: ['2026-10-29'] });
    expect(slots).toHaveLength(3);
    expect(slots[0]!.toISOString()).toBe('2026-11-03T08:00:00.000Z'); // Tuesday 10:00 Jerusalem
    for (const s of slots) expect([2, 4]).toContain(new Date(s.getTime() + 2 * 3600_000).getUTCDay());
  });
});

describe('offering a call (AC 1, 4)', () => {
  it('a callback offer is a staff reply naming the times, and the person sees the call on the thread', async () => {
    const { h, op, p, id } = await setup();
    const res = await offer(h, op.token, id, { kind: 'callback', slots: [SLOT_A, SLOT_B], exception: true });
    expect(res.status).toBe(201);
    const view = await read(await get(h, `/v1/support/threads/${id}`, p.token));
    const last = view.messages.at(-1);
    expect(last.from).toBe('staff');
    expect(last.body).toContain('10:00');
    expect(last.call).toMatchObject({ kind: 'callback', status: 'offered', slots: [SLOT_A, SLOT_B], slotAt: null });
    expect(view.calls).toHaveLength(1);
    expect(mails(h, p.email, 'support-reply')).toHaveLength(1);
  });

  it('an online offer carries only a Google link; anything else is 422', async () => {
    const { h, op, id } = await setup();
    expect((await offer(h, op.token, id, { kind: 'online', link: 'https://calendly.com/x', exception: true })).status).toBe(422);
    const ok = await offer(h, op.token, id, { kind: 'online', link: LINK, exception: true });
    expect(ok.status).toBe(201);
    expect((await read(ok)).messages.at(-1).body).toContain(LINK);
  });

  it('callback times: one to three, distinct, ahead', async () => {
    const { h, op, id } = await setup();
    for (const slots of [[], [SLOT_A, SLOT_A], ['2026-10-26T08:00:00.000Z'], [SLOT_A, SLOT_B, '2026-11-04T08:00:00.000Z', '2026-11-05T08:00:00.000Z']]) {
      expect((await offer(h, op.token, id, { kind: 'callback', slots, exception: true })).status).toBe(422);
    }
  });

  it('an on-site quote is a staff note the person never sees, and no call to pick', async () => {
    const { h, op, p, id } = await setup();
    const res = await offer(h, op.token, id, { kind: 'onsite', quoteMinor: 45000, quoteCurrency: 'ILS', note: 'Half a day' });
    expect(res.status).toBe(201);
    const operatorView = await read(await get(h, `/v1/operator/support/threads/${id}`, op.token));
    expect(operatorView.messages.at(-1)).toMatchObject({ kind: 'note' });
    expect(operatorView.messages.at(-1).body).toContain('ILS 450.00');
    expect(operatorView.calls[0]).toMatchObject({ kind: 'onsite', quoteMinor: 45000, quoteCurrency: 'ILS' });
    const personView = await read(await get(h, `/v1/support/threads/${id}`, p.token));
    expect(personView.calls).toEqual([]);
    expect(personView.messages).toHaveLength(1);
    expect(mails(h, p.email, 'support-reply')).toHaveLength(0);
  });

  it('is the operator desk only: a person is refused', async () => {
    const { h, p, id } = await setup();
    expect((await offer(h, p.token, id, { kind: 'online', link: LINK, exception: true })).status).toBeGreaterThanOrEqual(401);
  });
});

describe('the person picks a time (AC 1, 2)', () => {
  it('the pick books the call, tells the owner at once and shows on both sides', async () => {
    const pushes: { userId: string; request: PushRequest }[] = [];
    const push: PushService = { enabled: true, notifyUser: async (userId, request) => (pushes.push({ userId, request }), { sent: 1, failed: 0, removed: 0 }), sendTest: async () => [] };
    const { h, op, p, id } = await setup({ push });
    const offered = await read(await offer(h, op.token, id, { kind: 'callback', slots: [SLOT_A, SLOT_B], exception: true }));
    const callId = offered.calls[0].id as string;
    h.outbox.clear();
    pushes.length = 0;
    const res = await pick(h, p.token, id, callId, { slotAt: SLOT_A, phone: '+972 50 123 4567' });
    expect(res.status).toBe(200);
    const view = await read(res);
    expect(view.calls[0]).toMatchObject({ status: 'booked', slotAt: SLOT_A, phone: '+972501234567' });
    const [mail] = mails(h, op.email, 'support-call-booked');
    expect(mail).toBeDefined();
    expect(mail!.text).toContain('10:00');
    expect(mail!.text).not.toContain('972501234567');
    expect(pushes.length).toBeGreaterThan(0);
    expect(JSON.stringify(pushes)).not.toContain('972501234567');
    const desk = await read(await get(h, `/v1/operator/support/threads/${id}`, op.token));
    expect(desk.calls[0]).toMatchObject({ status: 'booked', slotAt: SLOT_A, phone: '+972501234567' });
  });

  it('refuses a number without a country code, a time not offered, and a second pick', async () => {
    const { h, op, p, id } = await setup();
    const callId = (await read(await offer(h, op.token, id, { kind: 'callback', slots: [SLOT_A], exception: true }))).calls[0].id as string;
    expect((await pick(h, p.token, id, callId, { slotAt: SLOT_A, phone: '0501234567' })).status).toBe(422);
    const wrong = await pick(h, p.token, id, callId, { slotAt: SLOT_B, phone: '+972501234567' });
    expect(wrong.status).toBe(409);
    expect((await read(wrong)).error.details.reason).toBe('slot_not_offered');
    expect((await pick(h, p.token, id, callId, { slotAt: SLOT_A, phone: '+972501234567' })).status).toBe(200);
    const again = await pick(h, p.token, id, callId, { slotAt: SLOT_A, phone: '+972501234567' });
    expect(again.status).toBe(409);
    expect((await read(again)).error.details.reason).toBe('call_not_offered');
  });

  it('a time that has passed cannot be picked', async () => {
    const { h, op, p, id } = await setup();
    const soon = '2026-10-27T10:30:00.000Z';
    const callId = (await read(await offer(h, op.token, id, { kind: 'callback', slots: [soon], exception: true }))).calls[0].id as string;
    minutes(h, 100);
    const res = await pick(h, p.token, id, callId, { slotAt: soon, phone: '+972501234567' });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('slot_passed');
  });

  it("another person's thread or call answers 404", async () => {
    const { h, op, p, id } = await setup();
    const other = await signedIn(h);
    const callId = (await read(await offer(h, op.token, id, { kind: 'callback', slots: [SLOT_A], exception: true }))).calls[0].id as string;
    expect((await pick(h, other.token, id, callId, { slotAt: SLOT_A, phone: '+972501234567' })).status).toBe(404);
    const { id: otherThread } = await read(await ask(h, other.token, { category: 'how_to', body: 'Mine' }));
    expect((await pick(h, other.token, otherThread, callId, { slotAt: SLOT_A, phone: '+972501234567' })).status).toBe(404);
    expect(p.token).toBeTruthy();
  });

  it('an online call is booked by staff: the time they record shows on the thread; only online', async () => {
    const { h, op, id } = await setup();
    const online = (await read(await offer(h, op.token, id, { kind: 'online', link: LINK, exception: true }))).calls[0].id as string;
    expect((await post(h, `/v1/operator/support/calls/${online}/booked`, op.token, { slotAt: '2026-10-26T08:00:00.000Z' })).status).toBe(422);
    const res = await post(h, `/v1/operator/support/calls/${online}/booked`, op.token, { slotAt: SLOT_A });
    expect(res.status).toBe(200);
    expect((await read(res)).calls[0]).toMatchObject({ status: 'booked', slotAt: SLOT_A });
    const cb = (await read(await offer(h, op.token, id, { kind: 'callback', slots: [SLOT_A], exception: true }))).calls.find((c: Loose) => c.kind === 'callback').id as string;
    expect((await post(h, `/v1/operator/support/calls/${cb}/booked`, op.token, { slotAt: SLOT_A })).status).toBe(409);
  });
});

describe('the owner is reminded (AC 2)', () => {
  it('once, 30 minutes before a booked call, with no number', async () => {
    const { h, op, p, id } = await setup();
    const callId = (await read(await offer(h, op.token, id, { kind: 'callback', slots: [SLOT_A], exception: true }))).calls[0].id as string;
    await pick(h, p.token, id, callId, { slotAt: SLOT_A, phone: '+972501234567' });
    h.outbox.clear();
    expect((await read(await sweep(h))).callReminders).toBe(0);
    h.clock.now = new Date(new Date(SLOT_A).getTime() - CALL_REMINDER_LEAD_MS + 60_000);
    expect((await read(await sweep(h))).callReminders).toBe(1);
    expect((await read(await sweep(h))).callReminders).toBe(0);
    const [mail] = mails(h, op.email, 'support-call-reminder');
    expect(mail).toBeDefined();
    expect(mail!.text).not.toContain('972501234567');
    expect(mails(h, op.email, 'support-call-reminder')).toHaveLength(1);
  });

  it('a call whose time has passed gets none', async () => {
    const { h, op, p, id } = await setup();
    const callId = (await read(await offer(h, op.token, id, { kind: 'callback', slots: [SLOT_A], exception: true }))).calls[0].id as string;
    await pick(h, p.token, id, callId, { slotAt: SLOT_A, phone: '+972501234567' });
    h.clock.now = new Date(new Date(SLOT_A).getTime() + 60_000);
    expect((await read(await sweep(h))).callReminders).toBe(0);
  });
});

describe('the outcome (AC 4)', () => {
  it('held closes the call and leaves a staff note; a second outcome is 409', async () => {
    const { h, op, id } = await setup();
    const callId = (await read(await offer(h, op.token, id, { kind: 'online', link: LINK, exception: true }))).calls[0].id as string;
    const res = await post(h, `/v1/operator/support/calls/${callId}/outcome`, op.token, { outcome: 'held', note: 'Sorted the VAT setup' });
    expect(res.status).toBe(200);
    const view = await read(res);
    expect(view.calls[0].status).toBe('held');
    expect(view.messages.at(-1)).toMatchObject({ kind: 'note' });
    expect(view.messages.at(-1).body).toContain('Sorted the VAT setup');
    expect((await post(h, `/v1/operator/support/calls/${callId}/outcome`, op.token, { outcome: 'no_show' })).status).toBe(409);
  });
});

describe('entitlements are data (AC 3)', () => {
  it('past the allowance is 409 call_not_in_plan with a plain reply; an exception offers anyway', async () => {
    const { h, op, id } = await setup();
    const refused = await offer(h, op.token, id, { kind: 'online', link: LINK });
    expect(refused.status).toBe(409);
    const body = await read(refused);
    expect(body.error.code).toBe('CALL_NOT_IN_PLAN');
    expect(body.error.details.reply).toBeTruthy();
    expect((await read(await get(h, `/v1/operator/support/threads/${id}`, op.token))).calls).toEqual([]);
    expect((await allowException(h, op, id, { kind: 'online', link: LINK })).status).toBe(201);
  });

  it('the allowance is editable settings data', async () => {
    const { h, op } = await setup();
    const settings = await read(await get(h, '/v1/operator/support/settings', op.token));
    expect(settings.callAllowance).toEqual({ starter: 0, solo: null, business: 1, firm: 4 });
    const put = await h.app.request('/v1/operator/support/settings', json({ ...settings, updatedAt: undefined, callAllowance: { ...settings.callAllowance, solo: 2 } }, withSession(op.token), 'PUT'));
    expect(put.status).toBe(200);
    expect((await read(await get(h, '/v1/operator/support/settings', op.token))).callAllowance.solo).toBe(2);
  });

  it('Business gets one a quarter: the second is refused, a cancelled one no longer counts', async () => {
    const { h, id } = await setup();
    const thread = (await h.store.support.getThread(id))!;
    const events: SupportEvents = { ...SILENT_SUPPORT_EVENTS };
    const input = { kind: 'online' as const, link: LINK, exception: false, plan: 'business', operatorUserId: thread.userId!, now: h.clock.now };
    const first = await offerCall(h.store, events, thread, input);
    await expect(offerCall(h.store, events, thread, input)).rejects.toMatchObject({ code: 'CALL_NOT_IN_PLAN', details: { plan: 'business', allowance: 1, used: 1 } });
    await h.store.support.updateCall(first.call.id, { status: 'cancelled' }, { at: h.clock.now, from: ['offered'] });
    await expect(offerCall(h.store, events, thread, input)).resolves.toBeDefined();
  });
});

describe('events carry no phone, link or text', () => {
  it('offer, pick and outcome are counted by kind alone', async () => {
    const seen: { name: string; payload: Record<string, unknown> }[] = [];
    const supportEvents: SupportEvents = {
      ...SILENT_SUPPORT_EVENTS,
      callOffered: (payload) => seen.push({ name: 'offered', payload }),
      callPicked: (payload) => seen.push({ name: 'picked', payload }),
      callOutcome: (payload) => seen.push({ name: 'outcome', payload }),
    };
    const { h, op, p, id } = await setup({ supportEvents });
    const callId = (await read(await offer(h, op.token, id, { kind: 'callback', slots: [SLOT_A], exception: true }))).calls[0].id as string;
    await pick(h, p.token, id, callId, { slotAt: SLOT_A, phone: '+972501234567' });
    await post(h, `/v1/operator/support/calls/${callId}/outcome`, op.token, { outcome: 'held' });
    expect(seen).toEqual([
      { name: 'offered', payload: { kind: 'callback', exception: true } },
      { name: 'picked', payload: { kind: 'callback' } },
      { name: 'outcome', payload: { kind: 'callback', outcome: 'held' } },
    ]);
    expect(SAME_ORIGIN).toBeTruthy();
  });
});
