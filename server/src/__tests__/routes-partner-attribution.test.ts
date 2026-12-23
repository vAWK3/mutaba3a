import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS } from '../legal.js';
import { CURRENT_PARTNER_TERMS } from '../partners/terms.js';
import { PARTNER_CODE_ALPHABET } from '../partners/codes.js';
import { draftForSignupLink, linkForCode, PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import { ADMIN, get, harness, json, operator, PASSWORD, passwordSignIn, person, post, read, SAME_ORIGIN, withSession, type Harness } from './helpers/operator-harness.js';
import { setupTokenOf } from './helpers/provision.js';
import { makePartnerTermsFinal } from './helpers/partner-terms.js';

/**
 * MUT-580 (epic MUT-579, ADR-374): attribution at sign-up. The partner flag and env switch, one link per partner, one
 * referral per new account on every account-creating path, the 90-day window, self and colleague VOIDs, rotation, the
 * operator's override, pilot grants (Basel D-1 = A) and the /join app-link path.
 */
const ON: PartnerProgramConfig = { on: true, attributeProvisioned: true, attributePilot: true };
const DAY_MS = 86_400_000;
let seq = 0;
const client = (domain = 'business.example') => `client${++seq}@${domain}`;

function partnerHarness(config: PartnerProgramConfig = ON) {
  return harness({ partnerProgram: config, openSignup: true });
}

async function partner(h: Harness) {
  const p = await person(h);
  expect((await h.app.request(`/admin/v1/users/${p.id}/features/partner_program`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const token = await passwordSignIn(h, p.email, p.password);
  // MUT-585: the link is shown after the partner accepts the current partner terms.
  await makePartnerTermsFinal(h.store);
  expect((await post(h, '/v1/partner/terms', token, { termsVersion: CURRENT_PARTNER_TERMS.version, locale: 'ar' })).status).toBe(200);
  const view = await read(await get(h, '/v1/partner', token));
  return { ...p, token, code: view.link?.code as string };
}

const signup = (h: Harness, email: string, partnerCode?: string) =>
  h.app.request('/v1/signups', json({ email, locale: 'en', turnstileToken: 'ok', ...(partnerCode !== undefined ? { partnerCode } : {}) }, SAME_ORIGIN));

function tokenIn(h: Harness, to: string): string {
  const link = h.outbox.list({ to }).at(-1)?.text.match(/http:\/\/localhost\/setup#[A-Za-z0-9_-]{43}/)?.[0];
  expect(link).toBeDefined();
  return setupTokenOf(link!);
}

async function redeem(h: Harness, email: string) {
  const res = await h.app.request('/v1/account-setup', json({ token: tokenIn(h, email), password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, SAME_ORIGIN));
  expect(res.status).toBe(200);
  return (await h.store.users.findByEmail(email))!;
}

async function signUpThrough(h: Harness, email: string, code?: string) {
  expect((await signup(h, email, code)).status).toBe(202);
  return redeem(h, email);
}

describe('MUT-580 partner flag and link (AC1)', () => {
  it('answers 404 on /v1/partner without the feature, and while PARTNER_PROGRAM is off even with it', async () => {
    const h = partnerHarness();
    const p = await person(h);
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await get(h, '/v1/partner', token)).status).toBe(404);

    const off = harness({ partnerProgram: PARTNER_PROGRAM_OFF });
    const q = await person(off);
    await off.app.request(`/admin/v1/users/${q.id}/features/partner_program`, { method: 'PUT', headers: ADMIN });
    const offToken = await passwordSignIn(off, q.email, q.password);
    expect((await get(off, '/v1/partner', offToken)).status).toBe(404);
    expect((await read(await get(off, '/v1/me', offToken))).user.partner).toBeUndefined();
  });

  it('gives a partner exactly one link (the same code on every read), counts, and partner: true on /v1/me', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    expect(p.code).toMatch(new RegExp(`^[${PARTNER_CODE_ALPHABET}]{10}$`));
    const again = await read(await get(h, '/v1/partner', p.token));
    expect(again).toEqual({
      termsAccepted: true,
      termsFinal: true,
      termsVersion: CURRENT_PARTNER_TERMS.version,
      acceptedTermsVersion: CURRENT_PARTNER_TERMS.version,
      link: { code: p.code, url: `http://localhost/join/${p.code}`, qrSvg: expect.stringContaining('<svg') },
      counts: { signedUp: 0, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 },
      named: [],
      othersCount: 0,
    });
    expect((await read(await get(h, '/v1/me', p.token))).user.partner).toBe(true);
  });

  it('GET /v1/join/{code} says only whether the code opens; it never names the partner', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    expect(await read(await h.app.request(`/v1/join/${p.code}`))).toEqual({ valid: true });
    expect(await read(await h.app.request(`/v1/join/${p.code.toLowerCase()}`))).toEqual({ valid: true });
    expect(await read(await h.app.request('/v1/join/NOPE'))).toEqual({ valid: false });
    expect(await read(await h.app.request('/v1/join/0000000000'))).toEqual({ valid: false });
    // The feature taken away: the link opens nothing.
    await h.app.request(`/admin/v1/users/${p.id}/features/partner_program`, { method: 'DELETE', headers: ADMIN });
    expect(await read(await h.app.request(`/v1/join/${p.code}`))).toEqual({ valid: false });
  });
});

describe('MUT-580 attribution at sign-up (AC2–AC5)', () => {
  it('AC2: a sign-up through the link writes one PARTNER_LINK referral, SIGNED_UP, ending 90 days on', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const user = await signUpThrough(h, client(), p.code);
    const referral = await h.store.partners.referralOf(user.id);
    expect(referral).toMatchObject({ partnerUserId: p.id, source: 'PARTNER_LINK', status: 'SIGNED_UP', voidReason: null, paidAt: null });
    expect(referral!.expiresAt.getTime() - referral!.createdAt.getTime()).toBe(90 * DAY_MS);
    expect((await read(await get(h, '/v1/partner', p.token))).counts).toEqual({ signedUp: 1, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 });
  });

  it('AC2: a later link never overwrites the first referral (the first referrer wins)', async () => {
    const h = partnerHarness();
    const first = await partner(h);
    const second = await partner(h);
    const user = await signUpThrough(h, client(), first.code);
    const later = await h.store.partners.record({ referredUserId: user.id, partnerUserId: second.id, partnerKey: 'k', partnerLinkId: null, source: 'PARTNER_LINK', status: 'SIGNED_UP', voidReason: null, expiresAt: new Date(), at: new Date() });
    expect(later.created).toBe(false);
    expect((await h.store.partners.referralOf(user.id))?.partnerUserId).toBe(first.id);
  });

  it('AC2: a second "send me the link" without the code keeps the partner link', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const email = client();
    expect((await signup(h, email, p.code)).status).toBe(202);
    expect((await signup(h, email)).status).toBe(202);
    const user = await redeem(h, email);
    expect((await h.store.partners.referralOf(user.id))?.partnerUserId).toBe(p.id);
  });

  it('AC3: an existing account that uses a link gets the usual answer and no referral', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const existing = await person(h);
    const res = await signup(h, existing.email, p.code);
    expect(res.status).toBe(202);
    expect(await h.store.partners.referralOf(existing.id)).toBeNull();
  });

  it('an unknown or malformed code is dropped silently: same 202, an account with no referral', async () => {
    const h = partnerHarness();
    await partner(h);
    const user = await signUpThrough(h, client(), 'not-a-code!');
    expect(await h.store.partners.referralOf(user.id)).toBeNull();
  });

  it('AC4: the partner’s own mailbox is VOID SELF; a colleague on his business domain VOID COLLEAGUE; webmail neighbours count', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const [local, domain] = p.email.split('@') as [string, string];
    const self = await signUpThrough(h, `${local}+second@${domain}`, p.code);
    expect(await h.store.partners.referralOf(self.id)).toMatchObject({ status: 'VOID', voidReason: 'SELF' });
    const colleague = await signUpThrough(h, client(domain), p.code);
    expect(await h.store.partners.referralOf(colleague.id)).toMatchObject({ status: 'VOID', voidReason: 'COLLEAGUE' });
    // MUT-583: VOID referrals are in no count.
    expect((await read(await get(h, '/v1/partner', p.token))).counts).toEqual({ signedUp: 0, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 });
    expect((await h.store.partners.countsFor(p.id)).VOID).toBe(2);
  });

  it('AC5: after a rotation the old code is {valid:false} and attributes nothing, even on a link asked before it', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const op = await operator(h);
    const before = client();
    expect((await signup(h, before, p.code)).status).toBe(202);

    const rotated = await post(h, `/v1/operator/accounts/${p.id}/partner-link/rotate`, op.token);
    expect(rotated.status).toBe(200);
    const { code } = await read(rotated);
    expect(code).not.toBe(p.code);
    expect(await read(await h.app.request(`/v1/join/${p.code}`))).toEqual({ valid: false });
    expect(await read(await h.app.request(`/v1/join/${code}`))).toEqual({ valid: true });

    const user = await redeem(h, before);
    expect(await h.store.partners.referralOf(user.id)).toBeNull();
    const after = await signUpThrough(h, client(), p.code);
    expect(await h.store.partners.referralOf(after.id)).toBeNull();
    const withNew = await signUpThrough(h, client(), code);
    expect((await h.store.partners.referralOf(withNew.id))?.partnerUserId).toBe(p.id);
  });

  it('PARTNER_PROGRAM off: no code opens and no sign-up link is attributed, whatever the store holds', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    expect(await linkForCode(h.store, PARTNER_PROGRAM_OFF, p.code)).toBeNull();
    expect((await signup(h, client(), p.code)).status).toBe(202);
    const link = (await h.store.partners.findActiveByCode(p.code))!;
    const signupLink = { id: 'x', purpose: 'SIGNUP' as const, userId: null, email: client(), locale: 'en' as const, tokenDigest: 'd', createdAt: new Date(), expiresAt: new Date(), usedAt: null, cancelledAt: null, mailed: true, domainClass: null, domainReasons: [], partnerLinkId: link.id, wantedPlan: null, acquisition: null, consent: null };
    expect(await draftForSignupLink(h.store, PARTNER_PROGRAM_OFF, 'pepper', signupLink, new Date())).toBeNull();
    expect(await draftForSignupLink(h.store, ON, 'pepper', signupLink, new Date())).toMatchObject({ partnerUserId: p.id, source: 'PARTNER_LINK' });
    // Served with the switch off, the operator's partner routes are dark.
    const off = harness({ partnerProgram: PARTNER_PROGRAM_OFF, openSignup: true });
    const op = await operator(off);
    expect((await get(off, `/v1/operator/accounts/${op.id}/partner`, op.token)).status).toBe(404);
  });
});

describe('MUT-580 the operator (AC8)', () => {
  it('reads an account’s referral and a partner’s link; non-operators get 404', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const op = await operator(h);
    const user = await signUpThrough(h, client(), p.code);
    const view = await read(await get(h, `/v1/operator/accounts/${user.id}/partner`, op.token));
    expect(view.referral).toMatchObject({ partnerUserId: p.id, partnerEmail: p.email, source: 'PARTNER_LINK', status: 'SIGNED_UP' });
    expect(view.partner).toEqual({ active: false, link: null, terms: null, counts: { signedUp: 0, paying: 0, expired: 0, void: 0 } });
    const partnerView = await read(await get(h, `/v1/operator/accounts/${p.id}/partner`, op.token));
    expect(partnerView.partner).toMatchObject({ active: true, link: { code: p.code }, counts: { signedUp: 1 } });
    expect((await get(h, `/v1/operator/accounts/${user.id}/partner`, p.token)).status).toBe(404);
  });

  it('assigns and removes a referral with a reason, each audited; a non-partner or the person themselves is refused', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const op = await operator(h);
    const someone = await person(h);
    const assign = (partnerUserId: string) => h.app.request(`/v1/operator/accounts/${someone.id}/referral`, json({ partnerUserId, reason: 'met at the office' }, withSession(op.token), 'PUT'));

    const refused = await assign(someone.id);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.reason).toBe('SELF_REFERRAL');
    expect((await read(await assign(op.id))).error.details.reason).toBe('NOT_A_PARTNER');

    const assigned = await assign(p.id);
    expect(assigned.status).toBe(200);
    expect(await read(assigned)).toMatchObject({ partnerUserId: p.id, source: 'OPERATOR', status: 'SIGNED_UP' });

    const removed = await post(h, `/v1/operator/accounts/${someone.id}/referral/remove`, op.token, { reason: 'duplicate claim' });
    expect(removed.status).toBe(200);
    expect(await read(removed)).toMatchObject({ status: 'VOID', voidReason: 'OPERATOR' });

    const [membership] = await h.store.memberships.listByUser(someone.id);
    const actions = (await h.store.audit.list(membership!.organizationId, {}, { limit: 50, cursor: null })).items.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['referral.assigned', 'referral.removed']));
    const rotate = await post(h, `/v1/operator/accounts/${someone.id}/partner-link/rotate`, op.token);
    expect(rotate.status).toBe(404);
  });

  it('a rotation is audited on the partner’s profile', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const op = await operator(h);
    expect((await post(h, `/v1/operator/accounts/${p.id}/partner-link/rotate`, op.token)).status).toBe(200);
    const [membership] = await h.store.memberships.listByUser(p.id);
    const actions = (await h.store.audit.list(membership!.organizationId, {}, { limit: 50, cursor: null })).items.map((e) => e.action);
    expect(actions).toContain('partner.code_rotated');
    expect(actions).toContain('user.feature_granted');
  });
});

describe('MUT-580 pilot grants (AC7, Basel D-1 = A)', () => {
  const pilotGrant = (h: Harness, userId: string, referredByUserId: string) =>
    h.app.request('/admin/v1/billing/grants', json({ userId, tier: 'SOLO', reason: 'pilot', cohort: 'pilot-1', referredByUserId }, ADMIN));

  it('a pilot grant naming a partner makes the tester his referral (PILOT) when the tester has none', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const tester = await person(h);
    // The harness's people share studio.example with the partner; a tester on another domain.
    const other = await signUpThrough(h, client());
    expect((await pilotGrant(h, other.id, p.id)).status).toBe(201);
    expect(await h.store.partners.referralOf(other.id)).toMatchObject({ partnerUserId: p.id, source: 'PILOT', status: 'SIGNED_UP' });
    // A colleague on his business domain is VOID, as everywhere.
    expect((await pilotGrant(h, tester.id, p.id)).status).toBe(201);
    expect(await h.store.partners.referralOf(tester.id)).toMatchObject({ source: 'PILOT', status: 'VOID', voidReason: 'COLLEAGUE' });
  });

  it('never for a non-partner accountant, never over an existing referral, never with the switch off', async () => {
    const h = partnerHarness();
    const p = await partner(h);
    const notPartner = await person(h);
    const a = await signUpThrough(h, client());
    expect((await pilotGrant(h, a.id, notPartner.id)).status).toBe(201);
    expect(await h.store.partners.referralOf(a.id)).toBeNull();

    const other = await partner(h);
    const b = await signUpThrough(h, client(), other.code);
    expect((await pilotGrant(h, b.id, p.id)).status).toBe(201);
    expect((await h.store.partners.referralOf(b.id))?.partnerUserId).toBe(other.id);

    const off = harness({ partnerProgram: { ...ON, attributePilot: false }, openSignup: true });
    const q = await partner(off);
    const c = await signUpThrough(off, client());
    expect((await pilotGrant(off, c.id, q.id)).status).toBe(201);
    expect(await off.store.partners.referralOf(c.id)).toBeNull();
  });
});

describe('MUT-580 app links (AC10)', () => {
  it('lists /join/* in the iOS association file', async () => {
    const { ALLOWED_APPLINKS_PATHS } = await import('../routes/well-known.js');
    expect(ALLOWED_APPLINKS_PATHS).toContain('/join/*');
  });
});
