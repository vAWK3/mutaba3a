import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { momentEntry } from '../moments/catalog.js';
import { holdoutRow, inHoldout } from '../moments/holdout.js';
import { ledgerRow } from '../moments/ledger.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { get, harness, json, operator, passwordSignIn, person, read, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1232 (epic MUT-1222, ADR-444): the holdout in GET /v1/me/moments/next, the nightly goals job, and the numbers in
 * Operator › Moments. The harness clock is 2026-10-27 09:00 UTC.
 */
const SALT = 'test-holdout-salt';
const EVERYONE = { engine: true, budget: DEFAULT_MOMENTS_BUDGET, holdout: { pct: 50, salt: SALT } };
const NOBODY = { engine: true, budget: DEFAULT_MOMENTS_BUDGET, holdout: { pct: 0, salt: SALT } };
const DAY = 86_400_000;

/** A signed-in person (with a phone token) whose holdout bucket is as asked, found by trying new people. */
async function personWhoIs(h: Harness, held: boolean, config: { pct: number; salt: string }) {
  for (let i = 0; i < 60; i += 1) {
    const p = await person(h);
    if (inHoldout(p.id, config) === held) return { ...p, token: await passwordSignIn(h, p.email, p.password) };
  }
  throw new Error('no such person found');
}
const nextPortal = async (h: Harness, token: string, query: string) => {
  const res = await get(h, `/v1/me/moments/next?surface=portal&exclude=consent.usage_analytics${query}`, token);
  expect(res.status).toBe(200);
  return read(res);
};

describe('the holdout in GET /v1/me/moments/next (MUT-1232)', () => {
  it('AC1/AC2: a held-out person gets no discovery moment, says so, and leaves one suppressed row (reason holdout) however often they ask', async () => {
    const h = harness({ moments: EVERYONE });
    const p = await personWhoIs(h, true, EVERYONE.holdout);
    for (let i = 0; i < 3; i += 1) {
      const body = await nextPortal(h, p.token, '&candidates=ask.passkey');
      expect(body).toMatchObject({ moment: null, holdout: true });
    }
    const rows = await h.store.moments.eventsOf(p.id, new Date(0));
    expect(rows.map((r) => [r.momentId, r.kind, r.class, r.meta])).toEqual([['ask.passkey', 'suppressed', 'discovery', { reason: 'holdout' }]]);
  });

  it('the same person is held out on the phone too, and a person outside the holdout is shown the moment and leaves no row', async () => {
    const h = harness({ moments: EVERYONE });
    const held = await personWhoIs(h, true, EVERYONE.holdout);
    const phone = await h.app.request('/v1/device-sessions', json({ email: held.email, password: held.password }));
    const bearer = { authorization: `Bearer ${(await read(phone)).token as string}` };
    const heldBody = await read(await h.app.request('/v1/me/moments/next?surface=phone&exclude=consent.usage_analytics&candidates=ask.passkey', { headers: bearer }));
    expect(heldBody).toMatchObject({ moment: null, holdout: true });

    const other = await personWhoIs(h, false, EVERYONE.holdout);
    const body = await nextPortal(h, other.token, '&candidates=ask.passkey');
    expect(body).toMatchObject({ holdout: false, moment: { id: 'ask.passkey' } });
    expect(await h.store.moments.eventsOf(other.id, new Date(0))).toEqual([]);
  });

  it('only discovery is held back: a held-out person still gets service and consent moments', async () => {
    const h = harness({ moments: EVERYONE });
    const p = await personWhoIs(h, true, EVERYONE.holdout);
    const res = await get(h, '/v1/me/moments/next?surface=portal&candidates=ask.passkey,notice.plan_limit', p.token);
    expect((await read(res)).moment).toMatchObject({ id: 'consent.usage_analytics' });
    expect((await nextPortal(h, p.token, '&candidates=ask.passkey,notice.plan_limit')).moment).toMatchObject({ id: 'notice.plan_limit' });
  });

  it('a held-out person who would not have been shown the moment (budget spent) leaves no row', async () => {
    const h = harness({ moments: EVERYONE });
    const p = await personWhoIs(h, true, EVERYONE.holdout);
    const at = new Date(h.clock.now.getTime() - 2 * 3_600_000);
    await h.store.moments.record([
      ledgerRow({ userId: p.id, entry: momentEntry('notice.plan_limit')!, kind: 'shown', channel: 'portal', at, clientEventId: 'a' }),
      ledgerRow({ userId: p.id, entry: momentEntry('gate.update_soft')!, kind: 'shown', channel: 'phone', at, clientEventId: 'b' }),
    ]);
    expect((await nextPortal(h, p.token, '&candidates=ask.passkey')).moment).toBeNull();
    expect((await h.store.moments.eventsOf(p.id, new Date(0))).filter((r) => r.kind === 'suppressed')).toEqual([]);
  });

  it('with the holdout at 0% nobody is held out; with the engine off the answer says holdout false', async () => {
    const h = harness({ moments: NOBODY });
    const p = await personWhoIs(h, false, NOBODY.holdout);
    expect(await nextPortal(h, p.token, '&candidates=ask.passkey')).toMatchObject({ holdout: false, moment: { id: 'ask.passkey' } });
    const off = harness({ moments: { engine: false, budget: DEFAULT_MOMENTS_BUDGET, holdout: { pct: 50, salt: SALT } } });
    const q = await person(off);
    expect((await read(await get(off, '/v1/me/moments/next?surface=portal', await passwordSignIn(off, q.email, q.password)))).holdout).toBe(false);
  });
});

describe('POST /jobs/v1/moments/goals (MUT-1232)', () => {
  const JOB_TOKEN = 'test-job-token-with-at-least-32-characters-long';
  const NOW = new Date('2026-12-05T02:00:00Z');
  const jobApp = (store: MemoryLedgerStore) =>
    createApp({ store, logger: pino({ level: 'silent' }), rateLimiter: new SlidingWindowRateLimiter(1_000_000), adminToken: 'test-admin-token-with-at-least-32-characters', keyEnvironment: 'test', version: '0.1.0-test', now: () => NOW, jobToken: JOB_TOKEN });

  it('needs the job token', async () => {
    const app = jobApp(new MemoryLedgerStore());
    expect((await app.request('/jobs/v1/moments/goals', { method: 'POST' })).status).toBe(401);
  });

  it('AC3: writes a goal row from domain data (a consent answered inside the window), no PostHog; a second run writes nothing', async () => {
    const store = new MemoryLedgerStore();
    const user = '11111111-1111-4111-8111-111111111111';
    const other = '22222222-2222-4222-8222-222222222222';
    const entry = momentEntry('consent.usage_analytics')!;
    const shownAt = new Date(NOW.getTime() - 3 * DAY);
    await store.moments.record([
      ledgerRow({ userId: user, entry, kind: 'shown', channel: 'portal', at: shownAt, clientEventId: 's1' }),
      ledgerRow({ userId: other, entry, kind: 'shown', channel: 'portal', at: shownAt, clientEventId: 's2' }),
    ]);
    await store.consents.recordAnswer({ userId: user, consentId: 'usage_analytics', version: 2, choice: 'yes', source: 'prompt', surface: 'portal', answeredAt: new Date(NOW.getTime() - 2 * DAY) });
    const app = jobApp(store);
    const run = () => app.request('/jobs/v1/moments/goals', { method: 'POST', headers: { 'x-job-token': JOB_TOKEN } });
    const first = await run();
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ cohorts: 2, reached: 1, written: 1 });
    expect(await (await run()).json()).toEqual({ cohorts: 2, reached: 1, written: 0 });
    expect((await store.moments.rowsSince(new Date(0), ['goal'])).map((r) => [r.userId, r.momentId])).toEqual([[user, 'consent.usage_analytics']]);
  });
});

describe('Operator › Moments numbers (MUT-1232)', () => {
  const entry = momentEntry('tip.scan')!;
  const person_ = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  /** `shown` people shown the tip, `goals` of them reached it; `held` held out, `heldGoals` of them reached it. */
  async function seed(h: Harness, input: { shown: number; goals: number; held: number; heldGoals: number; daysAgo?: number; base?: number }) {
    const at = new Date(h.clock.now.getTime() - (input.daysAgo ?? 3) * DAY);
    const rows = [];
    let n = input.base ?? 100;
    for (let i = 0; i < input.shown; i += 1) {
      const userId = person_(n++);
      rows.push(ledgerRow({ userId, entry, kind: 'shown', channel: 'portal', at, clientEventId: `shown-${n}` }));
      if (i < input.goals) rows.push(ledgerRow({ userId, entry, kind: 'goal', channel: 'portal', at, clientEventId: `goal-${n}`, meta: { group: 'shown' } }));
      if (i === 0) rows.push(ledgerRow({ userId, entry, kind: 'answered', channel: 'portal', at, clientEventId: `ans-${n}`, answer: 'accept' }));
      if (i === 1) rows.push(ledgerRow({ userId, entry, kind: 'answered', channel: 'portal', at, clientEventId: `ans-${n}`, answer: 'stop' }));
    }
    for (let i = 0; i < input.held; i += 1) {
      const userId = person_(n++);
      rows.push(holdoutRow({ userId, entry, channel: 'portal', at }));
      if (i < input.heldGoals) rows.push(ledgerRow({ userId, entry, kind: 'goal', channel: 'portal', at, clientEventId: `hgoal-${n}`, meta: { group: 'holdout' } }));
    }
    await h.store.moments.record(rows);
  }
  const momentOf = (list: Loose, id: string): Loose => (list.moments as Loose[]).find((m) => m.id === id);
  const tipScan = (list: Loose): Loose => momentOf(list, 'tip.scan');

  it('AC4: lists every catalog moment with shown, answers by answer, goal rate and holdout goal rate over 30 and 90 days', async () => {
    const h = harness({ moments: EVERYONE });
    await seed(h, { shown: 20, goals: 6, held: 10, heldGoals: 2 });
    await seed(h, { shown: 10, goals: 1, held: 0, heldGoals: 0, daysAgo: 60, base: 1000 });
    const op = await operator(h);
    const list = await read(await get(h, '/v1/operator/moments', op.token));
    expect(list).toMatchObject({ holdoutPct: 50, minPeople: 5 });
    expect(list.moments.length).toBeGreaterThanOrEqual(29);
    const scan = tipScan(list);
    expect(scan.goal).toEqual({ id: 'receipt_scanned', windowDays: 14, comparable: true });
    expect(scan.stats.days30).toEqual({ shown: 20, people: 20, answered: { accept: 1, stop: 1 }, goalPeople: 6, goalRate: 0.3, holdoutPeople: 10, holdoutGoalPeople: 2, holdoutGoalRate: 0.2 });
    expect(scan.stats.days90).toMatchObject({ shown: 30, people: 30, goalPeople: 7, goalRate: 0.233, holdoutPeople: 10, holdoutGoalRate: 0.2 });
  });

  it('rates are null under 5 people, a moment with no rows reads zeros, and a goal only the device knows has no holdout rate', async () => {
    const h = harness({ moments: EVERYONE });
    await seed(h, { shown: 4, goals: 2, held: 3, heldGoals: 1 });
    const op = await operator(h);
    const list = await read(await get(h, '/v1/operator/moments', op.token));
    expect(tipScan(list).stats.days30).toMatchObject({ people: 4, goalPeople: 2, goalRate: null, holdoutPeople: 3, holdoutGoalRate: null });
    const rhythm = momentOf(list, 'ask.rhythm');
    expect(rhythm.stats.days30).toEqual({ shown: 0, people: 0, answered: {}, goalPeople: 0, goalRate: null, holdoutPeople: 0, holdoutGoalPeople: 0, holdoutGoalRate: null });
    const lock = momentOf(list, 'ask.app_lock');
    expect(lock.goal).toEqual({ id: 'app_lock_on', windowDays: 14, comparable: false });
  });

  it('a push moment’s exposure is `sent`, and the switch still toggles in place', async () => {
    const h = harness({ moments: EVERYONE });
    const push = momentEntry('push.accountant_message')!;
    await h.store.moments.record(Array.from({ length: 6 }, (_, i) => ledgerRow({ userId: person_(i + 1), entry: push, kind: 'sent', channel: 'push_server', at: new Date(h.clock.now.getTime() - DAY), clientEventId: `p${i}` })));
    const op = await operator(h);
    const list = await read(await get(h, '/v1/operator/moments', op.token));
    const row = momentOf(list, 'push.accountant_message');
    expect(row.stats.days30).toMatchObject({ shown: 6, people: 6 });
    const off = await h.app.request('/v1/operator/moments/tip.scan', json({ enabled: false }, withSession(op.token), 'PUT'));
    expect(off.status).toBe(200);
    expect(tipScan(await read(await get(h, '/v1/operator/moments', op.token))).enabled).toBe(false);
  });

  it('AC5: switching a moment off in Operator › Moments makes the next ask return another one', async () => {
    const h = harness({ moments: NOBODY });
    const p = await personWhoIs(h, false, NOBODY.holdout);
    const op = await operator(h);
    const before = await nextPortal(h, p.token, '&candidates=ask.app_lock,ask.passkey');
    expect(before.moment).not.toBeNull();
    const first = (before.moment as Loose).id as string;
    const off = await h.app.request(`/v1/operator/moments/${first}`, json({ enabled: false }, withSession(op.token), 'PUT'));
    expect(off.status).toBe(200);
    const after = await nextPortal(h, p.token, '&candidates=ask.app_lock,ask.passkey');
    expect((after.moment as Loose | null)?.id).not.toBe(first);
  });
});
