import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { emptyProfileRoutes, fail, locationOf, me, ok, renderPortal, stubApi, type Handler } from '../../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../../i18n/HostedLanguageProvider';
import * as identityPage from '../identityPage';
import * as webauthn from '../../../../passkeys/webauthn';

/** BAR-38 (ADR-720): the sign-in door, the return from the Barmajiyat page, and the link screens. */

const STATE = 'b'.repeat(32);
const TOKEN = 'barmajiyat.id.token';
const SIGN_IN = 'POST /v1/auth/identity';
const LINK = 'POST /v1/auth/identity/link';
const CODE = 'POST /v1/auth/identity/link/code';
const SIGNUP = 'POST /v1/auth/identity/signup';
const callsTo = (api: { calls: Array<{ method: string; url: URL; body: unknown }> }, route: string) => api.calls.filter((c) => `${c.method} ${c.url.pathname}` === route);

const routes = (extra: Record<string, Handler> = {}): Record<string, Handler> => ({ ...emptyProfileRoutes(), 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), ...extra });
const arrive = (hash = `#idToken=${TOKEN}&state=${STATE}`, extra: object = {}) => {
  sessionStorage.setItem('mtb3a.identity.pending', JSON.stringify({ state: STATE, at: Date.now(), ...extra }));
  return `/identity/return${hash}`;
};
const needsLink = (facts: object) => ok({ state: 'needs_link', email: 'mine@mail.ps', emailVerified: true, accountExists: false, ...facts });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the sign-in door', () => {
  it('puts Barmajiyat on top, the MTB3A form under it, and and no Malafat link (MUT-2319)', async () => {
    stubApi(routes({ 'GET /v1/self-service': () => ok({ signup: false, recovery: false, malafatSignIn: true, barmajiyatSignIn: true, signInCode: false, starterPlan: false, openSignup: false, deviceSignupCaptcha: false, support: false }) }));
    renderPortal('/sign-in');
    expect(await screen.findByRole('button', { name: 'Continue with Barmajiyat' })).toBeInTheDocument();
    expect(screen.getByRole('separator')).toHaveTextContent('or with your MTB3A account');
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveClass('btn-secondary');
    expect(screen.queryByRole('link', { name: 'Malafat' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Sign in with Malafat' })).toBeNull();
  });

  it('is not there while the server has it off', async () => {
    stubApi(routes({ 'GET /v1/self-service': () => ok({ signup: false, recovery: false, malafatSignIn: false, signInCode: false, starterPlan: false, openSignup: false, deviceSignupCaptcha: false, support: false }) }));
    renderPortal('/sign-in');
    await screen.findByLabelText('Email');
    expect(screen.queryByRole('button', { name: 'Continue with Barmajiyat' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveClass('btn-primary');
  });

  it('leaves for the Barmajiyat page with a state it keeps, and where the person was headed', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'https://portal.example.test' });
    stubApi(routes({ 'GET /v1/self-service': () => ok({ signup: false, recovery: false, malafatSignIn: false, barmajiyatSignIn: true, signInCode: false, starterPlan: false, openSignup: false, deviceSignupCaptcha: false, support: false }) }));
    const { user } = renderPortal('/sign-in?next=%2Fp%2F1%2Fowed');
    await user.click(await screen.findByRole('button', { name: 'Continue with Barmajiyat' }));
    const url = new URL(assign.mock.calls[0]![0] as string);
    expect(url.origin).toBe('https://id.brmajiyat.com');
    expect(url.searchParams.get('return')).toBe('https://portal.example.test/identity/return');
    expect(url.searchParams.get('locale')).toBe('en');
    expect(JSON.parse(sessionStorage.getItem('mtb3a.identity.pending')!)).toMatchObject({ state: url.searchParams.get('state'), next: '/p/1/owed' });
  });
});

describe('the return: a linked account', () => {
  it('signs in with one exchange and takes the fragment out of the address bar', async () => {
    const api = stubApi(routes({ [SIGN_IN]: () => ok({ state: 'signed_in', me: me() }), 'GET /v1/me': () => ok(me()) }));
    const { router } = renderPortal(arrive());
    await waitFor(() => expect(locationOf(router)).not.toMatch(/^\/identity/));
    expect(callsTo(api, SIGN_IN).map((c) => c.body)).toEqual([{ idToken: TOKEN, client: 'web' }]);
    expect(router.history.location.href).not.toContain(TOKEN);
  });

  it('refuses a return whose state is not the one we sent, and asks the server nothing', async () => {
    const api = stubApi(routes());
    renderPortal(arrive(`#idToken=${TOKEN}&state=${'c'.repeat(32)}`));
    expect(await screen.findByText('This sign-in has expired. Start again.')).toBeInTheDocument();
    expect(callsTo(api, SIGN_IN)).toHaveLength(0);
  });

  it('says so when the person cancelled on the Barmajiyat page', async () => {
    renderPortal(arrive(`#error=cancelled&state=${STATE}`));
    stubApi(routes());
    expect(await screen.findByText('Sign-in was cancelled.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/sign-in');
  });
});

describe('MUT-2771: the passkey offer after signing in', () => {
  const signIn = async (identity?: { passkeys: number | null; passkeyDoor: boolean }) => {
    vi.spyOn(webauthn, 'passkeySupport').mockReturnValue(true);
    const account = me();
    const signedIn = { ...account, user: { ...account.user, ...(identity ? { identity } : {}) } };
    stubApi(routes({ [SIGN_IN]: () => ok({ state: 'signed_in', me: signedIn }), 'GET /v1/me': () => ok(signedIn) }));
    return renderPortal(arrive());
  };
  const offer = () => screen.queryByRole('button', { name: 'Add a passkey' });

  it('offers one to an identity with none', async () => {
    await signIn({ passkeys: 0, passkeyDoor: true });
    expect(await screen.findByRole('button', { name: 'Add a passkey' })).toBeInTheDocument();
  });

  it('keeps the limit: nothing once it was taken, though the identity still counts none', async () => {
    identityPage.passkeyOffer.done();
    const { router } = await signIn({ passkeys: 0, passkeyDoor: true });
    await waitFor(() => expect(locationOf(router)).not.toMatch(/^\/identity/));
    expect(offer()).toBeNull();
  });

  it.each([
    ['an identity with a passkey, on a fresh browser', { passkeys: 1, passkeyDoor: true }],
    ['an unknown count', { passkeys: null, passkeyDoor: true }],
    ['no identity in the answer', undefined],
  ])('offers nothing for %s', async (_case, identity) => {
    const { router } = await signIn(identity);
    await waitFor(() => expect(locationOf(router)).not.toMatch(/^\/identity/));
    expect(offer()).toBeNull();
  });
});

describe('same verified address on both sides: the code', () => {
  const facts = { email: 'amal@studio.ps', emailVerified: true, accountExists: true };
  const doors = { 'GET /v1/self-service': () => ok({ signup: false, recovery: false, malafatSignIn: false, barmajiyatSignIn: true, barmajiyatLinkCode: true, signInCode: false, starterPlan: false, openSignup: false, deviceSignupCaptcha: false, support: false }) };

  it('sends a code to the shown address, then links with the six digits', async () => {
    const api = stubApi(routes({ ...doors, [SIGN_IN]: () => needsLink(facts), [CODE]: () => ok({ sent: true, resendAfterSeconds: 60 }), [LINK]: () => ok({ state: 'signed_in', me: me() }), 'GET /v1/me': () => ok(me()) }));
    const { user } = renderPortal(arrive());
    expect(await screen.findByText('a•••@studio.ps')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send a code' }));
    await user.type(await screen.findByLabelText('Code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(callsTo(api, LINK)).toHaveLength(1));
    expect(callsTo(api, CODE)[0]!.body).toEqual({ idToken: TOKEN, email: 'amal@studio.ps', client: 'web' });
    expect(callsTo(api, LINK)[0]!.body).toEqual({ idToken: TOKEN, email: 'amal@studio.ps', code: '123456', client: 'web' });
  });

  it('a wrong code reads "Wrong code" and stays on the step', async () => {
    stubApi(routes({ ...doors, [SIGN_IN]: () => needsLink(facts), [CODE]: () => ok({ sent: true, resendAfterSeconds: 60 }), [LINK]: () => fail(401, 'UNAUTHENTICATED', { reason: 'CODE_WRONG', attemptsLeft: 4 }) }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Send a code' }));
    await user.type(await screen.findByLabelText('Code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    expect(await screen.findByText('Wrong code')).toBeInTheDocument();
  });

  it('an expired code reads "Code expired"', async () => {
    stubApi(routes({ ...doors, [SIGN_IN]: () => needsLink(facts), [CODE]: () => ok({ sent: true, resendAfterSeconds: 60 }), [LINK]: () => fail(401, 'UNAUTHENTICATED', { reason: 'CODE_EXPIRED' }) }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Send a code' }));
    await user.type(await screen.findByLabelText('Code'), '111111');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    expect(await screen.findByText('Code expired')).toBeInTheDocument();
  });

  it('an account no code can prove goes on to its password, and is never told to check the connection', async () => {
    stubApi(routes({ ...doors, [SIGN_IN]: () => needsLink(facts), [CODE]: () => fail(401, 'INVALID_CREDENTIALS') }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Send a code' }));
    expect(await screen.findByLabelText('MTB3A password')).toBeInTheDocument();
    expect(screen.getByLabelText('MTB3A email')).toHaveValue('amal@studio.ps');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('"Use my MTB3A password instead" links by the password, the address fixed', async () => {
    const api = stubApi(routes({ ...doors, [SIGN_IN]: () => needsLink(facts), [LINK]: () => ok({ state: 'signed_in', me: me() }), 'GET /v1/me': () => ok(me()) }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Use my MTB3A password instead' }));
    expect(screen.getByLabelText('MTB3A email')).toHaveAttribute('readonly');
    await user.type(screen.getByLabelText('MTB3A password'), 'the old password');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(callsTo(api, LINK)).toHaveLength(1));
    expect(callsTo(api, LINK)[0]!.body).toEqual({ idToken: TOKEN, email: 'amal@studio.ps', password: 'the old password', barmajiyatEmail: 'amal@studio.ps', client: 'web' });
  });

  it('without the email-code service the same address is proved by its password', async () => {
    stubApi(routes({ 'GET /v1/self-service': () => ok({ signup: false, recovery: false, malafatSignIn: false, barmajiyatSignIn: true, signInCode: false, starterPlan: false, openSignup: false, deviceSignupCaptcha: false, support: false }), [SIGN_IN]: () => needsLink(facts) }));
    renderPortal(arrive());
    expect(await screen.findByLabelText('MTB3A password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send a code' })).toBeNull();
  });
});

describe('a different or unverified address: the password', () => {
  it('a wrong password reads "Wrong password"; an already linked address reads so', async () => {
    let answer: Response = fail(401, 'INVALID_CREDENTIALS');
    stubApi(routes({ [SIGN_IN]: () => needsLink({}), [LINK]: () => answer }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Yes' }));
    await user.type(await screen.findByLabelText('MTB3A email'), 'amal@studio.ps');
    await user.type(screen.getByLabelText('MTB3A password'), 'not it at all');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    expect(await screen.findByText('Wrong password')).toBeInTheDocument();
    answer = fail(409, 'CONFLICT', { reason: 'ACCOUNT_ALREADY_LINKED' });
    await user.type(screen.getByLabelText('MTB3A password'), 'again not it');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    expect(await screen.findByText('This address is already linked')).toBeInTheDocument();
  });

  it('an account with two-step sign-in gets its second step after linking', async () => {
    stubApi(routes({ [SIGN_IN]: () => needsLink({}), [LINK]: () => fail(403, 'TWO_FACTOR_REQUIRED', { challengeToken: 'chal-app', method: 'totp', expiresAt: '2026-11-24T10:10:00.000Z' }) }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Yes' }));
    await user.type(await screen.findByLabelText('MTB3A email'), 'amal@studio.ps');
    await user.type(screen.getByLabelText('MTB3A password'), 'the old password');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Two-step sign-in' })).toBeInTheDocument();
  });
});

describe('link or start', () => {
  const facts = { email: 'new.person@studio.ps', emailVerified: true, accountExists: false };

  const doors = (signup: boolean) => ({ 'GET /v1/self-service': () => ok({ signup, recovery: false, malafatSignIn: false, barmajiyatSignIn: true, signInCode: false, starterPlan: false, openSignup: false, deviceSignupCaptcha: false, support: false }) });

  it('Create an account makes the account and signs in', async () => {
    const api = stubApi(routes({ ...doors(true), [SIGN_IN]: () => needsLink(facts), [SIGNUP]: () => ok({ state: 'signed_in', me: me() }), 'GET /v1/me': () => ok(me()) }));
    const { router, user } = renderPortal(arrive());
    expect(await screen.findByText('n•••@studio.ps')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await waitFor(() => expect(locationOf(router)).not.toMatch(/^\/identity/));
    expect(callsTo(api, SIGNUP)[0]!.body).toMatchObject({ idToken: TOKEN, client: 'web', locale: 'en', defaultCurrency: expect.stringMatching(/^[A-Z]{3}$/), timezone: expect.any(String) });
  });

  it('MUT-2697: the account they have is the main button and comes first', async () => {
    stubApi(routes({ ...doors(true), [SIGN_IN]: () => needsLink(facts) }));
    renderPortal(arrive());
    const have = await screen.findByRole('button', { name: 'I already have an MTB3A account' });
    const start = screen.getByRole('button', { name: 'Create an account' });
    expect(have).toHaveClass('btn-primary');
    expect(start).toHaveClass('btn-secondary');
    expect(have.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('"I already have an MTB3A account" goes to the password step, and back with "I have no MTB3A account"', async () => {
    stubApi(routes({ ...doors(true), [SIGN_IN]: () => needsLink(facts) }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'I already have an MTB3A account' }));
    expect(screen.getByRole('heading', { name: 'Is this your Barmajiyat account?' })).toBeInTheDocument();
    expect(screen.getByText('new.person@studio.ps')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    expect(screen.getByLabelText('MTB3A email')).not.toHaveAttribute('readonly');
    await user.click(screen.getByRole('button', { name: 'I have no MTB3A account' }));
    expect(await screen.findByRole('button', { name: 'Create an account' })).toBeInTheDocument();
  });

  it('an address Barmajiyat did not verify is verified there first: no password, no new account', async () => {
    const go = vi.spyOn(identityPage, 'goToIdentityPage').mockImplementation(() => undefined);
    stubApi(routes({ ...doors(true), 'GET /': () => new Response(''), [SIGN_IN]: () => needsLink({ email: null, emailVerified: false }) }));
    const { user } = renderPortal(arrive());
    expect(await screen.findByRole('alert')).toHaveTextContent('Verify your email in Barmajiyat first.');
    expect(screen.queryByLabelText('MTB3A password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create an account' })).toBeNull();
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute('href', '/sign-in');
    await user.click(screen.getByRole('button', { name: 'Continue with Barmajiyat' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith(expect.objectContaining({ mode: 'signin' })));
  });

  it('MUT-1753: while sign-up is off there is no way to start here, only to link', async () => {
    stubApi(routes({ ...doors(false), [SIGN_IN]: () => needsLink(facts) }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Yes' }));
    expect(await screen.findByLabelText('MTB3A password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'I have no MTB3A account' })).toBeNull();
  });

  it.each([
    ['an address from a throwaway service', () => fail(400, 'EMAIL_NOT_ACCEPTED', { reason: 'disposable' }), "This address is from a throwaway email service. Use one you'll keep."],
    ['a Barmajiyat sign-in that is too old', () => fail(401, 'UNAUTHENTICATED', { reason: 'TOKEN_STALE' }), 'This sign-in has expired. Start again.'],
    ['a server that cannot check it', () => fail(503, 'SERVICE_UNAVAILABLE'), 'Couldn’t reach MTB3A. Check your connection and try again.'],
  ])('MUT-1753: %s says so', async (_name, answer, text) => {
    stubApi(routes({ ...doors(true), [SIGN_IN]: () => needsLink(facts), [SIGNUP]: answer }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Create an account' }));
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('MUT-1753: an address that needs review gets the review screen', async () => {
    stubApi(routes({ ...doors(true), [SIGN_IN]: () => needsLink(facts), [SIGNUP]: () => fail(403, 'ACCOUNT_UNDER_REVIEW') }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Create an account' }));
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });
});

describe('MUT-1753: the link refusals', () => {
  const link = async (answer: Handler, extra: Record<string, Handler> = {}) => {
    stubApi(routes({ [SIGN_IN]: () => needsLink({}), [LINK]: answer, ...extra }));
    const { user } = renderPortal(arrive());
    await user.click(await screen.findByRole('button', { name: 'Yes' }));
    await user.type(await screen.findByLabelText('MTB3A email'), 'amal@studio.ps');
    await user.type(screen.getByLabelText('MTB3A password'), 'the old password');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    return user;
  };

  it('a sign-in older than 30 minutes starts again, and is never called a wrong password', async () => {
    await link(() => fail(401, 'UNAUTHENTICATED', { reason: 'TOKEN_STALE' }));
    expect(await screen.findByText('This sign-in has expired. Start again.')).toBeInTheDocument();
    expect(screen.queryByText('Wrong password')).toBeNull();
  });

  it('connected elsewhere during the second step ends the try', async () => {
    const user = await link(() => fail(403, 'TWO_FACTOR_REQUIRED', { challengeToken: 'chal-app', method: 'totp', expiresAt: '2026-12-25T10:10:00.000Z' }), {
      'POST /v1/sessions/two-factor': () => fail(409, 'CONFLICT', { reason: 'IDENTITY_ALREADY_LINKED' }),
    });
    await user.type(await screen.findByRole('textbox'), '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('This address is already linked')).toBeInTheDocument();
  });
});

describe('MUT-2892: an accountant invited from the business’s setup page', () => {
  const WAITING = 'POST /v1/accountant-invites/waiting';
  const INVITE = 'i'.repeat(43);
  const check = { profileName: 'Studio', ownerName: 'Rana Haddad', maskedEmail: 'm***@mail.ps', expired: false, expiresAt: '2027-01-16T10:00:00.000Z', termsVersion: '2026-10-19' };
  const waiting = (token: string | null, profileId: string | null = null) => ({ [WAITING]: () => ok({ token, profileId }), 'POST /v1/accountant-invites/check': () => ok(check) });
  const doors = { signup: true, recovery: false, malafatSignIn: false, barmajiyatSignIn: true, barmajiyatSignupOnly: true, signInCode: false, starterPlan: false, openSignup: true, deviceSignupCaptcha: false, support: false };
  const signedIn = { [SIGN_IN]: () => ok({ state: 'signed_in', me: me() }), 'GET /v1/me': () => ok(me()) };

  it('a new person lands on making the account from the invitation: no "have an account?" and nobody starts one of their own', async () => {
    const api = stubApi(routes({ ...waiting(INVITE), 'GET /v1/self-service': () => ok(doors), [SIGN_IN]: () => needsLink({}) }));
    const { router } = renderPortal(arrive());
    expect(await screen.findByRole('button', { name: 'Create account and accept' })).toBeInTheDocument();
    expect(locationOf(router)).toBe('/accountant-invite');
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(callsTo(api, WAITING).map((c) => c.body)).toEqual([{ idToken: TOKEN }]);
    expect(callsTo(api, SIGNUP)).toHaveLength(0);
  });

  it('a person with an account lands on Accept, not on their own books', async () => {
    stubApi(routes({ ...waiting(INVITE), ...signedIn }));
    const { router } = renderPortal(arrive());
    expect(await screen.findByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(locationOf(router)).toBe('/accountant-invite');
  });

  it('asks from the Barmajiyat door too, for somebody whose session was open', async () => {
    stubApi(routes({ ...waiting(INVITE), 'POST /v1/me/barmajiyat-link': () => ok(me()), 'GET /v1/me': () => ok(me()) }));
    renderPortal(arrive(undefined, { door: true }));
    expect(await screen.findByRole('button', { name: 'Accept' })).toBeInTheDocument();
  });

  it.each([
    ['none waits', waiting(null)],
    ['the server cannot say', { [WAITING]: () => fail(503, 'SERVICE_UNAVAILABLE') }],
  ])('signs in as always when %s', async (_name, extra) => {
    stubApi(routes({ ...extra, ...signedIn }));
    const { router } = renderPortal(arrive());
    await waitFor(() => expect(locationOf(router)).toMatch(/^\/p\//));
  });

  // The setup page's link and its mail come back with this.
  const came = () => arrive(undefined, { next: '/waiting-invite?invite=inv-7' });

  it('makes the account on the Barmajiyat proof even while the server still takes passwords', async () => {
    stubApi(routes({ ...waiting(INVITE), 'GET /v1/self-service': () => ok({ ...doors, barmajiyatSignupOnly: false }), [SIGN_IN]: () => needsLink({}) }));
    renderPortal(came());
    expect(await screen.findByRole('button', { name: 'Create account and accept' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it.each([
    ['a new person', { [SIGN_IN]: () => needsLink({}) }],
    ['a person with an account', signedIn],
  ])('%s who came for an invitation that is over is told so, and starts nothing', async (_name, who) => {
    const api = stubApi(routes({ ...waiting(null), 'GET /v1/self-service': () => ok(doors), ...who }));
    const { router } = renderPortal(came());
    expect(await screen.findByText('This invite is no longer available')).toBeInTheDocument();
    expect(locationOf(router)).toBe('/accountant-invite');
    expect(callsTo(api, SIGNUP)).toHaveLength(0);
  });

  it('a person who came for an invitation nobody could read may try again, and starts nothing', async () => {
    const api = stubApi(routes({ [WAITING]: () => fail(503, 'SERVICE_UNAVAILABLE'), 'GET /v1/self-service': () => ok(doors), [SIGN_IN]: () => needsLink({}) }));
    renderPortal(came());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Barmajiyat/ })).toBeInTheDocument();
    expect(callsTo(api, SIGNUP)).toHaveLength(0);
  });

  it('asks for the invitation they came for, over one this tab kept', async () => {
    sessionStorage.setItem('mtb3a-accountant-invite', 'o'.repeat(43));
    const api = stubApi(routes({ ...waiting(INVITE), ...signedIn }));
    renderPortal(came());
    expect(await screen.findByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(callsTo(api, WAITING).map((c) => c.body)).toEqual([{ idToken: TOKEN, inviteId: 'inv-7' }]);
    expect(sessionStorage.getItem('mtb3a-accountant-invite')).toBe(INVITE);
    sessionStorage.clear();
  });

  it('keeps which one it was for the next trip to Barmajiyat', async () => {
    sessionStorage.setItem('mtb3a-accountant-invite', 'o'.repeat(43));
    sessionStorage.setItem('mtb3a-accountant-invite-barmajiyat', 'inv-7');
    const api = stubApi(routes({ ...waiting(INVITE), ...signedIn }));
    renderPortal(arrive(undefined, { next: '/accountant-invite' }));
    expect(await screen.findByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(callsTo(api, WAITING).map((c) => c.body)).toEqual([{ idToken: TOKEN, inviteId: 'inv-7' }]);
    sessionStorage.clear();
  });

  it('on the way to an MTB3A invitation with its own link, nothing is asked', async () => {
    sessionStorage.setItem('mtb3a-accountant-invite', 'o'.repeat(43));
    const api = stubApi(routes({ ...waiting(INVITE), ...signedIn }));
    renderPortal(arrive(undefined, { next: '/accountant-invite' }));
    expect(await screen.findByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(callsTo(api, WAITING)).toHaveLength(0);
    sessionStorage.clear();
  });

  it('one accepted before opens the client’s books', async () => {
    stubApi(routes({ ...waiting(null, 'org-client'), ...signedIn }));
    const { router } = renderPortal(came());
    await waitFor(() => expect(locationOf(router)).toBe('/client-books/org-client'));
  });

  it('asks twice before a new person is offered books of their own', async () => {
    let calls = 0;
    stubApi(routes({ ...waiting(INVITE), [WAITING]: () => (++calls === 1 ? fail(503, 'SERVICE_UNAVAILABLE') : ok({ token: INVITE, profileId: null })), 'GET /v1/self-service': () => ok(doors), [SIGN_IN]: () => needsLink({}) }));
    renderPortal(arrive());
    expect(await screen.findByRole('button', { name: 'Create account and accept' })).toBeInTheDocument();
  });

  it('never takes somebody from where they were headed', async () => {
    const api = stubApi(routes({ ...waiting(INVITE), ...signedIn }));
    const { router } = renderPortal(arrive(undefined, { next: '/you' }));
    await waitFor(() => expect(locationOf(router)).not.toMatch(/^\/identity/));
    expect(callsTo(api, WAITING)).toHaveLength(0);
  });
});
