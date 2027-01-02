import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import type { IdentityClaims, IdentityVerifier } from '../identity/token.js';
import { CURRENT_TERMS } from '../legal.js';
import { ADMIN, T0, SAME_ORIGIN, accountantHarness, businessOf, idem, inviteAccountant, inviteTokenFor, json, person, read, signupFromInvite, type AccountantHarness, type Person } from './helpers/accountants.js';
import { OK_ONLY, generous } from './helpers/operator-harness.js';
import { NEW_ACCOUNT, consent, exchange, malafatSetup, roundTrip } from './helpers/malafat-sign-in.js';
import { setupTokenOf } from './helpers/provision.js';

/**
 * MUT-2598/2599/2600: with SIGNUP_BARMAJIYAT_ONLY on, no route makes a person with a password, a mailed code or a
 * passkey of MTB3A's own; a new account is made with a Barmajiyat ID token for the invited address. Accounts that
 * already sign in are untouched. People are set up through `off` (the setting off) and the behaviour is asked of `on`,
 * a second app over the same data.
 */
const PASSWORD = 'correct horse battery staple';

const selfService = (barmajiyatOnly: boolean, extra: Partial<NonNullable<AppDependencies['selfService']>> = {}): NonNullable<AppDependencies['selfService']> => ({
  signupEnabled: true,
  openSignup: true,
  mailsLinks: true,
  barmajiyatSignIn: true,
  barmajiyatOnly,
  turnstile: OK_ONLY,
  ipLimiter: generous(),
  addressMinuteLimiter: generous(),
  addressDayLimiter: generous(),
  floors: { signupMs: 1, recoveryMs: 1 },
  ...extra,
});

function setup(options: { signupEnabled?: boolean } = {}) {
  const tokens = new Map<string, IdentityClaims>();
  const identityVerifier: IdentityVerifier = { verify: async (t) => tokens.get(t) ?? null };
  const shared = { ownerInvites: true, accountantProvisioning: true, identityVerifier, signInIpLimiter: generous() };
  const off = accountantHarness({ ...shared, selfService: selfService(false) });
  const on = accountantHarness({ ...shared, store: off.store, selfService: selfService(true, options) });
  let n = 0;
  /** A Barmajiyat sign-in, verified and fresh unless said otherwise. */
  const idTokenFor = (email: string, extra: Partial<IdentityClaims> = {}) => {
    const uid = `uid-${++n}`;
    const token = `token-for-${uid}-`.padEnd(24, 'x');
    tokens.set(token, { uid, email, emailVerified: true, authTime: T0, ...extra });
    return { idToken: token, uid };
  };
  return { off, on, idTokenFor };
}

const reasonOf = async (res: Response) => (await read(res)).error.details?.reason;
const exists = async (h: AccountantHarness, email: string) => (await h.store.users.findByEmail(email)) !== null;
const mailed = (h: AccountantHarness, to: string, template: string) => h.transport.list({ to }).filter((m) => m.template === template);
const linked = async (h: AccountantHarness, uid: string) => h.store.barmajiyatIdentities.findByUid(uid);
const cookieOf = (res: Response) => `mut_session=${/mut_session=([^;]*)/.exec(res.headers.get('set-cookie') ?? '')?.[1] ?? ''}`;

/** Signs in through Barmajiyat and reads GET /v1/me with that session. */
async function meAfterSignIn(h: AccountantHarness, idToken: string) {
  const signedIn = await h.app.request('/v1/auth/identity', json({ idToken }, SAME_ORIGIN));
  expect((await read(signedIn.clone())).state).toBe('signed_in');
  const me = await h.app.request('/v1/me', { headers: { cookie: cookieOf(signedIn), ...SAME_ORIGIN } });
  expect(me.status).toBe(200);
  return read(me);
}

async function firmOwner(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Rana Saleh' });
  const firmId = await businessOf(h, owner, 'Saleh & Co');
  expect((await h.app.request(`/admin/v1/organizations/${firmId}`, json({ firmEnabled: true }, ADMIN, 'PATCH'))).status).toBe(200);
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'FIRM', reason: 'MUT-2599 test' }, ADMIN))).status).toBe(201);
  return { owner, firmId };
}

type InviteKind = 'firm' | 'co-owner' | 'accountant';

/** An invitation of `kind` to `email`, and the redeem that makes its account. */
async function invited(off: AccountantHarness, on: AccountantHarness, kind: InviteKind, email: string) {
  if (kind === 'firm') {
    const { owner, firmId } = await firmOwner(off);
    expect((await off.app.request('/v1/members/invitations', json({ email, role: 'BOOKKEEPER' }, { ...owner.on(firmId), ...idem() }))).status).toBe(202);
    const token = /\/firm-invite#([A-Za-z0-9_-]{43})/.exec(mailed(off, email, 'firm-invite').at(-1)!.text)![1]!;
    return Object.assign((credential: Record<string, unknown>) => on.app.request('/v1/invitations/redeem', json({ token, acceptedTermsVersion: CURRENT_TERMS.version, ...credential }, SAME_ORIGIN)), { profileId: firmId, token });
  }
  const owner: Person = await person(off, { displayName: 'Basel Sader' });
  const profileId = await businessOf(off, owner, 'Sader Studio');
  if (kind === 'co-owner') {
    expect((await off.app.request(`/v1/profiles/${profileId}/owner-invites`, json({ email }, { ...owner.auth, ...idem() }))).status).toBe(201);
    const token = /\/owner-invite#([A-Za-z0-9_-]{43})/.exec(mailed(off, email, 'owner-invite').at(-1)!.text)![1]!;
    return Object.assign(
      (credential: Record<string, unknown>) => on.app.request('/v1/owner-invites/signup', json({ token, acceptedTermsVersion: CURRENT_TERMS.version, turnstileToken: 'ok', ...credential }, SAME_ORIGIN)),
      { profileId },
    );
  }
  expect((await inviteAccountant(off, owner, profileId, email)).status).toBe(201);
  const token = inviteTokenFor(off, email);
  // signupFromInvite sends a password of its own: `undefined` leaves it out.
  return Object.assign((credential: Record<string, unknown>) => signupFromInvite(on, token, { password: undefined, turnstileToken: 'ok', ...credential }), { profileId });
}

describe.each(['firm', 'co-owner', 'accountant'] as const)('MUT-2599: a %s invitation', (kind) => {
  const email = `new-${kind}@studio.ps`;

  it('refuses a password and makes nobody', async () => {
    const { off, on } = setup();
    const redeem = await invited(off, on, kind, email);
    const res = await redeem({ password: PASSWORD });
    expect(res.status).toBe(409);
    expect(await reasonOf(res)).toBe('BARMAJIYAT_REQUIRED');
    expect(await exists(on, email)).toBe(false);
  });

  it('makes the account with Barmajiyat for the invited address, connected to it, with no usable password', async () => {
    const { off, on, idTokenFor } = setup();
    const redeem = await invited(off, on, kind, email);
    const { idToken, uid } = idTokenFor(email);
    expect((await redeem({ idToken })).status).toBeLessThan(300);
    const user = (await on.store.users.findByEmail(email))!;
    expect(await linked(on, uid)).toMatchObject({ userId: user.id });
    const signedIn = await on.app.request('/v1/auth/identity', json({ idToken }, SAME_ORIGIN));
    expect((await read(signedIn)).state).toBe('signed_in');
  });

  it('MUT-2599: after the redeem, GET /v1/me shows exactly the invited role', async () => {
    const { off, on, idTokenFor } = setup();
    const redeem = await invited(off, on, kind, email);
    const { idToken } = idTokenFor(email);
    expect((await redeem({ idToken })).status).toBeLessThan(300);
    // A firm redeem makes the account only; the person signs in and accepts the invitation (MUT-306).
    if (kind === 'firm') {
      const signedIn = await on.app.request('/v1/auth/identity', json({ idToken }, SAME_ORIGIN));
      const headers = { cookie: cookieOf(signedIn), ...SAME_ORIGIN };
      const { invitationId } = await read(await on.app.request('/v1/invitations/check', json({ token: (redeem as { token?: string }).token }, SAME_ORIGIN)));
      const accepted = await on.app.request(`/v1/invitations/${invitationId}/accept`, json({}, { ...headers, ...idem() }));
      expect(accepted.status, await accepted.clone().text()).toBe(200);
    }
    const me = await meAfterSignIn(on, idToken);
    const profile = me.profiles.find((p: { id: string }) => p.id === redeem.profileId);
    const books = (me.clients ?? []).filter((c: { profileId: string }) => c.profileId === redeem.profileId);
    if (kind === 'firm') expect([profile.role, profile.owned, books]).toEqual(['BOOKKEEPER', false, []]);
    else if (kind === 'co-owner') expect([profile.owned, books]).toEqual([true, []]);
    else {
      // A grant, never a membership.
      expect(profile).toBeUndefined();
      expect(books).toMatchObject([{ profileId: redeem.profileId, status: 'active' }]);
    }
  });

  it('refuses another address, an unverified one, a stale or unknown sign-in; nothing is made', async () => {
    const { off, on, idTokenFor } = setup();
    const redeem = await invited(off, on, kind, email);
    const other = await redeem({ idToken: idTokenFor('someone-else@studio.ps').idToken });
    expect((await read(other)).error.code).toBe('INVITE_EMAIL_MISMATCH');
    expect(await reasonOf(await redeem({ idToken: idTokenFor(email, { emailVerified: false }).idToken }))).toBe('EMAIL_NOT_VERIFIED');
    expect(await reasonOf(await redeem({ idToken: idTokenFor(email, { authTime: new Date(T0.getTime() - 24 * 3_600_000) }).idToken }))).toBe('TOKEN_STALE');
    expect(await reasonOf(await redeem({ idToken: 'forged-token-'.padEnd(30, 'x') }))).toBe('TOKEN_INVALID');
    expect(await exists(on, email)).toBe(false);
  });
});

describe('MUT-2598: own sign-up is closed while Barmajiyat’s stays open', () => {
  it('says so on the doors', async () => {
    const { off, on } = setup();
    expect(await read(await on.app.request('/v1/self-service'))).toMatchObject({ signup: true, barmajiyatSignupOnly: true, deviceSignupCaptcha: false });
    const closed = await read(await off.app.request('/v1/self-service'));
    expect(closed).toMatchObject({ signup: true });
    expect(closed).not.toHaveProperty('barmajiyatSignupOnly');
  });

  it.each(['ios', 'android'])('tells an %s build up to 57 that sign-up is closed, so it hides its own Create account; a later one and the portal are told as before', async (platform) => {
    const { off, on } = setup();
    const doors = async (h: AccountantHarness, build?: string) =>
      read(await h.app.request('/v1/self-service', { headers: { 'x-app-platform': platform, ...(build === undefined ? {} : { 'x-app-build': build }) } }));
    for (const build of ['50', '57']) expect(await doors(on, build)).toMatchObject({ signup: false, barmajiyatSignupOnly: true, barmajiyatSignIn: true });
    for (const build of ['58', '60', 'x', undefined]) expect(await doors(on, build)).toMatchObject({ signup: true, barmajiyatSignupOnly: true });
    // The setting off: nothing depends on the build.
    expect(await doors(off, '57')).toEqual(await doors(off, '60'));
    expect(await doors(off, '57')).toMatchObject({ signup: true });
    // A build with no phone platform (the portal, the website) is not asked.
    expect(await read(await on.app.request('/v1/self-service', { headers: { 'x-app-build': '57' } }))).toMatchObject({ signup: true });
  });

  it('mails no sign-up link and takes no sign-up', async () => {
    const { on } = setup();
    const res = await on.app.request('/v1/signups', json({ email: 'new@studio.ps', locale: 'en', turnstileToken: 'ok' }, SAME_ORIGIN));
    expect(res.status).toBe(404);
    expect(on.transport.list({ to: 'new@studio.ps' })).toEqual([]);
  });

  it('mails an unknown address no phone code, consent or not', async () => {
    const { on } = setup();
    const res = await on.app.request('/v1/device-sign-in-codes', json({ email: 'new@studio.ps', locale: 'en', consent: { termsVersion: CURRENT_TERMS.version, marketingEmail: false } }));
    expect(res.status).toBe(202);
    expect(on.transport.list({ to: 'new@studio.ps' })).toEqual([]);
  });

  it('a Barmajiyat account starts a new MTB3A account', async () => {
    const { on, idTokenFor } = setup();
    const { idToken } = idTokenFor('new@studio.ps');
    const res = await on.app.request('/v1/auth/identity/signup', json({ idToken, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en', acceptedTermsVersion: CURRENT_TERMS.version }, SAME_ORIGIN));
    expect(res.status).toBeLessThan(300);
    expect(await exists(on, 'new@studio.ps')).toBe(true);
  });

  it('with sign-up closed altogether, Barmajiyat makes nobody either', async () => {
    const { on, idTokenFor } = setup({ signupEnabled: false });
    expect(await read(await on.app.request('/v1/self-service'))).toMatchObject({ signup: false, barmajiyatSignupOnly: true });
    const { idToken } = idTokenFor('new@studio.ps');
    const res = await on.app.request('/v1/auth/identity/signup', json({ idToken, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' }, SAME_ORIGIN));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await exists(on, 'new@studio.ps')).toBe(false);
  });

  it('an account that already signs in keeps its password', async () => {
    const { off, on } = setup();
    const p = await person(off);
    expect((await on.app.request('/v1/device-sessions', json({ email: p.email, password: p.password }))).status).toBe(201);
  });
});

describe('MUT-2600: an account made for someone', () => {
  async function operatorMade(off: AccountantHarness) {
    const res = await off.app.request('/admin/v1/users', json({ email: 'made@studio.ps', displayName: 'Samer Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' }, ADMIN));
    expect(res.status).toBe(201);
    return setupTokenOf((await read(res)).setupLink.url);
  }
  const check = async (h: AccountantHarness, token: string) => read(await h.app.request('/v1/account-setup/check', json({ token }, SAME_ORIGIN)));
  const redeem = (h: AccountantHarness, token: string, credential: Record<string, unknown>) =>
    h.app.request('/v1/account-setup', json({ token, acceptedTermsVersion: CURRENT_TERMS.version, ...credential }, SAME_ORIGIN));

  it('by the operator: first gets in with a Barmajiyat account', async () => {
    const { off, on, idTokenFor } = setup();
    const token = await operatorMade(off);
    expect(await check(on, token)).toMatchObject({ state: 'valid', barmajiyat: true });
    expect((await check(off, token)).barmajiyat).toBeUndefined();
    expect(await reasonOf(await redeem(on, token, { password: PASSWORD }))).toBe('BARMAJIYAT_REQUIRED');
    const { idToken, uid } = idTokenFor('made@studio.ps');
    expect((await redeem(on, token, { idToken })).status).toBe(200);
    expect(await linked(on, uid)).not.toBeNull();
  });

  it('by an accountant: the claim code still applies, then Barmajiyat', async () => {
    const { off, on, idTokenFor } = setup();
    const accountant = await person(off, { sharing: false, displayName: 'Hadi Khatib' });
    await off.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: off.now() });
    const email = 'owner@cafe-nour.ps';
    const made = await read(await off.app.request('/v1/accountant/customers', json({ email, displayName: 'Samer Haddad', profileName: 'Café Nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' }, { ...accountant.auth, ...idem() })));
    const token = /setup#([A-Za-z0-9_-]{43})/.exec(mailed(off, email, 'customer-setup').at(-1)!.text)![1]!;
    expect(await check(on, token)).toMatchObject({ barmajiyat: true });
    const { idToken, uid } = idTokenFor(email);
    expect((await redeem(on, token, { idToken })).status).not.toBe(200);
    expect((await redeem(on, token, { idToken, claimCode: made.claimCode })).status).toBe(200);
    expect(await linked(on, uid)).toMatchObject({ userId: made.customer.userId });
  });

  async function accountantMade(off: AccountantHarness, on: AccountantHarness) {
    const accountant = await person(off, { sharing: false, displayName: 'Hadi Khatib' });
    await off.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: off.now() });
    const email = 'owner@cafe-nour.ps';
    const res = await on.app.request('/v1/accountant/customers', json({ email, displayName: 'Samer Haddad', profileName: 'Café Nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' }, { ...accountant.auth, ...idem() }));
    expect(res.status).toBe(201);
    const made = await read(res);
    const token = /setup#([A-Za-z0-9_-]{43})/.exec(mailed(on, email, 'customer-setup').at(-1)!.text)![1]!;
    return { email, made, token };
  }

  it('MUT-2600: a Barmajiyat account with another address is refused: no account, membership or session', async () => {
    const { off, on, idTokenFor } = setup();
    const operator = await operatorMade(off);
    const { email, made, token } = await accountantMade(off, on);
    for (const [link, invitedEmail, extra] of [[operator, 'made@studio.ps', {}], [token, email, { claimCode: made.claimCode }]] as const) {
      const person = (await on.store.users.findByEmail(invitedEmail))!;
      const before = await on.store.memberships.listByUser(person.id);
      const { idToken, uid } = idTokenFor(`stranger-to-${invitedEmail}`);
      const res = await redeem(on, link, { idToken, ...extra });
      expect((await read(res.clone())).error.code).toBe('INVITE_EMAIL_MISMATCH');
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(await exists(on, `stranger-to-${invitedEmail}`)).toBe(false);
      expect(await linked(on, uid)).toBeNull();
      expect(await on.store.sessions.countLiveForUser(person.id, on.now())).toBe(0);
      expect(await on.store.memberships.listByUser(person.id)).toEqual(before);
      // The link is still unused, for the invited address.
      expect((await check(on, link)).state).toBe('valid');
    }
  });

  it('MUT-2600: the invitation mails carry the Barmajiyat link and words, never the set-password ones', async () => {
    const { off, on } = setup();
    await operatorMade(off);
    expect((await on.app.request('/v1/account-recovery', json({ email: 'made@studio.ps', turnstileToken: 'ok' }, SAME_ORIGIN))).status).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const { email, token } = await accountantMade(off, on);
    const mails = [mailed(on, 'made@studio.ps', 'finish-setup').at(-1)!, mailed(on, email, 'customer-setup').at(-1)!];
    expect(mails[0]!.text).toContain('sign in with your Barmajiyat account');
    expect(mails[1]!.text).toContain('sign in with your Barmajiyat account');
    for (const mail of mails) {
      expect(`${mail.subject}\n${mail.text}\n${mail.html ?? ''}`).not.toMatch(/set (a|your) password|waiting for you to set/i);
      // The link in the mail is one the setup page redeems with Barmajiyat, not with a password.
      const link = /setup#([A-Za-z0-9_-]{43})/.exec(mail.text)![1]!;
      expect(await check(on, link)).toMatchObject({ state: 'valid', barmajiyat: true });
    }
    expect(mails[1]!.text).toContain(`setup#${token}`);
  });

  it('MUT-2600: after the first sign-in, GET /v1/me lists the business made for the person', async () => {
    const { off, on, idTokenFor } = setup();
    const { email, made, token } = await accountantMade(off, on);
    const { idToken } = idTokenFor(email);
    expect((await redeem(on, token, { idToken, claimCode: made.claimCode })).status).toBe(200);
    const me = await meAfterSignIn(on, idToken);
    expect(me.profiles.find((p: { id: string }) => p.id === made.profile.id)).toMatchObject({ name: 'Café Nour', type: 'BUSINESS', owned: true });
  });

  it('a reset link of an account that has signed in still takes a password', async () => {
    const { off, on } = setup();
    const p = await person(off);
    await on.app.request('/v1/device-sessions', json({ email: p.email, password: p.password }));
    const issued = await read(await off.app.request(`/admin/v1/users/${p.userId}/setup-link`, json({}, ADMIN)));
    const token = setupTokenOf(issued.setupLink.url);
    expect((await check(on, token)).barmajiyat).toBeUndefined();
    expect((await redeem(on, token, { password: `${PASSWORD} again` })).status).toBe(200);
  });
});

describe('MUT-2598: Sign in with Malafat makes no account', () => {
  it('refuses the consent that would create one', async () => {
    const { h, malafat, who } = await malafatSetup({ app: { selfService: selfService(true) } });
    malafat.state.who = who();
    const step = await read(await exchange(h, (await roundTrip(h)).fragment.get('result') ?? ''));
    expect(step).toMatchObject({ creates: true });
    expect(await reasonOf(await consent(h, { ticket: step.ticket, ...NEW_ACCOUNT }))).toBe('BARMAJIYAT_REQUIRED');
    expect(await h.store.users.findByEmail('rana@sader.law')).toBeNull();
  });
});
