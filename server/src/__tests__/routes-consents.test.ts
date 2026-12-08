import { describe, expect, it } from 'vitest';
import { get, harness, json, operator, passwordSignIn, person, read, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1112 (epic MUT-1110, ADR-386): GET /v1/me/consents, PUT /v1/me/consents/{consentId}, `consents` on GET /v1/me and
 * GET /v1/operator/consents. The re-ask rules end to end, the anonymous counts (prompt only, once per new or changed
 * answer; device scope once per Idempotency-Key), the 404/422s, a phone token alongside the portal's session, and the
 * operator gate.
 */
const USAGE = '/v1/me/consents/usage_analytics';
const DESK = '/v1/me/consents/notifications_desk';
const REMINDERS = '/v1/me/consents/notifications_reminders';

const put = (h: Harness, path: string, token: string, body: unknown, extra: Record<string, string> = {}) => h.app.request(path, json(body, { ...withSession(token), ...extra }, 'PUT'));
const usageState = async (h: Harness, token: string): Promise<Loose> => (await read(await get(h, '/v1/me/consents', token))).consents.find((c: Loose) => c.id === 'usage_analytics');
const counts = async (h: Harness) => h.store.consents.counts();
const prompt = (version: number, choice: 'yes' | 'no', surface = 'ios') => ({ version, choice, source: 'prompt', surface });

async function signedIn(h: Harness) {
  const p = await person(h);
  return { ...p, token: await passwordSignIn(h, p.email, p.password) };
}

describe('GET /v1/me/consents and PUT /v1/me/consents/{consentId} (MUT-1112)', () => {
  it('asks someone who never answered, and GET /v1/me carries the same list', async () => {
    const h = harness();
    const p = await signedIn(h);
    const res = await get(h, '/v1/me/consents', p.token);
    expect(res.status).toBe(200);
    const never = [
      { id: 'usage_analytics', version: 2, answer: null, ask: true },
      { id: 'receipt_ai', version: 2, answer: null, ask: true },
    ];
    expect(await read(res)).toEqual({ consents: never });
    expect((await read(await get(h, '/v1/me', p.token))).consents).toEqual(never);
  });

  it('AC2: a yes is kept with the account and never asked again, on any device', async () => {
    const h = harness();
    const p = await signedIn(h);
    const res = await put(h, USAGE, p.token, prompt(2, 'yes'));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ id: 'usage_analytics', version: 2, answer: { version: 2, choice: 'yes', answeredAt: h.clock.now.toISOString() }, ask: false });
    const phone = await h.app.request('/v1/device-sessions', json({ email: p.email, password: p.password }));
    expect(phone.status).toBe(201);
    const bearer = { authorization: `Bearer ${(await read(phone)).token as string}` };
    const fromPhone = await read(await h.app.request('/v1/me/consents', { headers: bearer }));
    expect(fromPhone.consents[0]).toMatchObject({ answer: { choice: 'yes' }, ask: false });
  });

  it('AC1: a v1 decline from the prompt or a legacy upload is asked exactly once at v2', async () => {
    const h = harness();
    for (const source of ['prompt', 'legacy'] as const) {
      const p = await signedIn(h);
      expect((await put(h, USAGE, p.token, { version: 1, choice: 'no', source, surface: 'ios' })).status).toBe(200);
      expect(await usageState(h, p.token)).toMatchObject({ answer: { version: 1, choice: 'no' }, ask: true });
      await put(h, USAGE, p.token, prompt(2, 'no'));
      expect(await usageState(h, p.token)).toMatchObject({ answer: { version: 2, choice: 'no' }, ask: false });
    }
  });

  it('a Settings or You "off" is final under any version', async () => {
    const h = harness();
    const p = await signedIn(h);
    await put(h, USAGE, p.token, { version: 1, choice: 'no', source: 'settings', surface: 'portal' });
    expect(await usageState(h, p.token)).toMatchObject({ ask: false });
  });

  it('a legacy answer is kept only when the person has none', async () => {
    const h = harness();
    const p = await signedIn(h);
    await put(h, USAGE, p.token, prompt(2, 'yes', 'portal'));
    const res = await put(h, USAGE, p.token, { version: 1, choice: 'no', source: 'legacy', surface: 'ios' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ answer: { version: 2, choice: 'yes' }, ask: false });
  });

  it('AC3: counts prompt answers only, once per new or changed answer, per version and surface', async () => {
    const h = harness();
    const a = await signedIn(h);
    const b = await signedIn(h);
    await put(h, USAGE, a.token, prompt(2, 'yes'));
    await put(h, USAGE, a.token, prompt(2, 'yes'));
    await put(h, USAGE, b.token, { version: 1, choice: 'no', source: 'legacy', surface: 'android' });
    await put(h, USAGE, b.token, prompt(2, 'no', 'android'));
    await put(h, USAGE, b.token, { version: 2, choice: 'yes', source: 'settings', surface: 'android' });
    expect(await counts(h)).toEqual([
      { consentId: 'usage_analytics', version: 2, surface: 'android', choice: 'no', count: 1 },
      { consentId: 'usage_analytics', version: 2, surface: 'ios', choice: 'yes', count: 1 },
    ]);
  });

  it('a device-scope answer stores nothing about the person, needs an Idempotency-Key and counts once per key', async () => {
    const h = harness();
    const p = await signedIn(h);
    expect((await put(h, DESK, p.token, prompt(1, 'yes'))).status).toBe(422);
    const key = { 'idempotency-key': 'desk-ask-0001' };
    const first = await put(h, DESK, p.token, prompt(1, 'yes'), key);
    expect(first.status).toBe(202);
    expect(await read(first)).toEqual({ id: 'notifications_desk', counted: true });
    const retry = await put(h, DESK, p.token, prompt(1, 'yes'), key);
    expect(retry.status).toBe(202);
    expect(retry.headers.get('idempotent-replayed')).toBe('true');
    await put(h, DESK, p.token, prompt(1, 'no', 'android'), { 'idempotency-key': 'desk-ask-0002' });
    expect(await read(await put(h, DESK, p.token, { version: 1, choice: 'no', source: 'settings', surface: 'ios' }, { 'idempotency-key': 'desk-ask-0003' }))).toEqual({ id: 'notifications_desk', counted: false });
    expect(await counts(h)).toEqual([
      { consentId: 'notifications_desk', version: 1, surface: 'android', choice: 'no', count: 1 },
      { consentId: 'notifications_desk', version: 1, surface: 'ios', choice: 'yes', count: 1 },
    ]);
    expect(await h.store.consents.answersOf(p.id)).toEqual([]);
    expect((await read(await get(h, '/v1/me/consents', p.token))).consents.map((c: Loose) => c.id)).toEqual(['usage_analytics', 'receipt_ai']);
  });

  it('MUT-1237: the reminders ask counts like the desk ask, under its own id, and stores nothing about the person', async () => {
    const h = harness();
    const p = await signedIn(h);
    const first = await put(h, REMINDERS, p.token, prompt(1, 'no'), { 'idempotency-key': 'reminders-ask-0001' });
    expect(first.status).toBe(202);
    expect(await read(first)).toEqual({ id: 'notifications_reminders', counted: true });
    await put(h, REMINDERS, p.token, prompt(1, 'yes', 'android'), { 'idempotency-key': 'reminders-ask-0002' });
    expect((await put(h, REMINDERS, p.token, prompt(1, 'yes', 'portal'), { 'idempotency-key': 'reminders-ask-0003' })).status).toBe(422);
    expect(await counts(h)).toEqual([
      { consentId: 'notifications_reminders', version: 1, surface: 'android', choice: 'yes', count: 1 },
      { consentId: 'notifications_reminders', version: 1, surface: 'ios', choice: 'no', count: 1 },
    ]);
    expect(await h.store.consents.answersOf(p.id)).toEqual([]);
  });

  it('404s an unknown consent and 422s a bad version, surface, source or body', async () => {
    const h = harness();
    const p = await signedIn(h);
    const key = { 'idempotency-key': 'desk-ask-0009' };
    expect((await put(h, '/v1/me/consents/nope', p.token, prompt(1, 'yes'))).status).toBe(404);
    expect((await put(h, USAGE, p.token, prompt(3, 'yes'))).status).toBe(422);
    expect((await put(h, USAGE, p.token, prompt(2, 'yes', 'desktop'))).status).toBe(422);
    expect((await put(h, USAGE, p.token, { ...prompt(2, 'yes'), source: 'agent' })).status).toBe(422);
    expect((await put(h, USAGE, p.token, { ...prompt(2, 'yes'), extra: true })).status).toBe(422);
    expect((await put(h, DESK, p.token, prompt(1, 'yes', 'portal'), key)).status).toBe(422);
    expect((await put(h, DESK, p.token, { version: 1, choice: 'no', source: 'legacy', surface: 'ios' }, { 'idempotency-key': 'desk-ask-0010' })).status).toBe(422);
    expect(await counts(h)).toEqual([]);
  });

  it('MUT-1253: the AI reading agreement is kept with the account under its version, surface and time', async () => {
    const h = harness();
    const p = await signedIn(h);
    const res = await put(h, '/v1/me/consents/receipt_ai', p.token, { version: 2, choice: 'yes', source: 'settings', surface: 'portal' });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ id: 'receipt_ai', version: 2, answer: { version: 2, choice: 'yes', answeredAt: h.clock.now.toISOString() }, ask: false });
    expect(await h.store.consents.answersOf(p.id)).toEqual([expect.objectContaining({ consentId: 'receipt_ai', version: 2, choice: 'yes', source: 'settings', surface: 'portal', answeredAt: h.clock.now })]);
  });

  it('401s without a session', async () => {
    const h = harness();
    expect((await h.app.request('/v1/me/consents')).status).toBe(401);
    expect((await h.app.request(USAGE, json(prompt(2, 'yes'), {}, 'PUT'))).status).toBe(401);
  });
});

describe('GET /v1/operator/consents (MUT-1112)', () => {
  it('404s a non-operator', async () => {
    const h = harness();
    const p = await signedIn(h);
    expect((await get(h, '/v1/operator/consents', p.token)).status).toBe(404);
  });

  it('AC3: the yes rate per version and surface, hiding counts under 5', async () => {
    const h = harness();
    const op = await operator(h);
    for (let i = 0; i < 6; i++) await h.store.consents.countAnswer({ consentId: 'usage_analytics', version: 2, surface: 'ios', choice: 'yes' });
    for (let i = 0; i < 9; i++) await h.store.consents.countAnswer({ consentId: 'usage_analytics', version: 2, surface: 'ios', choice: 'no' });
    for (let i = 0; i < 2; i++) await h.store.consents.countAnswer({ consentId: 'usage_analytics', version: 1, surface: 'ios', choice: 'yes' });
    const res = await get(h, '/v1/operator/consents', op.token);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.minShown).toBe(5);
    expect(body.rows.find((r: Loose) => r.consentId === 'usage_analytics' && r.version === 2 && r.surface === 'ios')).toEqual({ consentId: 'usage_analytics', version: 2, current: true, surface: 'ios', yes: 6, no: 9, yesRate: 0.4 });
    expect(body.rows.find((r: Loose) => r.consentId === 'usage_analytics' && r.version === 1 && r.surface === 'ios')).toMatchObject({ current: false, yes: null, no: null, yesRate: null });
    // usage v2 and v1 on 3 surfaces, notifications_desk and notifications_reminders (MUT-1237) on 2 each, receipt_ai v2
    // and v1 (MUT-1253, MUT-1319) on 3.
    expect(body.rows).toHaveLength(16);
  });
});
