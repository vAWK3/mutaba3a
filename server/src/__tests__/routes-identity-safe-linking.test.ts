import { describe, expect, it } from 'vitest';
import type { TwoFactorMethod } from '../repositories/ports.js';
import { challengeOf, identityApp, PASSWORD, provisionPerson, read, refusal, totpNow, type IdentityApp, type TestPerson } from './helpers/identity-app.js';

/**
 * MUT-1753 (ADR-782): connecting a Barmajiyat account is one attempt with the second step and the session, tokens are
 * fresh, sign-up follows today's rules, and every refusal is in the authentication log. One test per criterion and per
 * row of the plan's linking (§3) and threat (§4) tables that the ticket closes.
 */
const finish = (h: IdentityApp, challengeToken: string, code: string, client: 'web' | 'app' = 'web') => h.post(client === 'web' ? '/v1/sessions/two-factor' : '/v1/device-sessions/two-factor', { challengeToken, code });
const wrongFor = (code: string) => (code === '000000' ? '111111' : '000000');
const byPassword = (p: TestPerson) => ({ email: p.email, password: PASSWORD });
const byCode = (p: TestPerson) => ({ email: p.email, code: '123456' });
const sameAddress = (p: TestPerson) => ({ email: p.email, emailVerified: true });
const mailedCode = (h: IdentityApp, p: TestPerson) => /\b(\d{6})\b/.exec(h.outbox.list({ to: p.email }).at(-1)!.text)![1]!;

describe('AC1: with two-step on nothing is saved until the second step passes (T1, G1)', () => {
  it('connecting by password leaves no connection before the code passes, and one after', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    const live = await h.liveSessions(p.id);
    const challenge = await challengeOf(await h.link(h.token('uid-1'), byPassword(p)));
    expect(await h.linkOf(p.id)).toBeNull();
    expect(await h.store.barmajiyatIdentities.findByUid('uid-1')).toBeNull();
    expect(await h.liveSessions(p.id)).toBe(live);

    const done = await finish(h, challenge, totpNow(h, p));
    expect(done.status).toBe(201);
    expect(done.headers.get('set-cookie')).toContain('mut_session=');
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1', proof: 'PASSWORD' });
    expect((await read(await h.signIn(h.token('uid-2')))).state).toBe('needs_link');
  });

  it('connecting by mailed code leaves no connection before the second step passes, and one after', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    const challenge = await challengeOf(await h.link(h.token('uid-1', sameAddress(p)), byCode(p)));
    expect(await h.linkOf(p.id)).toBeNull();
    expect((await finish(h, challenge, totpNow(h, p))).status).toBe(201);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1', proof: 'EMAIL' });
  });

  it('works on the phone the same way, and with a mailed second step', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'email');
    const challenge = await challengeOf(await h.link(h.token('uid-1'), { ...byPassword(p), client: 'app' }));
    expect(await h.linkOf(p.id)).toBeNull();
    const done = await finish(h, challenge, mailedCode(h, p), 'app');
    expect(done.status).toBe(201);
    expect((await read(done)).token).toMatch(/^mds_/);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1' });
  });

  it('a wrong step leaves no connection', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    const challenge = await challengeOf(await h.link(h.token('uid-1'), byPassword(p)));
    expect((await refusal(await finish(h, challenge, wrongFor(totpNow(h, p))), 403)).code).toBe('TWO_FACTOR_CODE_WRONG');
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('an expired or abandoned step leaves no connection', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    const challenge = await challengeOf(await h.link(h.token('uid-1'), byPassword(p)));
    h.advance(11);
    expect((await refusal(await finish(h, challenge, totpNow(h, p)), 403)).code).toBe('TWO_FACTOR_CHALLENGE_EXPIRED');
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('a password changed between the two steps voids the attempt', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    const challenge = await challengeOf(await h.link(h.token('uid-1'), byPassword(p)));
    h.advance(1);
    await h.store.users.setPassword(p.id, 'another-hash', h.now());
    expect((await finish(h, challenge, totpNow(h, p))).status).toBe(403);
    expect(await h.linkOf(p.id)).toBeNull();
  });
});

describe('AC2: the step, the connection and the session are one attempt (T19)', () => {
  it('the Barmajiyat account connected elsewhere meanwhile: 409 and no session', async () => {
    const h = identityApp();
    const [p, other] = [await provisionPerson(h, 'totp'), await provisionPerson(h)];
    const challenge = await challengeOf(await h.link(h.token('uid-1'), byPassword(p)));
    expect((await h.link(h.token('uid-1'), byPassword(other))).status).toBe(200);
    const live = await h.liveSessions(p.id);
    const res = await finish(h, challenge, totpNow(h, p));
    expect(await refusal(res, 409)).toEqual({ code: 'CONFLICT', reason: 'IDENTITY_UID_TAKEN' });
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await h.liveSessions(p.id)).toBe(live);
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('the MTB3A account connected to another Barmajiyat account meanwhile: 409 and no session', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    const challenge = await challengeOf(await h.link(h.token('uid-1'), byPassword(p)));
    await h.store.barmajiyatIdentities.link({ uid: 'uid-other', userId: p.id, proof: 'OPERATOR', at: h.now(), audit: [] });
    const live = await h.liveSessions(p.id);
    expect(await refusal(await finish(h, challenge, totpNow(h, p)), 409)).toEqual({ code: 'CONFLICT', reason: 'ACCOUNT_ALREADY_LINKED' });
    expect(await h.liveSessions(p.id)).toBe(live);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-other' });
  });

  it('without two-step a taken Barmajiyat account is a 409 with no session', async () => {
    const h = identityApp();
    const [a, b] = [await provisionPerson(h), await provisionPerson(h)];
    expect((await h.link(h.token('uid-1'), byPassword(a))).status).toBe(200);
    const live = await h.liveSessions(b.id);
    const res = await h.link(h.token('uid-1'), byPassword(b));
    expect((await refusal(res, 409)).reason).toBe('IDENTITY_UID_TAKEN');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await h.liveSessions(b.id)).toBe(live);
  });

  it('two attempts at once connect one account', async () => {
    const h = identityApp();
    const [a, b] = [await provisionPerson(h), await provisionPerson(h)];
    const token = h.token('uid-1');
    const statuses = (await Promise.all([h.link(token, byPassword(a)), h.link(token, byPassword(b))])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
  });
});

describe('AC3: how old the Barmajiyat sign-in may be (T8)', () => {
  it.each([
    ['signing in', 'signIn', 10],
    ['starting an account', 'signup', 10],
    ['connecting by password', 'link', 30],
    ['asking for the code', 'code', 30],
  ] as const)('%s accepts %s up to %i minutes and refuses an older, undated or future one', async (_name, how, limit) => {
    const h = identityApp();
    const p = await provisionPerson(h);
    let n = 0;
    const run = (claims: { ageMinutes?: number; authTime?: Date | null }) => {
      const uid = `uid-${++n}`;
      if (how === 'signIn') return h.signIn(h.token(uid, claims));
      if (how === 'signup') return h.signup(h.token(uid, { email: `new${n}@studio.example`, emailVerified: true, ...claims }));
      if (how === 'code') return h.post('/v1/auth/identity/link/code', { idToken: h.token(uid, { ...sameAddress(p), ...claims }), email: p.email });
      return h.link(h.token(uid, claims), byPassword(p));
    };
    for (const claims of [{ ageMinutes: limit + 1 }, { authTime: null }, { ageMinutes: -5 }]) {
      expect(await refusal(await run(claims), 401)).toEqual({ code: 'UNAUTHENTICATED', reason: 'TOKEN_STALE' });
    }
    expect(await h.linkOf(p.id)).toBeNull();
    expect((await run({ ageMinutes: limit })).status).toBe(200);
  });
});

describe('AC4: only a token that was checked is called invalid (G6)', () => {
  it('Google’s keys unreadable: 503 on every route, and nothing is written', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    const token = h.token('uid-1', sameAddress(p));
    h.keysDown.value = true;
    for (const res of [await h.signIn(token), await h.link(token, byPassword(p)), await h.post('/v1/auth/identity/link/code', { idToken: token, email: p.email }), await h.signup(token)]) {
      expect((await refusal(res, 503)).code).toBe('SERVICE_UNAVAILABLE');
    }
    expect(await h.linkOf(p.id)).toBeNull();
    h.keysDown.value = false;
    expect(await refusal(await h.signIn('forged-token-'.padEnd(30, 'x')), 401)).toEqual({ code: 'UNAUTHENTICATED', reason: 'TOKEN_INVALID' });
  });
});

describe('AC5: starting an account follows POST /v1/signups (T18, G5)', () => {
  const claims = (email: string) => ({ email, emailVerified: true });

  it('is closed (404) while sign-up is off, whatever is sent', async () => {
    const h = identityApp({ signup: { enabled: false } });
    expect((await refusal(await h.signup(h.token('uid-1', claims('new@studio.example'))), 404)).code).toBe('NOT_FOUND');
    expect((await h.post('/v1/auth/identity/signup', {})).status).toBe(404);
    expect(await h.store.users.findByEmail('new@studio.example')).toBeNull();
    // The other doors stay open.
    expect((await h.signIn(h.token('uid-1'))).status).toBe(200);
  });

  it('a throwaway address, or a domain that takes no mail, is refused', async () => {
    const h = identityApp({ signup: { open: true } });
    for (const [email, reason] of [['x@mailinator.com', 'disposable'], ['x@nomail.example', 'no-mail']] as const) {
      expect(await refusal(await h.signup(h.token('uid-1', claims(email))), 400)).toEqual({ code: 'EMAIL_NOT_ACCEPTED', reason });
      expect(await h.store.users.findByEmail(email)).toBeNull();
    }
    expect(await h.store.barmajiyatIdentities.findByUid('uid-1')).toBeNull();
  });

  it('a business address opens at once with its trial, terms and records', async () => {
    const h = identityApp();
    const res = await h.signup(h.token('uid-1', claims('Rana@Studio.example')));
    expect(res.status).toBe(200);
    const user = (await h.store.users.findByEmail('rana@studio.example'))!;
    expect(user).toMatchObject({ status: 'ACTIVE', passwordChosen: false, displayName: 'rana' });
    expect(user.emailVerifiedAt).not.toBeNull();
    expect((await h.store.billing.summaryOf(user.id)).trialStartedAt).toEqual(h.now());
    const actions = (h.store as unknown as { events: Array<{ action: string; entityId: string }> }).events.filter((e) => e.entityId === user.id).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['user.signed_up', 'user.identity_linked', 'user.signed_in']));
  });

  it('an address that needs review waits for it: no session, the review row and the shipped mail', async () => {
    const h = identityApp();
    const token = h.token('uid-1', claims('someone@gmail.com'));
    const res = await h.signup(token);
    expect((await refusal(res, 403)).code).toBe('ACCOUNT_UNDER_REVIEW');
    expect(res.headers.get('set-cookie')).toBeNull();
    const user = (await h.store.users.findByEmail('someone@gmail.com'))!;
    expect(user.status).toBe('PENDING_REVIEW');
    expect(await h.liveSessions(user.id)).toBe(0);
    expect((await h.store.signupReviews.list({ state: 'pending', limit: 10, cursor: null })).items.map((r) => r.userId)).toEqual([user.id]);
    expect(h.outbox.list({ to: user.email }).map((m) => m.template)).toEqual(['account-under-review']);
    // The same account signs in to the same answer, until it is approved.
    expect((await refusal(await h.signIn(token), 403)).code).toBe('ACCOUNT_UNDER_REVIEW');
    await h.store.signupReviews.approve({ userId: user.id, at: h.now(), decidedBy: 'op', auditFor: () => [] });
    expect((await read(await h.signIn(token))).state).toBe('signed_in');
  });

  it('with OPEN_SIGNUP a webmail address opens at once', async () => {
    const h = identityApp({ signup: { open: true } });
    expect((await h.signup(h.token('uid-1', claims('someone@gmail.com')))).status).toBe(200);
  });
});

describe('AC6: a new account and its connection are saved together or not at all (T19)', () => {
  it('two at once: one account, the other gets 409', async () => {
    const h = identityApp();
    const token = h.token('uid-1', { email: 'new@studio.example', emailVerified: true });
    const statuses = (await Promise.all([h.signup(token), h.signup(token)])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    const user = (await h.store.users.findByEmail('new@studio.example'))!;
    expect(await h.linkOf(user.id)).toMatchObject({ uid: 'uid-1' });
  });

  it('a Barmajiyat account connected at the last moment leaves no account behind', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    const redeem = h.store.accountSetup.redeemSignup.bind(h.store.accountSetup);
    h.store.accountSetup.redeemSignup = async (input) => {
      await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: p.id, proof: 'OPERATOR', at: h.now(), audit: [] });
      return redeem(input);
    };
    expect(await refusal(await h.signup(h.token('uid-1', { email: 'new@studio.example', emailVerified: true })), 409)).toEqual({ code: 'CONFLICT', reason: 'ALREADY_LINKED' });
    expect(await h.store.users.findByEmail('new@studio.example')).toBeNull();
  });
});

describe('AC7: accounts that are never connected (§3)', () => {
  const closed = (h: IdentityApp) => ({ closure: { requestedAt: h.now(), deleteAfter: new Date(h.now().getTime() - 1), endedSubscriptionIds: [], purgeStartedAt: null, purgeLastTriedAt: null } });
  const closing = (h: IdentityApp) => ({ closure: { requestedAt: h.now(), deleteAfter: new Date(h.now().getTime() + 86_400_000), endedSubscriptionIds: [], purgeStartedAt: null, purgeLastTriedAt: null } });

  it.each([
    ['closed for good', closed],
    ['disabled', () => ({ status: 'DISABLED' })],
    ['locked by the operator, or with no password yet', () => ({ passwordHash: null })],
  ] as const)('an account %s is refused like a wrong password, by password and by code', async (_name, fields) => {
    const h = identityApp();
    const p = await provisionPerson(h);
    h.patch(p.id, fields(h));
    expect((await refusal(await h.link(h.token('uid-1'), byPassword(p)), 401)).code).toBe('INVALID_CREDENTIALS');
    expect((await refusal(await h.link(h.token('uid-1', sameAddress(p)), byCode(p)), 401)).code).toBe('INVALID_CREDENTIALS');
    expect((await refusal(await h.post('/v1/auth/identity/link/code', { idToken: h.token('uid-1', sameAddress(p)), email: p.email }), 401)).code).toBe('INVALID_CREDENTIALS');
    expect(h.codesSent).toEqual([]);
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('an account waiting for review says so only after the proof, and is not connected', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    h.patch(p.id, { status: 'PENDING_REVIEW' });
    expect((await refusal(await h.link(h.token('uid-1'), { email: p.email, password: 'not-the-password-123' }), 401)).code).toBe('INVALID_CREDENTIALS');
    expect((await refusal(await h.link(h.token('uid-1', sameAddress(p)), { email: p.email, code: '000000' }), 401)).reason).toBe('CODE_WRONG');
    expect((await refusal(await h.link(h.token('uid-1'), byPassword(p)), 403)).code).toBe('ACCOUNT_UNDER_REVIEW');
    expect((await refusal(await h.link(h.token('uid-1', sameAddress(p)), byCode(p)), 403)).code).toBe('ACCOUNT_UNDER_REVIEW');
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('an account closed or disabled between the two steps is not connected', async () => {
    for (const fields of [closed, () => ({ status: 'DISABLED' })]) {
      const h = identityApp();
      const p = await provisionPerson(h, 'totp');
      const challenge = await challengeOf(await h.link(h.token('uid-1'), byPassword(p)));
      h.patch(p.id, fields(h));
      expect((await finish(h, challenge, totpNow(h, p))).status).toBe(401);
      expect(await h.linkOf(p.id)).toBeNull();
    }
  });

  it('a connected account that is closed for good can no longer sign in; one still closing can', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    expect((await h.link(h.token('uid-1'), byPassword(p))).status).toBe(200);
    h.patch(p.id, closing(h));
    expect((await h.signIn(h.token('uid-1'))).status).toBe(200);
    h.patch(p.id, closed(h));
    expect((await refusal(await h.signIn(h.token('uid-1')), 401)).code).toBe('INVALID_CREDENTIALS');
  });

  it('an account inside its closing days may still be connected', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    h.patch(p.id, closing(h));
    expect((await h.link(h.token('uid-1'), byPassword(p))).status).toBe(200);
  });
});

describe('AC8: an operator’s account (§3)', () => {
  it('cannot be connected by password, by code or at the second step', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    h.patch(p.id, { operatorAt: h.now() });
    expect((await refusal(await h.link(h.token('uid-1'), byPassword(p)), 401)).code).toBe('INVALID_CREDENTIALS');
    expect((await refusal(await h.link(h.token('uid-1', sameAddress(p)), byCode(p)), 401)).code).toBe('INVALID_CREDENTIALS');
    expect(await h.linkOf(p.id)).toBeNull();
    expect(h.authEvents().filter((e) => e.kind === 'identity.link_refused').at(-1)).toMatchObject({ userId: p.id, outcome: 'operator' });

    const q = await provisionPerson(h, 'totp');
    const challenge = await challengeOf(await h.link(h.token('uid-2'), byPassword(q)));
    h.patch(q.id, { operatorAt: h.now() });
    expect((await finish(h, challenge, totpNow(h, q))).status).toBe(401);
    expect(await h.linkOf(q.id)).toBeNull();
  });

  it('a connection the operator script made goes on working', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    h.patch(p.id, { operatorAt: h.now() });
    expect(await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: p.id, proof: 'OPERATOR', at: h.now(), audit: [] })).toMatchObject({ linked: true });
    expect((await read(await h.signIn(h.token('uid-1')))).state).toBe('signed_in');
  });
});

describe('AC11: 10 tries an hour per Barmajiyat account (T5)', () => {
  it('the eleventh is a 429, another Barmajiyat account is not held, and an hour later it opens again', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    // Unknown addresses, so the per-address lockout never answers first.
    for (let i = 0; i < 10; i++) expect((await h.link(h.token('uid-1'), { email: `nobody${i}@studio.example`, password: 'not-the-password-123' })).status).toBe(401);
    const limited = await h.link(h.token('uid-1'), byPassword(p));
    expect((await refusal(limited, 429)).code).toBe('RATE_LIMITED');
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await h.linkOf(p.id)).toBeNull();
    expect((await h.link(h.token('uid-2'), { email: 'nobody@studio.example', password: 'not-the-password-123' })).status).toBe(401);
    h.advance(61);
    expect((await h.link(h.token('uid-1'), byPassword(p))).status).toBe(200);
  });

  it('a confirmed Barmajiyat address that isn’t the token’s connects nothing, and the password isn’t checked', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    const colleague = h.token('uid-c', { email: 'colleague@studio.example', emailVerified: true });
    for (const password of [PASSWORD, 'not-the-password-123']) {
      const res = await h.link(colleague, { email: p.email, password, barmajiyatEmail: p.email });
      expect(res.status).toBe(403);
      expect((await read(res)).error).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED', details: { reason: 'PASSWORD_NEEDED', barmajiyatEmail: 'colleague@studio.example' } });
    }
    expect(await h.linkOf(p.id)).toBeNull();
    expect((await h.link(colleague, { email: p.email, password: PASSWORD, barmajiyatEmail: ' Colleague@Studio.example' })).status).toBe(200);
  });

  it('from the web, a password without the confirmed address, or with an unverified one, connects nothing and isn’t checked', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    const web = (idToken: string, extra: object) => h.post('/v1/auth/identity/link', { idToken, email: p.email, password: 'not-the-password-123', ...extra });
    const verified = h.token('uid-v', { email: 'mine@studio.example', emailVerified: true });
    const unverified = h.token('uid-u', { email: 'maybe@studio.example', emailVerified: false });
    // A tab from before this release sends no address: "start again", which its page says as it is, never "wrong password".
    for (const [token, extra] of [[verified, {}], [verified, { client: 'web' }], [unverified, {}]] as const) expect(await refusal(await web(token, extra), 401)).toEqual({ code: 'UNAUTHENTICATED', reason: 'TOKEN_STALE' });
    for (const [token, extra] of [[unverified, { barmajiyatEmail: 'maybe@studio.example' }], [h.token('uid-n'), { barmajiyatEmail: 'maybe@studio.example' }]] as const) {
      const res = await web(token, extra);
      expect(res.status).toBe(401);
      const refused = (await read(res)).error;
      expect(refused).toMatchObject({ code: 'UNAUTHENTICATED', details: { reason: 'EMAIL_NOT_VERIFIED' } });
      expect(JSON.stringify(refused)).not.toContain('maybe@');
    }
    expect(await h.linkOf(p.id)).toBeNull();
    // None of the five counted as a wrong password.
    expect((await h.link(verified, byPassword(p))).status).toBe(200);
  });

  it('a phone that doesn’t send the address yet still connects, and the log says so without an address', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    expect((await h.link(h.token('uid-1', { email: 'other@studio.example', emailVerified: true }), { email: p.email, password: PASSWORD, client: 'app' })).status).toBe(200);
    const said = h.lines.filter((l) => l.event === 'identity_link_address_not_sent');
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ client: 'app' });
    expect(JSON.stringify(said)).not.toContain('@');
  });

  it('wrong passwords here still lock the address, as at sign-in', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    for (let i = 0; i < 9; i++) await h.link(h.token(`uid-${i}`), { email: p.email, password: 'not-the-password-123' });
    const locked = h.authEvents().filter((e) => e.kind === 'sign_in.locked_out');
    for (let i = 0; i < 5 && locked.length === 0; i++) await h.link(h.token(`uid-x${i}`), { email: p.email, password: 'not-the-password-123' });
    expect((await h.link(h.token('uid-z'), byPassword(p))).status).toBe(401);
    expect(await h.linkOf(p.id)).toBeNull();
  });
});

describe('AC12: every refusal is in the authentication log, and nothing private is (T3, T7)', () => {
  it('logs each refusal with a short reason and the person where known', async () => {
    const h = identityApp();
    const [p, other] = [await provisionPerson(h, 'totp'), await provisionPerson(h)];
    const last = (kind: string) => h.authEvents().filter((e) => e.kind === kind).at(-1);
    await h.signIn('forged-token-'.padEnd(30, 'x'));
    expect(last('sign_in.failed')).toMatchObject({ userId: null, method: 'identity', outcome: 'token_invalid' });
    await h.signIn(h.token('uid-1', { ageMinutes: 20 }));
    expect(last('sign_in.failed')).toMatchObject({ method: 'identity', outcome: 'token_stale' });
    await h.link(h.token('uid-1'), { email: p.email, password: 'not-the-password-123' });
    expect(last('identity.link_refused')).toMatchObject({ userId: p.id, outcome: 'invalid_credentials' });
    await h.link(h.token('uid-1'), { email: 'nobody@studio.example', password: 'not-the-password-123' });
    expect(last('identity.link_refused')).toMatchObject({ userId: null, outcome: 'invalid_credentials' });
    await h.signup(h.token('uid-1', { email: p.email, emailVerified: true }));
    expect(last('identity.signup_refused')).toMatchObject({ outcome: 'account_exists' });
    // A refusal at the second step is the connection's too.
    const challenge = await challengeOf(await h.link(h.token('uid-9'), byPassword(p)));
    await h.link(h.token('uid-9'), byPassword(other));
    await finish(h, challenge, totpNow(h, p));
    expect(last('identity.link_refused')).toMatchObject({ userId: p.id, outcome: 'identity_uid_taken' });
    // Asking for the second step is not a refusal.
    expect(h.authEvents().some((e) => e.outcome === 'two_factor_required')).toBe(false);
  });

  it('no address, token or Barmajiyat id is in any log line, refused or not', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    h.lines.length = 0;
    const token = h.token('uid-secret-1', sameAddress(p));
    await h.link(token, { email: p.email, password: 'not-the-password-123' });
    await finish(h, await challengeOf(await h.link(token, byPassword(p))), totpNow(h, p));
    await h.signIn(token);
    await h.signup(token);
    await h.link(h.token('uid-secret-2'), byPassword(p));
    const all = JSON.stringify(h.lines);
    expect(h.authEvents().length).toBeGreaterThan(5);
    for (const secret of ['uid-secret', token, p.email, PASSWORD]) expect(all).not.toContain(secret);
  });
});

describe('the second step at MTB3A is still asked (T15, MUT-2063 is not here)', () => {
  it.each([['totp'], ['email']] as Array<[TwoFactorMethod]>)('a connected person with %s on is asked for it even after a strong Barmajiyat sign-in', async (method) => {
    const h = identityApp();
    const p = await provisionPerson(h, method);
    await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: p.id, proof: 'EMAIL', at: h.now(), audit: [] });
    await challengeOf(await h.signIn(h.token('uid-1', { authMethod: 'passkey', secondFactor: 'totp' })));
  });
});
