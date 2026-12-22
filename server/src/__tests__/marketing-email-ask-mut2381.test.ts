import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { MARKETING_EMAIL_ID, marketingEmailRow } from '../consent/marketing-email.js';
import type { ConsentSource } from '../consent/rules.js';
import { CURRENT_TERMS } from '../legal.js';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { eligibleMoments } from '../moments/eligibility.js';
import { MARKETING_ASK_MOMENT_ID } from '../prompts/marketing-email-ask.js';
import { get, harness, json, PASSWORD, passwordSignIn, person, post, read, SAME_ORIGIN, type Harness } from './helpers/operator-harness.js';
import { setupTokenOf } from './helpers/provision.js';

/**
 * MUT-2381 (epic MUT-2316, ADR-724 addendum): one more marketing-email ask after a self-service sign-up that left the box
 * off. Due once, for 7 days, on every device; a yes is recorded as `signup_ask`, a no or a look records no consent.
 */
const DAY = 86_400_000;
let seq = 0;

function setup() {
  const events = memoryServerEvents();
  return { h: harness({ openSignup: true, moments: { engine: true, budget: DEFAULT_MOMENTS_BUDGET }, serverEvents: events }), events };
}
type Events = ReturnType<typeof memoryServerEvents>;

/** A self-service sign-up with the marketing box ticked or left off, signed in. */
async function signedUp(h: Harness, marketingEmail: boolean) {
  const email = `ask${++seq}@studio.example`;
  await h.app.request('/v1/signups', json({ email, locale: 'ar', turnstileToken: 'ok', consent: { termsVersion: CURRENT_TERMS.version, marketingEmail } }, SAME_ORIGIN));
  const token = setupTokenOf(h.outbox.list({ to: email }).at(-1)!.text.match(/http:\/\/localhost\/setup#[A-Za-z0-9_-]{43}/)![0]);
  expect((await h.app.request('/v1/account-setup', json({ token, password: PASSWORD, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, SAME_ORIGIN))).status).toBe(200);
  const user = (await h.store.users.findByEmail(email))!;
  return { userId: user.id, email, token: await passwordSignIn(h, email, PASSWORD) };
}

/** Someone with this latest answer (or none), not from the self-service screen. */
async function answered(h: Harness, source: ConsentSource | null, on = false) {
  const p = await person(h);
  if (source) await h.store.consents.recordWithHistory({ userId: p.id, ...marketingEmailRow({ on, source: source as 'settings', surface: 'portal', at: h.clock.now }) });
  return { userId: p.id, token: await passwordSignIn(h, p.email, p.password) };
}

const me = async (h: Harness, token: string) => (await read(await get(h, '/v1/me', token))) as { marketingEmailAsk?: unknown };
const step = (h: Harness, token: string, value: string, headers: Record<string, string> = {}) =>
  post(h, '/v1/me/marketing-email-ask', token, { step: value }, { ...SAME_ORIGIN, ...headers });
const answerOf = async (h: Harness, userId: string) => (await h.store.consents.answersOf(userId)).find((a) => a.consentId === MARKETING_EMAIL_ID) ?? null;
const historyOf = (h: Harness, userId: string) => h.store.consents.historyOf(userId, MARKETING_EMAIL_ID);
const asked = (events: Events) => events.events.filter((e) => e.name === 'marketing_ask').map((e) => e.properties);
const changed = (events: Events) => events.events.filter((e) => e.name === 'marketing_email_consent_changed').map((e) => e.properties);

afterEach(() => vi.restoreAllMocks());

describe('MUT-2381 the marketing-email ask after sign-up', () => {
  it('AC1: due after a self-service sign-up that left the box off, for 7 days', async () => {
    const { h } = setup();
    const p = await signedUp(h, false);
    expect((await me(h, p.token)).marketingEmailAsk).toEqual({ due: true });
    const start = h.clock.now.getTime();
    h.clock.now = new Date(start + 7 * DAY);
    const late = await passwordSignIn(h, p.email, PASSWORD);
    expect((await me(h, late)).marketingEmailAsk).toEqual({ due: true });
    h.clock.now = new Date(start + 7 * DAY + 1000);
    expect(await me(h, late)).not.toHaveProperty('marketingEmailAsk');
  });

  it('AC1: not due while the operator has the moment switched off', async () => {
    const { h } = setup();
    const p = await signedUp(h, false);
    vi.spyOn(h.store.moments, 'switches').mockResolvedValue([{ momentId: MARKETING_ASK_MOMENT_ID, enabled: false }] as never);
    expect(await me(h, p.token)).not.toHaveProperty('marketingEmailAsk');
  });

  it('AC2: never due for a ticked box', async () => {
    const { h } = setup();
    expect(await me(h, (await signedUp(h, true)).token)).not.toHaveProperty('marketingEmailAsk');
  });

  it.each([null, 'by_accountant', 'by_operator', 'by_malafat', 'setup_page', 'settings', 'existing_account'] as const)('AC2: never due, and a step does nothing, when the latest answer is a no from %s', async (source) => {
    const { h, events } = setup();
    const p = await answered(h, source);
    const before = await answerOf(h, p.userId);
    expect(await me(h, p.token)).not.toHaveProperty('marketingEmailAsk');
    const res = await step(h, p.token, 'accept');
    expect([res.status, await read(res)]).toEqual([200, { marketingEmail: false }]);
    expect(await answerOf(h, p.userId)).toEqual(before);
    expect([asked(events), changed(events), await h.store.reminders.userPromptsOf(p.userId)]).toEqual([[], [], null]);
  });

  it.each(['shown', 'accept', 'decline'])('AC3: %s ends the ask on every device, and a repeat changes nothing', async (value) => {
    const { h, events } = setup();
    const p = await signedUp(h, false);
    const other = await passwordSignIn(h, p.email, PASSWORD);
    const on = value === 'accept';
    expect(await read(await step(h, p.token, value))).toEqual({ marketingEmail: on });
    expect(await me(h, other)).not.toHaveProperty('marketingEmailAsk');
    const [history, sent] = [await historyOf(h, p.userId), events.events.length];
    expect(await read(await step(h, other, value))).toEqual({ marketingEmail: on });
    expect([await historyOf(h, p.userId), events.events.length]).toEqual([history, sent]);
  });

  it('AC3: needs a session, and only the three steps are taken', async () => {
    const { h } = setup();
    expect((await h.app.request('/v1/me/marketing-email-ask', json({ step: 'shown' }, SAME_ORIGIN))).status).toBe(401);
    expect((await step(h, (await signedUp(h, false)).token, 'later')).status).toBe(422);
  });

  it('AC4, AC8: accept records the person’s yes as signup_ask with the client’s surface, a history row and both events', async () => {
    const { h, events } = setup();
    const p = await signedUp(h, false);
    await step(h, p.token, 'shown', { 'x-app-platform': 'ios' });
    await step(h, p.token, 'accept', { 'x-app-platform': 'ios' });
    expect(await answerOf(h, p.userId)).toMatchObject({ choice: 'yes', source: 'signup_ask', surface: 'ios', version: 1, answeredAt: h.clock.now });
    expect((await historyOf(h, p.userId)).map((e) => [e.choice, e.source])).toEqual([['no', 'signup'], ['yes', 'signup_ask']]);
    expect(asked(events)).toEqual([{ step: 'shown', surface: 'ios' }, { step: 'accepted', surface: 'ios' }]);
    expect(changed(events).at(-1)).toEqual({ choice: 'in', source: 'signup_ask', surface: 'ios' });
  });

  it('AC4: accept after the answer changed in Settings records nothing', async () => {
    const { h, events } = setup();
    const p = await signedUp(h, false);
    await step(h, p.token, 'shown');
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    // On and off again: the no is now the person's own from Settings, not the sign-up's.
    for (const on of [true, false]) await h.store.consents.recordWithHistory({ userId: p.userId, ...marketingEmailRow({ on, source: 'settings', surface: 'portal', at: h.clock.now }) });
    const before = [await answerOf(h, p.userId), await historyOf(h, p.userId), changed(events)];
    expect(await read(await step(h, p.token, 'accept'))).toEqual({ marketingEmail: false });
    expect([await answerOf(h, p.userId), await historyOf(h, p.userId), changed(events)]).toEqual(before);
  });

  it('AC5: shown and decline leave the sign-up’s own no and its history as they were; a yes after a no is not taken', async () => {
    const { h, events } = setup();
    const p = await signedUp(h, false);
    const before = [await answerOf(h, p.userId), await historyOf(h, p.userId)];
    await step(h, p.token, 'shown');
    await step(h, p.token, 'decline');
    expect(await read(await step(h, p.token, 'accept'))).toEqual({ marketingEmail: false });
    expect([await answerOf(h, p.userId), await historyOf(h, p.userId)]).toEqual(before);
    expect(asked(events)).toEqual([{ step: 'shown', surface: 'portal' }, { step: 'declined', surface: 'portal' }]);
  });

  it('AC6: the generic prompt routes do not know the key, and the moments route takes no answer for it', async () => {
    const { h } = setup();
    const p = await signedUp(h, false);
    for (const answer of ['accept', 'ignored']) expect((await post(h, '/v1/me/prompts/marketingEmail/answer', p.token, { answer })).status).toBe(404);
    const event = { momentId: MARKETING_ASK_MOMENT_ID, kind: 'answered', answer: 'accept', channel: 'portal', at: h.clock.now.toISOString(), clientEventId: crypto.randomUUID() };
    expect((await post(h, '/v1/me/moments/events', p.token, { events: [event] })).status).toBe(422);
    expect((await me(h, p.token)).marketingEmailAsk).toEqual({ due: true });
    await step(h, p.token, 'shown');
    expect(JSON.stringify(await read(await get(h, '/v1/me/prompts', p.token)))).not.toContain('marketingEmail');
  });

  it('AC7: the arbiter never picks it, even named; showing it writes one shown row', async () => {
    const { h } = setup();
    const p = await signedUp(h, false);
    // Named by the client and nothing in its way: only the guard in `eligibleMoments` keeps it out.
    const { candidates } = await eligibleMoments({ store: h.store, userId: p.userId, surface: 'portal', clientCandidates: new Set([MARKETING_ASK_MOMENT_ID, 'ask.passkey']), profileId: null, userPrompts: null, discoveryPossible: false, periodReviewedOnPhone: false, invoicingForAll: false, taxEnvironment: null, now: h.clock.now } as never);
    const ids = candidates.map((c) => c.entry.id);
    expect(ids).toContain('ask.passkey');
    expect(ids).not.toContain(MARKETING_ASK_MOMENT_ID);
    const next = await get(h, `/v1/me/moments/next?surface=portal&slot=idle&candidates=${MARKETING_ASK_MOMENT_ID}`, p.token);
    expect(next.status).toBe(200);
    expect(JSON.stringify(await read(next))).not.toContain(MARKETING_ASK_MOMENT_ID);
    for (const value of ['shown', 'shown', 'decline']) await step(h, p.token, value);
    const rows = (await h.store.moments.eventsOf(p.userId, new Date(0))).filter((e) => e.momentId === MARKETING_ASK_MOMENT_ID);
    expect(rows.map((r) => [r.kind, r.class, r.channel])).toEqual([['shown', 'consent', 'portal']]);
  });

  it('AC9: Me reads neither prompts nor switches for someone the ask can’t be due for', async () => {
    const { h } = setup();
    const [ticked, provisioned, none] = [await signedUp(h, true), await answered(h, 'by_accountant'), await answered(h, null)];
    const prompts = vi.spyOn(h.store.reminders, 'userPromptsOf');
    const switches = vi.spyOn(h.store.moments, 'switches');
    const answers = vi.spyOn(h.store.consents, 'answersOf');
    for (const p of [ticked, provisioned, none]) await me(h, p.token);
    expect([prompts.mock.calls.length, switches.mock.calls.length, answers.mock.calls.length]).toEqual([0, 0, 3]);
  });
});
