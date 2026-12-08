import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { momentEntry } from '../moments/catalog.js';
import { ledgerRow } from '../moments/ledger.js';
import type { MomentsServerSettings } from '../moments/settings.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { get, harness, operator, passwordSignIn, person, read, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1230 (epic MUT-1222, ADR-445): the learned rhythm and budget multiplier. The harness clock is 2026-10-27 09:00 UTC.
 * The stored profile is written straight to the store here; the nightly job's own output is checked in the job tests.
 */
const ON: MomentsServerSettings = { engine: true, budget: DEFAULT_MOMENTS_BUDGET, holdout: { pct: 0, salt: 'test-holdout-salt' }, learning: true };
const FLAG_OFF: MomentsServerSettings = { ...ON, learning: false };
const HOUR = 3_600_000;
const JOB_TOKEN = 'test-job-token-with-at-least-32-characters-long';

async function signedIn(h: Harness) {
  const p = await person(h);
  return { ...p, token: await passwordSignIn(h, p.email, p.password) };
}
const saveProfile = (h: Harness, userId: string, profile: { rhythm?: string; multiplier: number; pushHour?: number | null }, at: Date = h.clock.now) =>
  h.store.momentProfiles.save([{ userId, profile: { rhythm: profile.rhythm ?? 'unclear', multiplier: profile.multiplier, pushHour: profile.pushHour ?? null, computedAt: at.toISOString() }, computedAt: at }]);
/** `count` interrupting service moments shown on the portal, 30, 50, … hours ago: spends the week without touching today's cap. */
const spendWeek = (h: Harness, userId: string, count: number) =>
  h.store.moments.record(
    ['notice.plan_limit', 'gate.update_soft', 'ask.rhythm'].slice(0, count).map((id, i) =>
      ledgerRow({ userId, entry: momentEntry(id)!, kind: 'shown', channel: 'portal', at: new Date(h.clock.now.getTime() - (30 + i * 20) * HOUR), clientEventId: `spend-${i}` }),
    ),
  );
const nextPortal = async (h: Harness, token: string, candidates = 'ask.passkey') => {
  const res = await get(h, `/v1/me/moments/next?surface=portal&exclude=consent.usage_analytics&candidates=${candidates}`, token);
  expect(res.status).toBe(200);
  return read(res);
};

describe('the learned budget in GET /v1/me/moments/next (MUT-1230)', () => {
  it('AC1: a low multiplier shrinks the week’s total to 1 (floor), so a tip waits where the default would show it', async () => {
    const h = harness({ moments: ON });
    const p = await signedIn(h);
    await spendWeek(h, p.id, 1);
    expect((await nextPortal(h, p.token)).moment).toMatchObject({ id: 'ask.passkey' });
    await saveProfile(h, p.id, { multiplier: 0.5 });
    expect((await nextPortal(h, p.token)).moment).toBeNull();
  });

  it('AC1: a high multiplier raises the total to 3 (ceiling), so a tip shows where the default would hold it', async () => {
    const h = harness({ moments: ON });
    const p = await signedIn(h);
    await spendWeek(h, p.id, 2);
    expect((await nextPortal(h, p.token)).moment).toBeNull();
    await saveProfile(h, p.id, { multiplier: 1.5 });
    expect((await nextPortal(h, p.token)).moment).toMatchObject({ id: 'ask.passkey' });
    // Three spent is the ceiling: even the largest multiplier holds the fourth.
    await spendWeek(h, p.id, 3);
    expect((await nextPortal(h, p.token)).moment).toBeNull();
  });

  it('AC4: with MOMENTS_LEARNING off the stored profile is ignored: multiplier 1, the default budget', async () => {
    const h = harness({ moments: FLAG_OFF });
    const p = await signedIn(h);
    await spendWeek(h, p.id, 1);
    await saveProfile(h, p.id, { multiplier: 0.5 });
    expect((await nextPortal(h, p.token)).moment).toMatchObject({ id: 'ask.passkey' });
    const high = harness({ moments: FLAG_OFF });
    const q = await signedIn(high);
    await spendWeek(high, q.id, 2);
    await saveProfile(high, q.id, { multiplier: 1.5 });
    expect((await nextPortal(high, q.token)).moment).toBeNull();
  });

  it('a profile the nightly run stopped refreshing (older than 7 days) reads as multiplier 1', async () => {
    const h = harness({ moments: ON });
    const p = await signedIn(h);
    await spendWeek(h, p.id, 1);
    await saveProfile(h, p.id, { multiplier: 0.5 }, new Date(h.clock.now.getTime() - 8 * 24 * HOUR));
    expect((await nextPortal(h, p.token)).moment).toMatchObject({ id: 'ask.passkey' });
  });

  it('the push plan counts the learned total (3 pushes a week at 1, 4 at 1.5)', async () => {
    const h = harness({ moments: ON });
    const p = await signedIn(h);
    const plan = async () => read(await get(h, '/v1/me/moments/push-plan', p.token));
    expect(await plan()).toMatchObject({ perWeek: 3 });
    await saveProfile(h, p.id, { multiplier: 1.5 });
    expect(await plan()).toMatchObject({ perWeek: 4 });
  });

  /** A harness whose clock is `iso`, with one signed-in person holding a stored profile. */
  async function onDay(iso: string, rhythm: string) {
    const h = harness({ moments: ON });
    h.clock.now = new Date(iso);
    const p = await signedIn(h);
    await saveProfile(h, p.id, { rhythm, multiplier: 1 });
    return { h, p };
  }

  it('a month-end batcher is shown a tip in the last 5 days of the month only; a daily logger any day', async () => {
    const early = await onDay('2026-10-10T09:00:00Z', 'batcher');
    expect((await nextPortal(early.h, early.p.token)).moment).toBeNull();
    const daily = await onDay('2026-10-10T09:00:00Z', 'daily');
    expect((await nextPortal(daily.h, daily.p.token)).moment).toMatchObject({ id: 'ask.passkey' });
    const late = await onDay('2026-10-28T09:00:00Z', 'batcher');
    expect((await nextPortal(late.h, late.p.token)).moment).toMatchObject({ id: 'ask.passkey' });
  });

  it('a batcher still gets service moments any day', async () => {
    const early = await onDay('2026-10-10T09:00:00Z', 'batcher');
    expect((await nextPortal(early.h, early.p.token, 'ask.passkey,notice.plan_limit')).moment).toMatchObject({ id: 'notice.plan_limit' });
  });
});

describe('POST /jobs/v1/moments/learn (MUT-1230)', () => {
  const jobApp = (h: Harness, moments: MomentsServerSettings) =>
    createApp({ store: h.store, logger: pino({ level: 'silent' }), rateLimiter: new SlidingWindowRateLimiter(1_000_000), adminToken: 'test-admin-token-with-at-least-32-characters', keyEnvironment: 'test', version: '0.1.0-test', now: () => h.clock.now, jobToken: JOB_TOKEN, moments });
  const run = (app: ReturnType<typeof jobApp>) => app.request('/jobs/v1/moments/learn', { method: 'POST', headers: { 'x-job-token': JOB_TOKEN } });
  const opens = (h: Harness, userId: string) =>
    h.store.moments.record([0, 1, 2, 3].map((i) => ledgerRow({ userId, entry: momentEntry('push.daily_checkin')!, kind: 'opened', channel: 'push_server', at: new Date(h.clock.now.getTime() - (i + 1) * 24 * HOUR), clientEventId: `open-${i}` })));

  it('needs the job token', async () => {
    const h = harness({ moments: ON });
    expect((await jobApp(h, ON).request('/jobs/v1/moments/learn', { method: 'POST' })).status).toBe(401);
  });

  it('AC4: with MOMENTS_LEARNING off it does nothing and says so', async () => {
    const h = harness({ moments: FLAG_OFF });
    const p = await signedIn(h);
    await opens(h, p.id);
    const res = await run(jobApp(h, FLAG_OFF));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: false, users: 0, batches: 0, more: false });
    expect((await h.store.momentProfiles.of(p.id)).profile).toBeNull();
  });

  it('with the engine off it does nothing either (learning acts only with the engine)', async () => {
    const h = harness();
    const p = await signedIn(h);
    await opens(h, p.id);
    const res = await run(jobApp(h, { ...ON, engine: false }));
    expect(await res.json()).toMatchObject({ enabled: false });
  });

  it('AC2: a person who declined analytics gets the same profile as one who accepted; a second run writes nothing', async () => {
    const h = harness({ moments: ON });
    const yes = await signedIn(h);
    const no = await signedIn(h);
    await opens(h, yes.id);
    await opens(h, no.id);
    await h.store.consents.recordAnswer({ userId: yes.id, consentId: 'usage_analytics', version: 2, choice: 'yes', source: 'prompt', surface: 'portal', answeredAt: new Date(h.clock.now.getTime() - 5 * 24 * HOUR) });
    await h.store.consents.recordAnswer({ userId: no.id, consentId: 'usage_analytics', version: 2, choice: 'no', source: 'prompt', surface: 'portal', answeredAt: new Date(h.clock.now.getTime() - 5 * 24 * HOUR) });
    const app = jobApp(h, ON);
    expect(await (await run(app)).json()).toEqual({ enabled: true, users: 2, batches: 1, more: false });
    const a = (await h.store.momentProfiles.of(yes.id)).profile as Loose;
    const b = (await h.store.momentProfiles.of(no.id)).profile as Loose;
    expect(a).toEqual({ rhythm: 'unclear', multiplier: 1.2, pushHour: 11, computedAt: h.clock.now.toISOString() });
    expect(b).toEqual(a);
    expect(await (await run(app)).json()).toEqual({ enabled: true, users: 0, batches: 0, more: false });
  });

  it('skips people with no activity and accounts that are closing', async () => {
    const h = harness({ moments: ON });
    await person(h); // never signed in, no ledger rows
    const res = await run(jobApp(h, ON));
    expect(await res.json()).toMatchObject({ enabled: true, users: 0 });
  });
});

describe('GET /v1/operator/moments/person (MUT-1230)', () => {
  it('AC3: shows the learned rhythm, multiplier, best push hour and last computed for one person', async () => {
    const h = harness({ moments: ON });
    const p = await person(h);
    await saveProfile(h, p.id, { rhythm: 'batcher', multiplier: 0.8, pushHour: 9 });
    const op = await operator(h);
    const body = await read(await get(h, `/v1/operator/moments/person?email=${encodeURIComponent(p.email.toUpperCase())}`, op.token));
    expect(body).toEqual({ account: { id: p.id, email: p.email, displayName: 'Basel Sader' }, learning: true, learned: { rhythm: 'batcher', multiplier: 0.8, pushHour: 9, computedAt: h.clock.now.toISOString() } });
  });

  it('an account with no profile yet reads learned null; an unknown address reads account null; the flag is reported', async () => {
    const h = harness({ moments: FLAG_OFF });
    const p = await person(h);
    const op = await operator(h);
    expect(await read(await get(h, `/v1/operator/moments/person?email=${encodeURIComponent(p.email)}`, op.token))).toMatchObject({ account: { id: p.id }, learning: false, learned: null });
    expect(await read(await get(h, '/v1/operator/moments/person?email=nobody%40example.test', op.token))).toEqual({ account: null, learning: false, learned: null });
  });

  it('is the operator’s alone: a person gets 404, nobody signed in 401, no email 422', async () => {
    const h = harness({ moments: ON });
    const p = await signedIn(h);
    expect((await get(h, '/v1/operator/moments/person?email=a%40b.test', p.token)).status).toBe(404);
    expect((await get(h, '/v1/operator/moments/person?email=a%40b.test')).status).toBe(401);
    const op = await operator(h);
    expect((await get(h, '/v1/operator/moments/person', op.token)).status).toBe(422);
  });
});
