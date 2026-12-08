import { describe, expect, it } from 'vitest';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { promptPolicy } from '../prompts/policy.js';
import { PURGE_USER_COLUMNS } from '../repositories/prisma-purge-tables.js';
import { get, harness, json, operator, passwordSignIn, person, read, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1224 (epic MUT-1222, ADR-441, ADR-442): GET /v1/me/moments/next, POST /v1/me/moments/events,
 * GET /v1/me/moments/push-plan, Operator › Moments, Tips level, and the legacy routes writing ledger rows.
 * The harness clock is 2026-10-27 09:00 UTC.
 */
const ENGINE = { engine: true, budget: DEFAULT_MOMENTS_BUDGET };
const HOUR = 3_600_000;

async function signedIn(h: Harness) {
  const p = await person(h);
  const token = await passwordSignIn(h, p.email, p.password);
  const phone = await h.app.request('/v1/device-sessions', json({ email: p.email, password: p.password }));
  expect(phone.status).toBe(201);
  const bearer = { authorization: `Bearer ${(await read(phone)).token as string}` };
  return { ...p, token, bearer };
}
type Who = Awaited<ReturnType<typeof signedIn>>;

const nextOn = async (h: Harness, who: Who, surface: 'phone' | 'portal', query = ''): Promise<Loose> => {
  const path = `/v1/me/moments/next?surface=${surface}${query}`;
  const res = surface === 'phone' ? await h.app.request(path, { headers: who.bearer }) : await get(h, path, who.token);
  expect(res.status).toBe(200);
  return read(res);
};
const events = (h: Harness, who: Who, list: unknown[], phone = true) =>
  h.app.request('/v1/me/moments/events', json({ events: list }, phone ? who.bearer : withSession(who.token)));
const ev = (h: Harness, over: Record<string, unknown>) => ({ clientEventId: `evt-${Math.random().toString(36).slice(2, 12)}`, kind: 'shown', channel: 'phone', at: h.clock.now.toISOString(), ...over });
const ledger = (h: Harness, userId: string) => h.store.moments.eventsOf(userId, new Date(0));

describe('GET /v1/me/moments/next (MUT-1224)', () => {
  it('engine off: what the old rules would offer, the allowance, and no `moments` in /v1/me features', async () => {
    const h = harness();
    const p = await signedIn(h);
    const body = await nextOn(h, p, 'phone', '&candidates=gate.update_forced');
    expect(body).toMatchObject({ moment: null, engine: false, holdout: false, tipsLevel: 'normal', off: [], allowance: { inApp: 1, push: 1 } });
    expect((await read(await get(h, '/v1/me', p.token))).user.features).not.toContain('moments');
  });

  it('engine on: /v1/me names `moments`; a new person is asked the usage consent first', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    expect((await read(await get(h, '/v1/me', p.token))).user.features).toContain('moments');
    const body = await nextOn(h, p, 'portal', '&candidates=ask.passkey');
    expect(body.engine).toBe(true);
    expect(body.moment).toMatchObject({ id: 'consent.usage_analytics', class: 'consent', interrupting: true, source: { kind: 'consent', consentId: 'usage_analytics' } });
  });

  it('AC7: a consent answered through PUT /v1/me/consents never comes back, and writes shown + answered rows', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    const put = await h.app.request('/v1/me/consents/usage_analytics', json({ version: 2, choice: 'yes', source: 'prompt', surface: 'portal' }, withSession(p.token), 'PUT'));
    expect(put.status).toBe(200);
    expect((await nextOn(h, p, 'portal')).moment).toBeNull();
    expect((await ledger(h, p.id)).map((r) => [r.momentId, r.kind, r.channel, r.answer])).toEqual([
      ['consent.usage_analytics', 'shown', 'portal', null],
      ['consent.usage_analytics', 'answered', 'portal', 'accept'],
    ]);
  });

  it('AC7: nothing re-shows from real stored states (answered asks, a yes, a stopped tip, an answered rhythm)', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    const profileId = (await read(await get(h, '/v1/me', p.token))).profiles[0].id as string;
    const at = new Date(h.clock.now.getTime() - 40 * 24 * HOUR);
    for (const [key, answer] of [['notifications', 'stop'], ['dailyCheckin', 'accept'], ['feature.scan', 'stop'], ['feature.bank-texts', 'accept']] as const) {
      await h.store.reminders.answerUserPrompt({ userId: p.id, key, policy: promptPolicy(key)!, answer, at });
    }
    await h.store.reminders.answerProfilePrompt({ organizationId: profileId, key: 'rhythm', policy: promptPolicy('rhythm')!, answer: 'accept', at });
    await h.store.reminders.answerProfilePrompt({ organizationId: profileId, key: 'inviteAccountant', policy: promptPolicy('inviteAccountant')!, answer: 'stop', at });
    await h.store.consents.recordAnswer({ userId: p.id, consentId: 'usage_analytics', version: 2, choice: 'no', source: 'settings', surface: 'ios', answeredAt: at });
    const body = await nextOn(h, p, 'phone', `&profileId=${profileId}&candidates=ask.notifications,ask.daily_checkin,ask.rhythm,ask.invite_accountant`);
    expect(body.moment).toBeNull();
  });

  it('AC2: a moment shown on the portal counts against the phone, and the other way round', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    await h.store.consents.recordAnswer({ userId: p.id, consentId: 'usage_analytics', version: 2, choice: 'yes', source: 'prompt', surface: 'portal', answeredAt: h.clock.now });
    const longAgo = (hours: number) => new Date(h.clock.now.getTime() - hours * HOUR).toISOString();
    expect((await events(h, p, [ev(h, { momentId: 'notice.plan_limit', channel: 'portal', at: longAgo(30) })], false)).status).toBe(200);
    // One left this week: the phone may show one.
    expect((await nextOn(h, p, 'phone', '&candidates=ask.app_lock')).moment?.id).toBe('ask.app_lock');
    expect((await events(h, p, [ev(h, { momentId: 'gate.update_soft', channel: 'phone', at: longAgo(100) })])).status).toBe(200);
    const phone = await nextOn(h, p, 'phone', '&candidates=ask.app_lock');
    expect(phone.moment).toBeNull();
    expect(phone.allowance.inApp).toBe(0);
    // AC3: required still comes, and a service ask is not refused by the spent week.
    expect((await nextOn(h, p, 'phone', '&candidates=ask.app_lock,gate.update_forced')).moment?.id).toBe('gate.update_forced');
    expect((await nextOn(h, p, 'portal', '&candidates=notice.plan_limit,notice.trial')).moment?.id).toBe('notice.plan_limit');
  });

  it('MUT-1226: `exclude` skips ids the client cannot render, writes no ledger row for them, and ignores unknown ids', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    const first = await nextOn(h, p, 'portal', '&candidates=ask.passkey');
    expect(first.moment?.id).toBe('consent.usage_analytics');
    const skipped = await nextOn(h, p, 'portal', '&candidates=ask.passkey&exclude=consent.usage_analytics,not.a.moment');
    expect(skipped.moment?.id).toBe('ask.passkey');
    expect((await ledger(h, p.id)).filter((r) => r.momentId === 'consent.usage_analytics')).toEqual([]);
    expect((await nextOn(h, p, 'portal', '&candidates=ask.passkey&exclude=consent.usage_analytics,ask.passkey')).moment).toBeNull();
  });

  it('MUT-1226: `exclude` also holds with the engine off, and a bad id is a 422', async () => {
    const h = harness();
    const p = await signedIn(h);
    expect((await nextOn(h, p, 'portal', '&exclude=tip.scan')).moment).toBeNull();
    expect((await get(h, '/v1/me/moments/next?surface=portal&exclude=Bad%20Id', p.token)).status).toBe(422);
  });

  it('AC4: entry other than app, and slot launch, give only required moments', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    expect((await nextOn(h, p, 'phone', '&entry=widget&candidates=ask.app_lock')).moment).toBeNull();
    expect((await nextOn(h, p, 'phone', '&entry=share&candidates=ask.app_lock,gate.update_forced')).moment?.id).toBe('gate.update_forced');
    expect((await nextOn(h, p, 'phone', '&slot=launch')).moment).toBeNull();
  });

  it('AC8: Tips off (tips:false from an old app) returns no discovery or commercial moment', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    await h.store.consents.recordAnswer({ userId: p.id, consentId: 'usage_analytics', version: 2, choice: 'yes', source: 'prompt', surface: 'portal', answeredAt: h.clock.now });
    const res = await h.app.request('/v1/me/reminders', json({ tips: false }, withSession(p.token), 'PUT'));
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ tips: false, tipsLevel: 'off' });
    const body = await nextOn(h, p, 'portal', '&candidates=ask.passkey,notice.trial');
    expect(body).toMatchObject({ moment: null, tipsLevel: 'off' });
    expect(await read(await h.app.request('/v1/me/reminders', json({ tipsLevel: 'more' }, withSession(p.token), 'PUT')))).toMatchObject({ tips: true, tipsLevel: 'more' });
    expect((await nextOn(h, p, 'portal', '&candidates=ask.passkey')).moment?.id).toBe('ask.passkey');
  });
});

describe('POST /v1/me/moments/events (MUT-1224)', () => {
  it('AC6: a duplicate clientEventId counts once, across retries and inside one batch', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    const one = ev(h, { momentId: 'ask.app_lock', clientEventId: 'offline-0001' });
    expect(await read(await events(h, p, [one, one]))).toEqual({ accepted: 1, duplicates: 1 });
    expect(await read(await events(h, p, [one]))).toEqual({ accepted: 0, duplicates: 1 });
    expect(await ledger(h, p.id)).toHaveLength(1);
    expect((await read(await h.app.request('/v1/me/moments/push-plan', { headers: p.bearer }))).pushLeft).toBe(1);
  });

  it('class and interrupting come from the catalog; `at` is clamped to the last 7 days', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    await events(h, p, [ev(h, { momentId: 'tip.issue_offer', at: new Date(h.clock.now.getTime() - 30 * 24 * HOUR).toISOString() })]);
    const [row] = await ledger(h, p.id);
    expect(row).toMatchObject({ class: 'discovery', interrupting: true });
    expect(row!.at.toISOString()).toBe(new Date(h.clock.now.getTime() - 7 * 24 * HOUR).toISOString());
  });

  it('an answered ADR-383 ask applies its answer once; `ignored` hides it 3 days without using a show', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    const later = ev(h, { momentId: 'ask.notifications', kind: 'answered', answer: 'later', clientEventId: 'answer-0001' });
    await events(h, p, [later]);
    await events(h, p, [later]);
    let prompts = (await read(await h.app.request('/v1/me/prompts', { headers: p.bearer }))).prompts;
    expect(prompts.notifications).toMatchObject({ timesShown: 1, lastAnswer: 'later', due: false });

    await events(h, p, [ev(h, { momentId: 'ask.daily_checkin', kind: 'answered', answer: 'ignored' })]);
    prompts = (await read(await h.app.request('/v1/me/prompts', { headers: p.bearer }))).prompts;
    expect(prompts.dailyCheckin).toMatchObject({ timesShown: 0, lastAnswer: 'ignored', due: false });
  });

  it('a profile ask answered through events needs a profile the person owns', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    const q = await signedIn(h);
    const profileId = (await read(await get(h, '/v1/me', p.token))).profiles[0].id as string;
    expect((await events(h, q, [ev(h, { momentId: 'ask.rhythm', kind: 'answered', answer: 'accept', profileId })])).status).toBe(404);
    expect((await events(h, p, [ev(h, { momentId: 'ask.rhythm', kind: 'answered', answer: 'accept', profileId })])).status).toBe(200);
    expect((await nextOn(h, p, 'phone', `&profileId=${profileId}&candidates=ask.rhythm`)).moment?.id).not.toBe('ask.rhythm');
  });

  it('422 for an unknown moment or an answer the ask does not take; nothing is written', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    expect((await events(h, p, [ev(h, { momentId: 'ask.app_lock' }), ev(h, { momentId: 'tip.nothing' })])).status).toBe(422);
    expect((await events(h, p, [ev(h, { momentId: 'ask.notifications', kind: 'answered', answer: 'keep' })])).status).toBe(422);
    expect(await ledger(h, p.id)).toEqual([]);
  });

  it('MUT-1226: an answer the portal writes is none on the phone, and what the portal names is what the server weighs', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    await h.store.consents.recordAnswer({ userId: p.id, consentId: 'usage_analytics', version: 2, choice: 'yes', source: 'prompt', surface: 'portal', answeredAt: h.clock.now });
    expect((await nextOn(h, p, 'phone', '&candidates=ask.daily_checkin')).moment?.id).toBe('ask.daily_checkin');
    await events(h, p, [ev(h, { momentId: 'ask.daily_checkin', kind: 'answered', answer: 'later', channel: 'portal' })], false);
    expect((await nextOn(h, p, 'phone', '&candidates=ask.daily_checkin')).moment).toBeNull();
    expect((await nextOn(h, p, 'portal', '&candidates=ask.daily_checkin&exclude=ask.passkey')).moment).toBeNull();
  });

  it('Fewer like this skips the group; Undo within 10 seconds takes it back', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    await h.store.consents.recordAnswer({ userId: p.id, consentId: 'usage_analytics', version: 2, choice: 'yes', source: 'prompt', surface: 'portal', answeredAt: h.clock.now });
    await events(h, p, [ev(h, { momentId: 'ask.app_lock', kind: 'answered', answer: 'fewer_like_this' })]);
    expect((await nextOn(h, p, 'phone', '&candidates=ask.passkey')).moment).toBeNull();
    await events(h, p, [ev(h, { momentId: 'ask.app_lock', kind: 'answered', answer: 'undo', at: new Date(h.clock.now.getTime() + 5_000).toISOString() })]);
    expect((await nextOn(h, p, 'phone', '&candidates=ask.passkey')).moment?.id).toBe('ask.passkey');
  });
});

describe('push opens reported by the phone (MUT-1247)', () => {
  it('AC5: `opened` on push_server lands in the ledger, once, for both server push moments', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    const opened = (momentId: string, clientEventId: string) => ev(h, { momentId, kind: 'opened', channel: 'push_server', clientEventId });
    const list = [opened('push.daily_checkin', 'open-checkin-1'), opened('push.accountant_message', 'open-acct-1')];
    expect(await read(await events(h, p, list))).toEqual({ accepted: 2, duplicates: 0 });
    expect(await read(await events(h, p, list))).toEqual({ accepted: 0, duplicates: 2 });
    const rows = await ledger(h, p.id);
    expect(rows.map((r) => [r.momentId, r.class, r.kind, r.channel, r.interrupting]).sort()).toEqual([
      ['push.accountant_message', 'accountant', 'opened', 'push_server', false],
      ['push.daily_checkin', 'service', 'opened', 'push_server', false],
    ]);
    // An open spends nothing.
    expect(await read(await h.app.request('/v1/me/moments/push-plan', { headers: p.bearer }))).toMatchObject({ sentThisWeek: 0, serverSentThisWeek: 0, pushLeft: 1 });
  });
});

describe('legacy routes write ledger rows (MUT-1224)', () => {
  it('POST /v1/me/prompts/{key}/answer from an old phone is a show and an answer', async () => {
    const h = harness();
    const p = await signedIn(h);
    const res = await h.app.request('/v1/me/prompts/notifications/answer', json({ answer: 'later' }, p.bearer));
    expect(res.status).toBe(200);
    expect((await ledger(h, p.id)).map((r) => [r.momentId, r.kind, r.channel, r.class])).toEqual([
      ['ask.notifications', 'shown', 'phone', 'consent'],
      ['ask.notifications', 'answered', 'phone', 'consent'],
    ]);
  });
});

describe('Operator › Moments (MUT-1224)', () => {
  it('AC5: a switch turns a moment off on both surfaces at once on this instance, kept in the history; idempotent', async () => {
    const h = harness({ moments: ENGINE });
    const op = await operator(h);
    const p = await signedIn(h);
    await h.store.consents.recordAnswer({ userId: p.id, consentId: 'usage_analytics', version: 2, choice: 'yes', source: 'prompt', surface: 'portal', answeredAt: h.clock.now });
    expect((await nextOn(h, p, 'portal', '&candidates=ask.passkey')).moment?.id).toBe('ask.passkey');

    const off = await h.app.request('/v1/operator/moments/ask.passkey', json({ enabled: false }, withSession(op.token), 'PUT'));
    expect(off.status).toBe(200);
    expect(await read(off)).toMatchObject({ id: 'ask.passkey', enabled: false, changed: true, updatedBy: `operator:${op.id}` });
    for (const surface of ['portal', 'phone'] as const) {
      const body = await nextOn(h, p, surface, '&candidates=ask.passkey');
      expect(body.moment).toBeNull();
      expect(body.off).toEqual(['ask.passkey']);
    }
    expect(await read(await h.app.request('/v1/operator/moments/ask.passkey', json({ enabled: false }, withSession(op.token), 'PUT')))).toMatchObject({ changed: false });

    const list = await read(await get(h, '/v1/operator/moments', op.token));
    expect(list.moments.find((m: Loose) => m.id === 'ask.passkey')).toMatchObject({ enabled: false, class: 'discovery' });
    expect(list.changes).toEqual([{ momentId: 'ask.passkey', enabled: false, changedBy: `operator:${op.id}`, at: h.clock.now.toISOString() }]);
    // A suppressed row (switched_off), once a day.
    expect((await ledger(h, p.id)).filter((r) => r.kind === 'suppressed').map((r) => r.meta)).toEqual([{ reason: 'switched_off' }]);
  });

  it('404 for a non-operator and for an unknown moment', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    expect((await get(h, '/v1/operator/moments', p.token)).status).toBe(404);
    const op = await operator(h);
    expect((await h.app.request('/v1/operator/moments/tip.nothing', json({ enabled: false }, withSession(op.token), 'PUT'))).status).toBe(404);
  });
});

describe('retention and purge (AC9)', () => {
  it('moment_events is deleted with the person and pruned after 13 months', async () => {
    expect(PURGE_USER_COLUMNS['moment_events.userId']).toBe('delete');
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    await events(h, p, [ev(h, { momentId: 'ask.app_lock' })]);
    expect(await h.store.moments.prune(new Date(h.clock.now.getTime() - 1))).toBe(0);
    expect(await h.store.moments.prune(new Date(h.clock.now.getTime() + 1))).toBe(1);
    await events(h, p, [ev(h, { momentId: 'ask.app_lock' })]);
    h.store.moments.forgetPerson(p.id);
    expect(await ledger(h, p.id)).toEqual([]);
  });
});
