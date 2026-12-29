import { newTrialOf, trialPolicyOf } from '../accountants/trials.js';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { trialPilotEndsAtOf } from '../billing/accountant-trial.js';
import { accountantHarness, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1352 (epic MUT-1351, ADR-469): an approved accountant gives the customer a free trial at set-up, sees it on the
 * desk and changes its length. Pilot window (to 1 Feb 2027): Business 1–60 days, 90 once the operator lifts the
 * customer, a pilot grant. After it: a chosen plan, 1–30 days. The harness clock starts on 6 Nov 2026, 11:00 Jerusalem.
 */
const PATH = '/v1/accountant/customers';
const TRIALS = { pilotEndsAt: trialPilotEndsAtOf('2027-02-01'), cohort: 'accountant' };
const AFTER_PILOT = new Date('2027-02-03T08:00:00Z');

const body = (over: Record<string, unknown> = {}) => ({
  email: `owner${Math.random().toString(36).slice(2, 8)}@cafe-nour.ps`,
  displayName: 'Samer Haddad',
  profileName: 'Café Nour',
  defaultCurrency: 'ILS',
  timezone: 'Asia/Jerusalem',
  locale: 'ar',
  ...over,
});

function harness(trials: typeof TRIALS | null = TRIALS) {
  return accountantHarness({ accountantProvisioning: true, accountantTrials: trials });
}

async function approved(h: AccountantHarness): Promise<Person> {
  const accountant = await person(h, { sharing: false });
  await h.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
  return accountant;
}

const create = (h: AccountantHarness, who: Person, payload: object, key: Record<string, string> = idem()) => h.app.request(PATH, json(payload, { ...who.auth, ...key }));
const desk = async (h: AccountantHarness, who: Person) => read(await h.app.request(PATH, { headers: who.auth }));
const change = (h: AccountantHarness, who: Person, userId: string, days: number, key: Record<string, string> = idem()) =>
  h.app.request(`${PATH}/${userId}/trial`, { ...json({ days }, { ...who.auth, ...key }), method: 'PUT' });
const reasonOf = async (res: Response) => (await read(res)).error.details?.reason;

async function withTrial(h: AccountantHarness, accountant: Person, trial: object = { days: 60 }) {
  const res = await create(h, accountant, body({ trial }));
  expect(res.status).toBe(201);
  return read(res);
}

describe('set-up with a trial (MUT-1352)', () => {
  it('refuses a trial while ACCOUNTANT_TRIALS is off, writes nothing, and the desk offers none', async () => {
    const h = harness(null);
    const accountant = await approved(h);
    const res = await create(h, accountant, body({ trial: { days: 30 } }));
    expect(res.status).toBe(422);
    expect(await reasonOf(res)).toBe('TRIALS_OFF');
    const list = await desk(h, accountant);
    expect(list.items).toEqual([]);
    expect(list.trialPolicy).toBeNull();
    // Without a trial everything is as before.
    const plain = await read(await create(h, accountant, body()));
    expect(plain.trial).toBeNull();
    expect(await h.store.billing.grantsOfUsers([plain.customer.userId])).toEqual([]);
  });

  it('in the pilot gives a Business pilot grant from today, named to the accountant, with the account', async () => {
    const h = harness();
    const accountant = await approved(h);
    const out = await withTrial(h, accountant, { days: 60 });
    expect(out.trial).toEqual({ phase: 'pilot', tier: 'BUSINESS', startDay: '2026-11-06', lastDay: '2027-01-04', endsAt: '2027-01-04T21:59:59.000Z', days: 60 });

    const [grant] = await h.store.billing.grantsOfUsers([out.customer.userId]);
    expect(grant).toMatchObject({ tier: 'BUSINESS', cohort: 'accountant', referredByUserId: accountant.userId, givenByUserId: accountant.userId, grantedBy: 'accountant', reason: 'accountant trial 60d', revokedAt: null });
    expect(await h.store.billing.hasLivePilot(out.customer.userId, h.now())).toBe(true);

    const audit = (await h.store.audit.listByOrganization(out.profile.id, 50)).find((e) => e.action === 'accountant.trial_given');
    expect(audit).toMatchObject({ actorId: accountant.userId, entityId: grant!.id, metadata: { phase: 'pilot', days: 60, tier: 'BUSINESS', lastDay: '2027-01-04' } });
  });

  it('in the pilot refuses more than 60 days or another plan, and writes nothing', async () => {
    const h = harness();
    const accountant = await approved(h);
    const tooLong = await create(h, accountant, body({ trial: { days: 61 } }));
    expect(tooLong.status).toBe(422);
    expect((await read(tooLong)).error.details).toMatchObject({ reason: 'TRIAL_DAYS_RANGE', max: 60 });
    expect(await reasonOf(await create(h, accountant, body({ trial: { days: 30, plan: 'SOLO' } })))).toBe('TRIAL_PLAN_PILOT');
    expect((await desk(h, accountant)).items).toEqual([]);
  });

  it('after the pilot needs a plan, up to 30 days, and gives a plain grant on that plan', async () => {
    const h = harness();
    h.setNow(AFTER_PILOT);
    const accountant = await approved(h);
    expect(await reasonOf(await create(h, accountant, body({ trial: { days: 30 } })))).toBe('TRIAL_PLAN_REQUIRED');
    const tooLong = await create(h, accountant, body({ trial: { days: 31, plan: 'SOLO' } }));
    expect((await read(tooLong)).error.details).toMatchObject({ reason: 'TRIAL_DAYS_RANGE', max: 30 });

    const out = await withTrial(h, accountant, { days: 30, plan: 'FIRM' });
    expect(out.trial).toMatchObject({ phase: 'after', tier: 'FIRM', startDay: '2027-02-03', lastDay: '2027-03-04', days: 30 });
    const [grant] = await h.store.billing.grantsOfUsers([out.customer.userId]);
    expect(grant).toMatchObject({ tier: 'FIRM', cohort: null, referredByUserId: null, givenByUserId: accountant.userId });
    expect(await h.store.billing.hasLivePilot(out.customer.userId, h.now())).toBe(false);
  });

  it('a replayed set-up never grants twice', async () => {
    const h = harness();
    const accountant = await approved(h);
    const key = idem();
    const payload = body({ trial: { days: 45 } });
    const first = await read(await create(h, accountant, payload, key));
    const again = await create(h, accountant, payload, key);
    expect(again.headers.get('Idempotent-Replayed')).toBe('true');
    expect((await read(again)).trial).toEqual(first.trial);
    expect(await h.store.billing.grantsOfUsers([first.customer.userId])).toHaveLength(1);
  });
});

describe('the desk shows the trial (MUT-1352)', () => {
  it('names each row’s trial and the page’s policy; the operator’s lift raises the cap to 90', async () => {
    const h = harness();
    const accountant = await approved(h);
    const out = await withTrial(h, accountant, { days: 30 });
    await create(h, accountant, body());

    const list = await desk(h, accountant);
    expect(list.trialPolicy).toEqual({ phase: 'pilot', maxDays: 60 });
    const row = list.items.find((r: { userId: string }) => r.userId === out.customer.userId);
    expect(row.trial).toEqual({ ...out.trial, maxDays: 60, changeable: true });
    expect(list.items.find((r: { userId: string }) => r.userId !== out.customer.userId).trial).toBeNull();

    await h.store.features.grant({ userId: out.customer.userId, feature: 'trial_cap_90', grantedBy: 'test', at: h.now(), audit: [] });
    expect((await desk(h, accountant)).items.find((r: { userId: string }) => r.userId === out.customer.userId).trial.maxDays).toBe(90);
  });

  it('after the pilot: the policy is 30 with a plan, and a pilot trial still running can no longer change', async () => {
    const h = harness();
    const accountant = await approved(h);
    h.setNow(new Date('2027-01-20T08:00:00Z'));
    const out = await withTrial(h, accountant, { days: 60 });
    h.setNow(new Date('2027-02-01T08:00:00Z'));
    const list = await desk(h, accountant);
    expect(list.trialPolicy).toEqual({ phase: 'after', maxDays: 30 });
    // A trial started before the window closed keeps its full length.
    expect(list.items[0].trial).toMatchObject({ phase: 'pilot', lastDay: out.trial.lastDay, days: 60, changeable: false });
  });

  it('shows no trial once it has ended', async () => {
    const h = harness();
    const accountant = await approved(h);
    await withTrial(h, accountant, { days: 2 });
    h.setNow(new Date('2026-11-08T08:00:00Z'));
    expect((await desk(h, accountant)).items[0].trial).toBeNull();
  });
});

describe('PUT /v1/accountant/customers/{userId}/trial (MUT-1352)', () => {
  it('changes the length from the first day, replacing the grant in one write, and audits it', async () => {
    const h = harness();
    const accountant = await approved(h);
    const out = await withTrial(h, accountant, { days: 30 });
    const [before] = await h.store.billing.grantsOfUsers([out.customer.userId]);
    h.setNow(new Date('2026-11-20T08:00:00Z'));

    const res = await change(h, accountant, out.customer.userId, 45);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ phase: 'pilot', tier: 'BUSINESS', startDay: '2026-11-06', lastDay: '2026-12-20', endsAt: '2026-12-20T21:59:59.000Z', days: 45, maxDays: 60, changeable: true });

    expect((await h.store.billing.getGrant(before!.id))?.revokedAt).toEqual(h.now());
    const live = await h.store.billing.listGrants({ userId: out.customer.userId, activeAt: h.now() });
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ cohort: 'accountant', referredByUserId: accountant.userId, givenByUserId: accountant.userId, reason: 'accountant trial 45d' });
    const audit = (await h.store.audit.listByOrganization(out.profile.id, 50)).find((e) => e.action === 'accountant.trial_changed');
    expect(audit).toMatchObject({ actorId: accountant.userId, metadata: { phase: 'pilot', fromDays: 30, toDays: 45, lastDay: '2026-12-20' } });
    // The desk keeps the first day.
    expect((await desk(h, accountant)).items[0].trial).toMatchObject({ startDay: '2026-11-06', days: 45 });
  });

  it('holds the cap at 60 until the operator lifts the customer to 90', async () => {
    const h = harness();
    const accountant = await approved(h);
    const out = await withTrial(h, accountant, { days: 60 });
    const refused = await change(h, accountant, out.customer.userId, 90);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'TRIAL_DAYS_RANGE', max: 60 });
    await h.store.features.grant({ userId: out.customer.userId, feature: 'trial_cap_90', grantedBy: 'test', at: h.now(), audit: [] });
    const res = await change(h, accountant, out.customer.userId, 90);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ days: 90, lastDay: '2027-02-03', maxDays: 90 });
  });

  it('refuses a last day before today', async () => {
    const h = harness();
    const accountant = await approved(h);
    const out = await withTrial(h, accountant, { days: 30 });
    h.setNow(new Date('2026-11-20T08:00:00Z'));
    expect(await reasonOf(await change(h, accountant, out.customer.userId, 10))).toBe('TRIAL_DAYS_RANGE');
    // The last day may be today.
    expect((await change(h, accountant, out.customer.userId, 15)).status).toBe(200);
  });

  it('is 404 for another accountant, a customer with no trial, or once it ended', async () => {
    const h = harness();
    const accountant = await approved(h);
    const other = await approved(h);
    const out = await withTrial(h, accountant, { days: 5 });
    const plain = await read(await create(h, accountant, body()));
    expect((await change(h, other, out.customer.userId, 10)).status).toBe(404);
    expect((await change(h, accountant, plain.customer.userId, 10)).status).toBe(404);
    h.setNow(new Date('2026-11-12T08:00:00Z'));
    expect((await change(h, accountant, out.customer.userId, 20)).status).toBe(404);
  });

  it('is 409 TRIAL_OTHER_GRANT while another live grant covers the customer', async () => {
    const h = harness();
    const accountant = await approved(h);
    const out = await withTrial(h, accountant, { days: 30 });
    await h.store.billing.createGrant({ id: randomUUID(), userId: out.customer.userId, organizationId: null, tier: 'BUSINESS', reason: 'operator', expiresAt: null, grantedBy: 'admin', at: h.now(), audit: [] });
    const res = await change(h, accountant, out.customer.userId, 40);
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('TRIAL_OTHER_GRANT');
    expect((await desk(h, accountant)).items[0].trial.changeable).toBe(false);
  });

  it('is 403 TRIAL_WINDOW_CLOSED for a pilot trial after the window; an after-pilot trial still changes', async () => {
    const h = harness();
    const accountant = await approved(h);
    h.setNow(new Date('2027-01-20T08:00:00Z'));
    const pilot = await withTrial(h, accountant, { days: 60 });
    h.setNow(new Date('2027-01-31T22:30:00Z'));
    const closed = await change(h, accountant, pilot.customer.userId, 59);
    expect(closed.status).toBe(403);
    expect((await read(closed)).error.code).toBe('TRIAL_WINDOW_CLOSED');

    h.setNow(AFTER_PILOT);
    const after = await withTrial(h, accountant, { days: 10, plan: 'SOLO' });
    const res = await change(h, accountant, after.customer.userId, 30);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ phase: 'after', tier: 'SOLO', days: 30, maxDays: 30 });
    expect(await reasonOf(await change(h, accountant, after.customer.userId, 31))).toBe('TRIAL_DAYS_RANGE');
  });

  it('needs a key, and a replay changes once', async () => {
    const h = harness();
    const accountant = await approved(h);
    const out = await withTrial(h, accountant, { days: 30 });
    const noKey = await h.app.request(`${PATH}/${out.customer.userId}/trial`, { ...json({ days: 40 }, accountant.auth), method: 'PUT' });
    expect((await read(noKey)).error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const key = idem();
    expect((await change(h, accountant, out.customer.userId, 40, key)).status).toBe(200);
    const again = await change(h, accountant, out.customer.userId, 40, key);
    expect(again.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await h.store.billing.grantsOfUsers([out.customer.userId])).toHaveLength(2);
  });

  it('refuses while trials are off', async () => {
    const h = harness(null);
    const accountant = await approved(h);
    const plain = await read(await create(h, accountant, body()));
    expect(await reasonOf(await change(h, accountant, plain.customer.userId, 10))).toBe('TRIALS_OFF');
  });
});

describe('GET /v1/billing shows an after-pilot trial (MUT-1352)', () => {
  it('names the plan, the days and who gave it while it covers the person; a pilot trial shows as `pilot` instead', async () => {
    const h = harness();
    h.setNow(AFTER_PILOT);
    const accountant = await approved(h);
    const client = await person(h, { sharing: false });
    const base = { userId: client.userId, organizationId: null, reason: 'accountant trial 30d', grantedBy: 'accountant', audit: [] };
    await h.store.billing.createGrant({ id: randomUUID(), ...base, tier: 'SOLO', at: h.now(), expiresAt: new Date('2027-03-04T21:59:59Z'), givenByUserId: accountant.userId });

    const billing = await read(await h.app.request('/v1/billing', { headers: client.auth }));
    expect(billing.accountantTrial).toEqual({ plan: 'SOLO', startDay: '2027-02-03', lastDay: '2027-03-04', endsAt: '2027-03-04T21:59:59.000Z', givenBy: { name: expect.any(String) } });
    expect(billing.pilot).toBeNull();

    h.setNow(new Date('2027-03-05T08:00:00Z'));
    expect((await read(await h.app.request('/v1/billing', { headers: client.auth }))).accountantTrial).toBeNull();
  });

  it('is null for a pilot trial (shown as the pilot) and for an operator grant', async () => {
    const h = harness();
    const accountant = await approved(h);
    const client = await person(h, { sharing: false });
    await h.store.billing.createGrant({ id: randomUUID(), userId: client.userId, organizationId: null, tier: 'BUSINESS', reason: 'accountant trial 60d', grantedBy: 'accountant', at: h.now(), expiresAt: new Date('2027-01-04T21:59:59Z'), cohort: 'accountant', referredByUserId: accountant.userId, givenByUserId: accountant.userId, audit: [] });
    const billing = await read(await h.app.request('/v1/billing', { headers: client.auth }));
    expect(billing.accountantTrial).toBeNull();
    expect(billing.pilot).toMatchObject({ cohort: 'accountant' });
  });
});

describe('MUT-2630: no trial is given any more', () => {
  const off = { pilotEndsAt: new Date('2027-03-01T00:00:00Z'), cohort: 'c', givingOff: true };
  it('a set-up with a trial is refused and the desk offers none', () => {
    expect(trialPolicyOf(off, new Date('2027-01-10T09:00:00Z'))).toBeNull();
    expect(() => newTrialOf(off, { days: 30 }, 'accountant', new Date('2027-01-10T09:00:00Z'))).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
  });
});
