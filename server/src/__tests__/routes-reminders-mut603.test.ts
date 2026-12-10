import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, expenseOn, json, person, read, receiptOnExpense, shared, signedIn, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-603 (ADR-382, ADR-383): the owner's reporting rhythm, period-status, the soft asks and the reminder preferences.
 * The harness's clock is 2026-11-06 09:00 UTC (Asia/Jerusalem profiles).
 */
const call = (h: AccountantHarness, method: string, path: string, who: Person | Record<string, string>, body?: unknown) => {
  const headers = 'auth' in who ? (who as Person).auth : (who as Record<string, string>);
  return h.app.request(path, body === undefined ? { method, headers } : json(body, headers, method));
};

async function setup(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ vatPeriodReminders: true, ...over });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  return { h, owner, profileId };
}

const MONEY_KEYS = /amount|minor|total|sum|currency|balance|name/i;
function keysOf(value: unknown, out: string[] = []): string[] {
  if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) out.push(k, ...keysOf(v));
  return out;
}

describe('PUT /v1/profiles/{id}/reporting-rhythm', () => {
  it('the owner sets the rhythm and the records day; period-status reads it back', async () => {
    const { h, owner, profileId } = await setup();
    const res = await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'BIMONTHLY', recordsDueDay: 20 });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ kind: 'BIMONTHLY', setBy: 'OWNER', recordsDueDay: 20, effectiveKind: 'BIMONTHLY', editable: true });
    const status = await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner));
    expect(status.rhythm).toMatchObject({ kind: 'BIMONTHLY', recordsDueDay: 20 });
    expect(status.period.current).toMatchObject({ key: '2026-B6', start: '2026-11-01', end: '2026-12-31', dueDate: '2027-01-20', state: null });
    expect(status.period.previous).toMatchObject({ key: '2026-B5', start: '2026-09-01', end: '2026-10-31', dueDate: '2026-11-20' });
  });

  it('"Not sure" is stored as no choice: the rhythm reads UNSURE and no period block', async () => {
    const { h, owner, profileId } = await setup();
    const res = await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'UNSURE' });
    expect(await read(res)).toMatchObject({ kind: 'UNSURE', setBy: 'OWNER_UNSURE', recordsDueDay: 15, effectiveKind: 'NONE' });
    const status = await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner));
    expect(status.period).toBeNull();
  });

  it('a later PUT without recordsDueDay keeps the stored day', async () => {
    const { h, owner, profileId } = await setup();
    await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'MONTHLY', recordsDueDay: 7 });
    expect(await read(await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'YEARLY' }))).toMatchObject({ kind: 'YEARLY', recordsDueDay: 7 });
  });

  it('409 SET_BY_ACCOUNTANT once the accountant chose; the accountant reads who set it', async () => {
    const { h, owner, profileId } = await setup();
    await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'MONTHLY', recordsDueDay: 10 });
    const accountant = await shared(h, owner, profileId);
    let desk = await read(await call(h, 'GET', '/v1/clients/vat-periods', accountant));
    expect(desk.items[0]).toMatchObject({ profileId, chosenKind: 'MONTHLY', setBy: 'OWNER', recordsDueDay: 10 });
    expect((await call(h, 'PUT', `/v1/clients/${profileId}/vat-period`, accountant, { kind: 'BIMONTHLY' })).status).toBe(200);
    const refused = await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'MONTHLY' });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'SET_BY_ACCOUNTANT' } });
    desk = await read(await call(h, 'GET', '/v1/clients/vat-periods', accountant));
    expect(desk.items[0]).toMatchObject({ chosenKind: 'BIMONTHLY', setBy: 'ACCOUNTANT', recordsDueDay: 10 });
    const status = await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner));
    expect(status.rhythm).toMatchObject({ kind: 'BIMONTHLY', setBy: 'ACCOUNTANT', editable: false });
    expect(status.accountant).toEqual({ state: 'active' });
  });

  it('a Personal profile has no rhythm (409 PERSONAL_PROFILE) and period-status has no rhythm or period', async () => {
    const { h, owner } = await setup();
    const refused = await call(h, 'PUT', `/v1/profiles/${owner.personalId}/reporting-rhythm`, owner, { kind: 'MONTHLY' });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.details).toEqual({ reason: 'PERSONAL_PROFILE' });
    const status = await read(await call(h, 'GET', `/v1/profiles/${owner.personalId}/period-status`, owner));
    expect(status).toMatchObject({ rhythm: null, period: null });
  });

  it('a stranger and the accountant get 404; a bad kind or day is 422', async () => {
    const { h, owner, profileId } = await setup();
    const accountant = await shared(h, owner, profileId);
    const stranger = await person(h);
    for (const who of [accountant, stranger]) {
      expect((await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, who, { kind: 'MONTHLY' })).status).toBe(404);
      expect((await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, who)).status).toBe(404);
    }
    expect((await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'WEEKLY' })).status).toBe(422);
    expect((await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'MONTHLY', recordsDueDay: 29 })).status).toBe(422);
  });
});

describe('GET /v1/profiles/{id}/period-status', () => {
  it('counts the period’s expenses and receipts, carries no amounts or names, and the defaults are the operator’s', async () => {
    const { h, owner, profileId } = await setup({ reminders: { enabled: true, slot: 'evening', caps: { perDay: 1, perWeek: 2 }, dailyCheckin: false } });
    await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'MONTHLY' });
    const withReceipt = await expenseOn(h, owner, profileId, 'Paper');
    await receiptOnExpense(h, owner, profileId, withReceipt);
    await expenseOn(h, owner, profileId, 'Ink');
    const body = await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner));
    expect(body.period.current).toMatchObject({ key: '2026-M11', counts: { expenses: 2, withReceipt: 1, toFile: 1 } });
    expect(body.period.previous).toMatchObject({ key: '2026-M10', dueDate: '2026-11-15', counts: { expenses: 0, withReceipt: 0, toFile: 0 } });
    expect(body.counts).toEqual({ unsorted: 0, receiptsToReview: 0, overdueClients: 0 });
    expect(body.reminderDefaults).toEqual({ slot: 'evening', caps: { perDay: 1, perWeek: 2 }, flags: { reminders: true, dailyCheckin: false } });
    expect(body.accountant).toEqual({ state: 'none' });
    expect(body.prompts.inviteAccountant).toMatchObject({ timesShown: 0, due: true });
    expect(keysOf(body).filter((k) => MONEY_KEYS.test(k))).toEqual([]);
  });

  it('the previous period carries the state the sweep recorded (owner-only: no mail)', async () => {
    const { h, owner, profileId } = await setup();
    await call(h, 'PUT', `/v1/profiles/${profileId}/reporting-rhythm`, owner, { kind: 'MONTHLY' });
    h.setNow(new Date('2026-11-01T06:00:00Z'));
    const sent = h.transport.list().length;
    expect((await h.app.request('/jobs/v1/vat-periods/sweep', { method: 'POST', headers: { 'x-job-token': 'test-job-token-with-at-least-32-characters-long' } })).status).toBe(200);
    expect(h.transport.list().length).toBe(sent);
    h.setNow(new Date('2026-11-06T09:00:00Z'));
    const body = await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner));
    expect(body.period.previous).toMatchObject({ key: '2026-M10', state: 'OPEN', askedCount: 0 });
  });

  it('reminder defaults are off, morning, 1 a day and 2 a week unless the operator says otherwise', async () => {
    const { h, owner, profileId } = await setup();
    const body = await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner));
    expect(body.reminderDefaults).toEqual({ slot: 'morning', caps: { perDay: 1, perWeek: 2 }, flags: { reminders: false, dailyCheckin: false } });
  });

  it('schedulesReminders: only the phone signed in last; signing it out hands over', async () => {
    const { h, owner, profileId } = await setup();
    expect((await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner))).schedulesReminders).toBe(true);
    h.setNow(new Date(h.now().getTime() + 60_000));
    const second = await signedIn(h, owner.email, owner.password, owner.userId, owner.personalId);
    expect((await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, second))).schedulesReminders).toBe(true);
    h.setNow(new Date(h.now().getTime() + 20 * 60_000));
    expect((await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner))).schedulesReminders).toBe(false);
    expect((await h.app.request('/v1/device-sessions/current', { method: 'DELETE', headers: second.auth })).status).toBe(204);
    expect((await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, owner))).schedulesReminders).toBe(true);
  });
});

describe('soft asks', () => {
  it('invite-your-accountant: "I don’t have an accountant" stops it for good', async () => {
    const { h, owner, profileId } = await setup();
    const res = await call(h, 'POST', `/v1/profiles/${profileId}/prompts/inviteAccountant/answer`, owner, { answer: 'stop' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ timesShown: 1, lastAnswer: 'stop', due: false });
    h.setNow(new Date(h.now().getTime() + 400 * 86_400_000));
    const later = await signedIn(h, owner.email, owner.password, owner.userId, owner.personalId);
    expect((await read(await call(h, 'GET', `/v1/profiles/${profileId}/period-status`, later))).prompts.inviteAccountant.due).toBe(false);
  });

  it('notifications: Not now hides it 14 days; at most 3; the list shows it', async () => {
    const { h, owner } = await setup();
    const first = await read(await call(h, 'POST', '/v1/me/prompts/notifications/answer', owner, { answer: 'later' }));
    expect(first).toMatchObject({ timesShown: 1, due: false });
    expect((await read(await call(h, 'GET', '/v1/me/prompts', owner))).prompts).toMatchObject({ notifications: { due: false }, dailyCheckin: { due: true, timesShown: 0 } });
    h.setNow(new Date(h.now().getTime() + 15 * 86_400_000));
    expect((await read(await call(h, 'GET', '/v1/me/prompts', owner))).prompts.notifications.due).toBe(true);
  });

  it('unknown keys and keys of the other scope are 404; a wrong answer is 422', async () => {
    const { h, owner, profileId } = await setup();
    expect((await call(h, 'POST', '/v1/me/prompts/rhythm/answer', owner, { answer: 'later' })).status).toBe(404);
    expect((await call(h, 'POST', `/v1/profiles/${profileId}/prompts/notifications/answer`, owner, { answer: 'later' })).status).toBe(404);
    expect((await call(h, 'POST', '/v1/me/prompts/nothing/answer', owner, { answer: 'later' })).status).toBe(404);
    expect((await call(h, 'POST', '/v1/me/prompts/notifications/answer', owner, { answer: 'fewer' })).status).toBe(422);
    expect((await call(h, 'POST', '/v1/me/prompts/backoff.receipts/answer', owner, { answer: 'fewer' })).status).toBe(200);
  });
});

describe('/v1/me/reminders', () => {
  it('defaults, then a partial change keeps the rest', async () => {
    const { h, owner } = await setup();
    expect(await read(await call(h, 'GET', '/v1/me/reminders', owner))).toEqual({ kinds: { period: true, receipts: true, bankTexts: true, quietDays: true, owed: true, streak: false, cheques: true }, bestTime: 'learn', daysOff: [], tips: true, tipsLevel: 'normal' });
    const put = await call(h, 'PUT', '/v1/me/reminders', owner, { kinds: { owed: false }, daysOff: ['sat', 'fri'] });
    expect(put.status).toBe(200);
    expect(await read(put)).toEqual({ kinds: { period: true, receipts: true, bankTexts: true, quietDays: true, owed: false, streak: false, cheques: true }, bestTime: 'learn', daysOff: ['fri', 'sat'], tips: true, tipsLevel: 'normal' });
    expect(await read(await call(h, 'PUT', '/v1/me/reminders', owner, { bestTime: 'evening' }))).toMatchObject({ kinds: { owed: false }, bestTime: 'evening', daysOff: ['fri', 'sat'] });
    expect((await call(h, 'PUT', '/v1/me/reminders', owner, { kinds: { lunch: true } })).status).toBe(422);
  });

  it('MUT-1193 (MUT-608): the streak switch is off by default (opt-in), turns on alone, and its back-off key is valid', async () => {
    const { h, owner } = await setup();
    expect((await read(await call(h, 'GET', '/v1/me/reminders', owner))).kinds.streak).toBe(false);
    const on = await read(await call(h, 'PUT', '/v1/me/reminders', owner, { kinds: { streak: true } }));
    expect(on.kinds).toEqual({ period: true, receipts: true, bankTexts: true, quietDays: true, owed: true, streak: true, cheques: true });
    expect((await read(await call(h, 'PUT', '/v1/me/reminders', owner, { kinds: { owed: false } }))).kinds.streak).toBe(true);
    expect((await read(await call(h, 'PUT', '/v1/me/reminders', owner, { kinds: { streak: false } }))).kinds.streak).toBe(false);
    expect((await call(h, 'POST', '/v1/me/prompts/backoff.streak/answer', owner, { answer: 'fewer' })).status).toBe(200);
  });
});
