import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { pilotRecipientsOf } from '../billing/pilot-recipients.js';
import { ADMIN, get, harness, json, minutes, passwordSignIn, person, read, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1102 (epic MUT-1101, ADR-388): the pilot grace and stages end to end (memory store), and what older clients see.
 * The harness clock starts 27 Oct 2026 09:00Z (11:00 Jerusalem, +02 after the 25 Oct change).
 */
const PILOT = { tier: 'BUSINESS', reason: 'pilot Nasser & Co', cohort: 'dec-2026' } as const;
// A pilot ending at 11:30 Jerusalem on 27 Oct: its grace runs to 3 Nov 23:59:59 Jerusalem.
const GRACE_ENDS = '2026-11-03T21:59:59.000Z';
const adminGrant = (h: Harness, body: Record<string, unknown>) => h.app.request('/admin/v1/billing/grants', json(body, ADMIN));

async function signedIn(h: Harness) {
  const p = await person(h);
  const token = await passwordSignIn(h, p.email, p.password);
  return {
    ...p,
    token,
    billing: async () => (await read(await get(h, '/v1/billing', token))) as Loose,
    me: async () => (await read(await get(h, '/v1/me', token))) as Loose,
  };
}

async function signedInAgain(h: Harness, p: { email: string; password: string }) {
  const token = await passwordSignIn(h, p.email, p.password);
  return {
    billing: async () => (await read(await get(h, '/v1/billing', token))) as Loose,
    me: async () => (await read(await get(h, '/v1/me', token))) as Loose,
  };
}

async function business(h: Harness, token: string): Promise<string> {
  const res = await h.app.request('/v1/profiles', json({ name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...withSession(token), 'idempotency-key': randomUUID() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

async function coOwn(h: Harness, userId: string, organizationId: string) {
  const audit = { organizationId, actorType: 'ADMIN' as const, actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: userId, requestId: 'test' };
  expect((await h.store.memberships.grantOwner(userId, organizationId, h.clock.now, 3, audit)).kind).toBe('granted');
}

const pilotEnding = async (h: Harness, userId: string) =>
  read(await adminGrant(h, { ...PILOT, userId, expiresAt: new Date(h.clock.now.getTime() + 30 * 60_000).toISOString() }));

describe('MUT-1102 pilot grace (PILOT_END on)', () => {
  it('keeps the grant’s tier for the grace; the wire still says OPERATOR (older phones), `pilotEnded` tells the grace', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const tester = await signedIn(h);
    const grant = await pilotEnding(h, tester.id);
    // On its last day: stage `end`, the plain shape otherwise.
    expect((await tester.billing()).pilot).toMatchObject({ endsAt: grant.expiresAt, stage: 'end' });

    minutes(h, 60);
    const me = await tester.me();
    for (const profile of me.profiles) expect(profile.billing).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: GRACE_ENDS, paused: false });
    const billing = await tester.billing();
    expect(billing.pilot).toBeNull();
    expect(billing.pilotEnded).toEqual({ cohort: 'dec-2026', endedAt: grant.expiresAt, graceEndsAt: GRACE_ENDS, stage: 'grace' });
    expect(billing.currentPlan).toBe('business');
  });

  it('after the grace: the normal order, and `pilotEnded.stage` is grace_over', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const tester = await signedIn(h);
    await pilotEnding(h, tester.id);
    h.clock.now = new Date(GRACE_ENDS);
    // A week on, the first session is gone: sign in again.
    const later = await signedInAgain(h, tester);
    for (const profile of (await later.me()).profiles) expect(profile.billing.source).not.toBe('OPERATOR');
    expect((await later.billing()).pilotEnded).toMatchObject({ graceEndsAt: GRACE_ENDS, stage: 'grace_over' });
  });

  it('a revoke ends the pilot at once: no grace, and `pilotEnded` carries no grace fields', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const tester = await signedIn(h);
    const grant = await read(await adminGrant(h, { ...PILOT, userId: tester.id }));
    expect((await h.app.request(`/admin/v1/billing/grants/${grant.id}`, { method: 'DELETE', headers: ADMIN })).status).toBe(200);
    for (const profile of (await tester.me()).profiles) expect(profile.billing.source).not.toBe('OPERATOR');
    const ended = (await tester.billing()).pilotEnded;
    expect(ended).toMatchObject({ cohort: 'dec-2026' });
    expect(ended).not.toHaveProperty('graceEndsAt');
    expect(ended).not.toHaveProperty('stage');
  });

  it('co-owners of the creator’s business see the creator’s grace on it', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const creator = await signedIn(h);
    const partner = await signedIn(h);
    const studio = await business(h, creator.token);
    await coOwn(h, partner.id, studio);
    await pilotEnding(h, creator.id);
    minutes(h, 60);
    const shared = (await partner.me()).profiles.find((p: { id: string }) => p.id === studio);
    expect(shared.billing).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: GRACE_ENDS, paused: false });
    // The co-owner's own profiles are theirs: no pilot, no grace.
    expect((await partner.billing()).pilotEnded).toBeNull();
  });

  it('billing:status names the grace and its end (the admin status read)', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const tester = await signedIn(h);
    await pilotEnding(h, tester.id);
    minutes(h, 60);
    const status = await read(await h.app.request(`/admin/v1/billing/status?email=${encodeURIComponent(tester.email)}`, { headers: ADMIN }));
    for (const profile of status.profiles) {
      expect(profile.billing.source).toBe('OPERATOR');
      expect(profile.pilotGraceUntil).toBe(GRACE_ENDS);
    }
  });
});

describe('MUT-1102 PILOT_END off: today’s behaviour', () => {
  it('no grace, and `pilot` / `pilotEnded` have exactly the shape of before', async () => {
    const h = harness();
    const tester = await signedIn(h);
    const grant = await pilotEnding(h, tester.id);
    expect((await tester.billing()).pilot).not.toHaveProperty('stage');
    minutes(h, 60);
    for (const profile of (await tester.me()).profiles) expect(profile.billing.source).not.toBe('OPERATOR');
    expect((await tester.billing()).pilotEnded).toEqual({ cohort: 'dec-2026', endedAt: grant.expiresAt });
    const status = await read(await h.app.request(`/admin/v1/billing/status?email=${encodeURIComponent(tester.email)}`, { headers: ADMIN }));
    for (const profile of status.profiles) expect(profile.pilotGraceUntil).toBeNull();
  });
});

describe('MUT-1102 pilotRecipientsOf (plan T6)', () => {
  it('the creator, then each co-owner of the creator’s businesses once; not disabled people', async () => {
    const h = harness();
    const creator = await signedIn(h);
    const partner = await signedIn(h);
    const gone = await signedIn(h);
    const one = await business(h, creator.token);
    const two = await business(h, creator.token);
    await coOwn(h, partner.id, one);
    await coOwn(h, partner.id, two);
    await coOwn(h, gone.id, one);
    await h.store.users.setStatus(gone.id, 'DISABLED', h.clock.now);
    expect(await pilotRecipientsOf(h.store, creator.id)).toEqual([
      { userId: creator.id, role: 'creator', organizationIds: [] },
      { userId: partner.id, role: 'co-owner', organizationIds: expect.arrayContaining([one, two]) },
    ]);
  });

  it('a creator with no businesses is told alone', async () => {
    const h = harness();
    const creator = await signedIn(h);
    expect(await pilotRecipientsOf(h.store, creator.id)).toEqual([{ userId: creator.id, role: 'creator', organizationIds: [] }]);
  });
});
