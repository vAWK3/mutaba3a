import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import type { UsagePlan } from '../usage/kinds.js';
import type * as PlanOf from '../usage/plan-of.js';
import { DAY, ORIGIN, T0, businessOf, inviteAccountant, issuingHarness, json, person, read, setIssuesElsewhere, shared, signedIn, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-675: the Get started state. The steps are derived from real facts across the profiles a person owns and
 * un-complete when a fact reverses; the dismissal is one answer per person that every device sees; an accountant with a
 * grant gets no steps; nothing about the card is logged. The payer's plan is scripted (as in MUT-736's tests); the rest
 * is the real app over the memory store.
 */
let payerPlan: UsagePlan = 'solo';
vi.mock('../usage/plan-of.js', async (original) => ({ ...(await original<typeof PlanOf>()), payerPlanOf: vi.fn(async () => payerPlan) }));
afterEach(() => void (payerPlan = 'solo'));

const GET = '/v1/me/get-started';
const DISMISS = '/v1/me/get-started/dismiss';
const box = new TokenBox('route-test-secret-with-at-least-32-characters');
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '777777715', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

function harness(over: Parameters<typeof issuingHarness>[0] = {}) {
  const client = new FakeTaxAuthority();
  return issuingHarness({ invoicingForAll: true, taxAuthority: { client, box, stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 }, ...over });
}

const state = async (h: AccountantHarness, who: Person) => {
  const res = await h.app.request(GET, { headers: who.auth });
  expect(res.status).toBe(200);
  return (await read(res)) as { steps: { id: string; done: boolean }[]; dismissed: boolean };
};
const stepsOf = async (h: AccountantHarness, who: Person) => Object.fromEntries((await state(h, who)).steps.map((s) => [s.id, s.done]));
const idsOf = async (h: AccountantHarness, who: Person) => (await state(h, who)).steps.map((s) => s.id);

/** A business profile with its details and numbering saved: issuing is ready. */
async function readyBusiness(h: AccountantHarness, owner: Person): Promise<{ profileId: string; on: Record<string, string> }> {
  const profileId = await businessOf(h, owner, 'Nour Studio');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  return { profileId, on };
}

/** The Tax Authority's stand-in sign-in, approved: the profile is connected. */
async function connect(h: AccountantHarness, on: Record<string, string>) {
  const started = await read(await h.app.request('/v1/issuing/tax-authority/connect', { method: 'POST', headers: { ...on, origin: ORIGIN } }));
  const stateToken = new URL(started.authorizeUrl).searchParams.get('state')!;
  expect((await h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(stateToken)}`)).headers.get('location')).toContain('taxAuthority=connected');
}

describe('GET /v1/me/get-started (MUT-675)', () => {
  it('needs a signed-in person', async () => {
    const h = harness();
    expect((await h.app.request(GET)).status).toBe(401);
    expect((await h.app.request(DISMISS, { method: 'POST' })).status).toBe(401);
  });

  it('a new account with no business profile has the scan and accountant steps, neither done, and is not dismissed', async () => {
    const h = harness();
    const who = await person(h);
    expect(await state(h, who)).toEqual({ steps: [{ id: 'scan', done: false }, { id: 'accountant', done: false }], dismissed: false });
  });

  it('steps appear only when their feature is on for the account', async () => {
    const h = harness();
    const noSharing = await person(h, { sharing: false });
    // MUT-2892: every owner may invite; only the off row takes the step away.
    expect(await idsOf(h, noSharing)).toEqual(['scan', 'accountant']);
    await h.store.features.turnOff({ userId: noSharing.userId, feature: 'accountant_access_off', by: 'operator', reason: 'Test', at: h.now(), audit: [] });
    expect(await idsOf(h, noSharing)).toEqual(['scan']);
    await h.store.features.grant({ userId: noSharing.userId, feature: 'agent_access', grantedBy: 'test', at: h.now(), audit: [] });
    expect(await idsOf(h, noSharing)).toEqual(['scan', 'claude']);
    const withBusiness = await person(h);
    await businessOf(h, withBusiness);
    // MUT-788: owning a business profile adds its first client and first expense, ahead of the rest.
    expect(await idsOf(h, withBusiness)).toEqual(['client', 'expense', 'invoicing', 'tax_authority', 'scan', 'accountant']);
  });

  it('MUT-788: a business profile adds "Add a client" and "Record an expense", ticked once each exists', async () => {
    const h = harness();
    const who = await person(h);
    const profileId = await businessOf(h, who);
    expect(await stepsOf(h, who)).toMatchObject({ client: false, expense: false });
    expect((await h.app.request('/v1/customers', json({ name: 'Layla' }, { ...who.on(profileId), 'idempotency-key': 'mut788-first-client' }, 'POST'))).status).toBeLessThan(300);
    expect(await stepsOf(h, who)).toMatchObject({ client: true, expense: false });
  });

  it('invoicing follows the setup: not done with the details only, done once the numbering is answered', async () => {
    const h = harness();
    const who = await person(h);
    const profileId = await businessOf(h, who);
    expect((await stepsOf(h, who)).invoicing).toBe(false);
    expect((await h.app.request('/v1/issuer', json(ISSUER, who.on(profileId), 'PUT'))).status).toBe(200);
    expect((await stepsOf(h, who)).invoicing).toBe(false);
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, who.on(profileId), 'PUT'))).status).toBe(200);
    expect((await stepsOf(h, who)).invoicing).toBe(true);
  });

  it('T31 (MUT-1296): a profile that issues elsewhere asks for no invoicing or Tax Authority step; off brings them back', async () => {
    const h = harness();
    const who = await person(h);
    const profileId = await businessOf(h, who);
    expect(await idsOf(h, who)).toEqual(expect.arrayContaining(['invoicing']));
    await setIssuesElsewhere(h, who, profileId, true);
    const ids = await idsOf(h, who);
    expect(ids).not.toContain('invoicing');
    expect(ids).not.toContain('tax_authority');
    await setIssuesElsewhere(h, who, profileId, false);
    expect(await idsOf(h, who)).toEqual(expect.arrayContaining(['invoicing']));
  });

  it('the Tax Authority step follows the connection, un-completes when the consent ends, and is gone on Starter', async () => {
    const h = harness();
    const who = await person(h);
    const { on } = await readyBusiness(h, who);
    expect((await stepsOf(h, who)).tax_authority).toBe(false);
    await connect(h, on);
    expect((await stepsOf(h, who)).tax_authority).toBe(true);
    h.setNow(new Date(T0.getTime() + 120 * DAY));
    expect((await stepsOf(h, who)).tax_authority).toBe(false);
    h.setNow(T0);
    expect((await stepsOf(h, who)).tax_authority).toBe(true);
    payerPlan = 'starter';
    expect(await idsOf(h, who)).toEqual(['client', 'expense', 'invoicing', 'scan', 'accountant']);
  });

  it('has no Tax Authority step where the server has no connection configured', async () => {
    const h = issuingHarness({ invoicingForAll: true });
    const who = await person(h);
    await readyBusiness(h, who);
    expect(await idsOf(h, who)).toEqual(['client', 'expense', 'invoicing', 'scan', 'accountant']);
  });

  it('the scan step is done once a scan has been counted', async () => {
    const h = harness();
    const who = await person(h);
    expect((await stepsOf(h, who)).scan).toBe(false);
    await h.store.usage.record({ occurredAt: h.now(), month: '2026-11', subjectKey: `user:${who.userId}`, actorUserId: who.userId, organizationId: null, kind: 'SCAN', detail: 'LIBRARY', plan: 'solo', door: 'PORTAL', entityKey: randomUUID() }, null);
    expect((await stepsOf(h, who)).scan).toBe(true);
  });

  it('the accountant step is done while an invite is pending or active, and un-completes when the last is stopped', async () => {
    const h = harness();
    const who = await person(h);
    const profileId = await businessOf(h, who);
    expect((await stepsOf(h, who)).accountant).toBe(false);
    expect((await inviteAccountant(h, who, profileId, 'hadi@firm.ps')).status).toBe(201);
    expect((await stepsOf(h, who)).accountant).toBe(true);
    const list = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: who.auth }));
    const grantId = list.items[0].id as string;
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grantId}`, { method: 'DELETE', headers: who.auth })).status).toBe(204);
    expect((await stepsOf(h, who)).accountant).toBe(false);
  });

  it('the accountant step reads every profile the person owns: a co-owner (or a Malafat firm partner) sees the invite another owner sent', async () => {
    const h = harness();
    const creator = await person(h);
    const partner = await person(h);
    const profileId = await businessOf(h, creator);
    const audit = { organizationId: profileId, actorType: 'ADMIN' as const, actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: partner.userId, requestId: 'test' };
    expect((await h.store.memberships.grantOwner(partner.userId, profileId, h.now(), 3, audit)).kind).toBe('granted');
    expect((await stepsOf(h, partner)).accountant).toBe(false);
    expect((await inviteAccountant(h, creator, profileId, 'hadi@firm.ps')).status).toBe(201);
    expect((await stepsOf(h, partner)).accountant).toBe(true);
  });

  it('an accountant with a grant gets no steps, even with their own business set up', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const accountant = await shared(h, owner, profileId);
    await readyBusiness(h, accountant);
    expect(await state(h, accountant)).toEqual({ steps: [], dismissed: false });
    expect((await idsOf(h, owner)).length).toBeGreaterThan(0);
  });
});

describe('POST /v1/me/get-started/dismiss (MUT-675)', () => {
  it('dismisses for the person, keeps the first time on a repeat, and every device sees it', async () => {
    const h = harness();
    const who = await person(h);
    const res = await h.app.request(DISMISS, { method: 'POST', headers: who.auth });
    expect(res.status).toBe(200);
    expect((await read(res)).dismissed).toBe(true);
    const first = (await h.store.users.getById(who.userId))?.getStartedDismissedAt;
    expect(first).toEqual(h.now());
    h.setNow(new Date(T0.getTime() + DAY));
    expect((await h.app.request(DISMISS, { method: 'POST', headers: who.auth })).status).toBe(200);
    expect((await h.store.users.getById(who.userId))?.getStartedDismissedAt).toEqual(first);
    // a second device: another sign-in of the same person
    const tablet = await signedIn(h, who.email, who.password, who.userId, who.personalId);
    expect(tablet.auth.authorization).not.toBe(who.auth.authorization);
    expect((await state(h, tablet)).dismissed).toBe(true);
  });

  it('is per person: another account is untouched', async () => {
    const h = harness();
    const a = await person(h);
    const b = await person(h);
    await h.app.request(DISMISS, { method: 'POST', headers: a.auth });
    expect((await state(h, a)).dismissed).toBe(true);
    expect((await state(h, b)).dismissed).toBe(false);
  });

  it('a dismissal keeps the steps: the hub still lists everything', async () => {
    const h = harness();
    const who = await person(h);
    await h.app.request(DISMISS, { method: 'POST', headers: who.auth });
    expect((await state(h, who)).steps.map((s) => s.id)).toEqual(['scan', 'accountant']);
  });
});

describe('what is logged (MUT-675)', () => {
  it('logs nothing about the card: no step, no state, no person', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) });
    const h = harness({ logger });
    const who = await person(h);
    lines.length = 0;
    await h.app.request(GET, { headers: who.auth });
    await h.app.request(DISMISS, { method: 'POST', headers: who.auth });
    const text = lines.join('\n');
    for (const needle of ['dismissed', 'tax_authority', 'accountant', 'scan', 'claude', 'invoicing', who.userId]) expect(text, needle).not.toContain(needle);
  });
});
