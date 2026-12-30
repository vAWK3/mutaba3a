import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../../i18n/HostedLanguageProvider';
import { ME_KEY } from '../../../../session/me';
import * as identityPage from '../identityPage';
import * as newAccountProof from '../newAccountProof';

/** Basel's rule of 30 December 2026: no MTB3A without a Barmajiyat account. The screen, and the way back to the SAME account. */

const STATE = 'b'.repeat(32);
const TOKEN = 'barmajiyat.id.token';
const LINK = 'POST /v1/me/barmajiyat-link';
const SIGN_IN = 'POST /v1/auth/identity';
const TITLE = 'Continue to MTB3A';
const doors = (extra: object = {}) => ({ 'GET /v1/self-service': () => ok({ signup: true, recovery: true, malafatSignIn: false, barmajiyatSignIn: true, barmajiyatLinkCode: true, signInCode: false, starterPlan: false, openSignup: true, deviceSignupCaptcha: false, support: false, ...extra }) });
const owing = () => ({ ...me([profile()]), barmajiyatRequired: true as const });
const routes = (extra: Record<string, Handler> = {}): Record<string, Handler> => ({ ...emptyProfileRoutes(), ...doors(), 'GET /': () => new Response(''), 'GET /v1/me': () => ok(owing()), ...extra });
const back = (hash: string, extra: object = {}) => {
  sessionStorage.setItem('mtb3a.identity.pending', JSON.stringify({ state: STATE, at: Date.now(), door: true, next: `/p/${ORG_A}/owed`, ...extra }));
  return `/identity/return${hash}`;
};
const withToken = (extra: object = {}) => back(`#idToken=${TOKEN}&state=${STATE}`, extra);
const linked = () => me([profile()]);
/** `/v1/me` as the server has it: owing until the link route answered. */
function server(link: Handler, extra: Record<string, Handler> = {}) {
  let done = false;
  return stubApi(routes({
    'GET /v1/me': () => ok(done ? linked() : owing()),
    [LINK]: (request) => {
      const answer = link(request);
      if (answer instanceof Response && answer.ok) done = true;
      return answer;
    },
    ...extra,
  }));
}
const itIsMine = async (user: { click: (e: Element) => Promise<void> }) => user.click(await screen.findByRole('button', { name: 'Yes' }));
const noNewAccount = () => expect(screen.queryByRole('button', { name: /start with mtb3a|no mtb3a account|not now/i })).toBeNull();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  localStorage.setItem('mtb3a.identity.passkey-offer', JSON.stringify({ shown: 3, lastAt: Date.now() }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('who sees the door', () => {
  it('a linked person never does', async () => {
    stubApi(routes({ 'GET /v1/me': () => ok(linked()) }));
    renderPortal(`/p/${ORG_A}`);
    await screen.findByRole('navigation', { name: 'Sections' });
    expect(screen.queryByRole('heading', { name: TITLE })).toBeNull();
  });

  it('someone who owes the link gets it in place of the portal, with sign out and no way round', async () => {
    const api = stubApi(routes());
    renderPortal(`/p/${ORG_A}/owed`);
    expect(await screen.findByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(expect.arrayContaining(['Continue with Barmajiyat', 'Sign out', 'Download my records', 'Close my account']));
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
    noNewAccount();
    expect(api.calls.filter((c) => !['/v1/me', '/v1/self-service'].includes(c.url.pathname))).toHaveLength(0);
  });

  it('comes before new terms', async () => {
    stubApi(routes({ 'GET /v1/me': () => ok({ ...owing(), terms: { version: '2027-01-01', accepted: false } }) }));
    renderPortal('/');
    expect(await screen.findByRole('heading', { name: TITLE })).toBeInTheDocument();
  });

  it('takes the place of a portal that was already open, at the first refusal', async () => {
    let on = false;
    stubApi(routes({ 'GET /v1/me': () => ok(on ? owing() : linked()), 'GET /v1/me/connected-apps': () => fail(403, 'BARMAJIYAT_LINK_REQUIRED') }));
    const { queryClient } = renderPortal(`/p/${ORG_A}`);
    await screen.findByRole('navigation', { name: 'Sections' });
    on = true;
    const { api } = await import('../../../../api/client');
    await queryClient.fetchQuery({ queryKey: ['probe'], queryFn: () => api.listConnectedApps() }).catch(() => undefined);
    expect(await screen.findByRole('heading', { name: TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
  });

  it('stands before an invitation too', async () => {
    stubApi(routes({ 'POST /v1/member-invitations/check': () => fail(404, 'NOT_FOUND') }));
    const { queryClient } = renderPortal('/firm-invite');
    await queryClient.fetchQuery({ queryKey: ME_KEY, queryFn: async () => owing() });
    expect(await screen.findByRole('heading', { name: TITLE })).toBeInTheDocument();
  });

  it('an operator keeps the console, and gets no link of their own', async () => {
    const operator = () => ({ ...owing(), user: { ...owing().user, operator: true as const } });
    stubApi(routes({ 'GET /v1/me': () => ok(operator()) }));
    const { user, router } = renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('heading', { name: TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue with Barmajiyat' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Operator' }));
    await waitFor(() => expect(locationOf(router)).toMatch(/^\/operator/));
    expect(screen.queryByRole('heading', { name: TITLE })).toBeNull();
  });
});

describe('what the screen does', () => {
  it('goes to the Barmajiyat page and remembers the door and the place', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'https://portal.example.test' });
    stubApi(routes());
    const { user } = renderPortal(`/p/${ORG_A}/owed`);
    await user.click(await screen.findByRole('button', { name: 'Continue with Barmajiyat' }));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(new URL(assign.mock.calls[0]![0] as string).origin).toBe('https://id.brmajiyat.com');
    expect(JSON.parse(sessionStorage.getItem('mtb3a.identity.pending')!)).toMatchObject({ door: true, next: `/p/${ORG_A}/owed` });
  });

  it('says so when Barmajiyat does not answer, stays, and tries again', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'https://portal.example.test' });
    let up = false;
    stubApi(routes({ 'GET /': () => { if (!up) throw new TypeError('Failed to fetch'); return new Response(''); } }));
    const { user } = renderPortal('/');
    await user.click(await screen.findByRole('button', { name: 'Continue with Barmajiyat' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Can’t reach Barmajiyat right now.');
    expect(assign).not.toHaveBeenCalled();
    up = true;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['a business with other people', { profiles: [{ id: ORG_A, name: 'Studio Rana' }] }],
    ['a billing account', { profiles: [], billingAccounts: [{ id: 'b', name: 'Studio Rana' }] }],
  ])('closing held up by %s says the two ways on from here', async (_, details) => {
    stubApi(routes({ 'POST /v1/me/closure': () => fail(409, 'ACCOUNT_CLOSE_BLOCKED', details) }));
    const { user } = renderPortal('/');
    await user.click(await screen.findByRole('button', { name: 'Close my account' }));
    const closing = await screen.findByRole('dialog', { name: 'Close my account' });
    await user.type(closing.querySelector('input[type=password]')!, 'secret');
    await user.click(closing.querySelector('button[type=submit]')!);
    expect((await within(closing).findByRole('alert')).textContent!.replace(/[\u2068\u2069]/g, '')).toBe('Before you close, hand over Studio Rana: continue with Barmajiyat, or write to info@mtb3a.com.');
  });

  it('opens the records download and closing the account', async () => {
    stubApi(routes());
    const { user } = renderPortal('/');
    await user.click(await screen.findByRole('button', { name: 'Close my account' }));
    const closing = await screen.findByRole('dialog', { name: 'Close my account' });
    await user.click(within(closing).getByRole('button', { name: 'Download my records' }));
    expect(await screen.findByRole('dialog', { name: 'Your data' })).toBeInTheDocument();
  });
});

describe('the way back links the open account', () => {
  it('the same address: one call, then the place the person was', async () => {
    const api = server(() => ok(linked()));
    const { router } = renderPortal(withToken());
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/owed`));
    expect(api.calls.filter((c) => c.url.pathname === '/v1/me/barmajiyat-link').map((c) => c.body)).toEqual([{ idToken: TOKEN }]);
    expect(api.count(SIGN_IN)).toBe(0);
    expect(router.history.location.href).not.toContain(TOKEN);
  });

  it('another address: the account’s password, a wrong one said, then in', async () => {
    const api = server(({ body }) => {
      const { password } = body as { password?: string };
      if (!password) return fail(403, 'RECENT_SIGN_IN_REQUIRED', { reason: 'PASSWORD_NEEDED', barmajiyatEmail: 'other@mail.ps' });
      return password === 'right' ? ok(linked()) : fail(403, 'CURRENT_PASSWORD_WRONG');
    });
    const { user, router } = renderPortal(withToken());
    // Whose Barmajiyat account it is comes first: a colleague may still be signed in there.
    expect(await screen.findByRole('heading', { name: 'Is this your Barmajiyat account?' })).toBeInTheDocument();
    expect(screen.getByText('other@mail.ps')).toBeInTheDocument();
    expect(screen.queryByLabelText('MTB3A password')).toBeNull();
    await itIsMine(user);
    const field = await screen.findByLabelText('MTB3A password');
    noNewAccount();
    await user.type(field, 'wrong');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password');
    await user.type(field, 'right');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/owed`));
    expect(api.count(SIGN_IN)).toBe(0);
    expect(api.calls.filter((c) => c.url.pathname === '/v1/me/barmajiyat-link').at(-1)!.body).toEqual({ idToken: TOKEN, password: 'right', barmajiyatEmail: 'other@mail.ps' });
  });

  it('a colleague’s address on a shared computer: back to the Barmajiyat page, no password asked, nothing linked', async () => {
    const go = vi.spyOn(identityPage, 'goToIdentityPage').mockImplementation(() => {});
    const api = server(() => fail(403, 'RECENT_SIGN_IN_REQUIRED', { reason: 'PASSWORD_NEEDED', barmajiyatEmail: 'colleague@mail.ps' }));
    const { user } = renderPortal(withToken());
    await user.click(await screen.findByRole('button', { name: 'Use another Barmajiyat account' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith({ mode: 'signin', locale: 'en', next: `/p/${ORG_A}/owed`, door: true }));
    expect(api.count(LINK)).toBe(1);
  });

  it('no password they know: recovery is a button beside Link, also with recovery by mail off, where it says whom to write to', async () => {
    server(() => fail(403, 'RECENT_SIGN_IN_REQUIRED', { reason: 'PASSWORD_NEEDED', barmajiyatEmail: 'other@mail.ps' }), doors({ recovery: false }));
    const { user } = renderPortal(withToken());
    await itIsMine(user);
    expect(await screen.findByRole('button', { name: 'Forgot your password?' })).toHaveClass('btn');
  });

  it('a forgotten password signs out and opens recovery', async () => {
    let out = false;
    const api = server(() => fail(403, 'RECENT_SIGN_IN_REQUIRED', { reason: 'PASSWORD_NEEDED', barmajiyatEmail: 'other@mail.ps' }), {
      'GET /v1/me': () => (out ? fail(401, 'UNAUTHENTICATED') : ok(owing())),
      'DELETE /v1/sessions/current': () => { out = true; return new Response(null, { status: 204 }); },
    });
    const { user, router } = renderPortal(withToken());
    await itIsMine(user);
    await user.click(await screen.findByRole('button', { name: 'Forgot your password?' }));
    await waitFor(() => expect(api.count('DELETE /v1/sessions/current')).toBe(1));
    await waitFor(() => expect(router.state.location.pathname).toBe('/recover'));
  });

  it('somebody else’s Barmajiyat account: one sentence, and another one as the way on', async () => {
    const api = server(() => fail(409, 'CONFLICT', { reason: 'IDENTITY_UID_TAKEN' }));
    renderPortal(withToken());
    expect(await screen.findByRole('alert')).toHaveTextContent('This Barmajiyat account is linked to another MTB3A account.');
    expect(screen.getByRole('button', { name: 'Use another Barmajiyat account' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    noNewAccount();
    expect(api.count(LINK)).toBe(1);
  });

  it.each([
    ['another address', () => fail(403, 'RECENT_SIGN_IN_REQUIRED', { reason: 'PASSWORD_NEEDED', barmajiyatEmail: 'other@mail.ps' })],
    ['somebody else’s account', () => fail(409, 'CONFLICT', { reason: 'IDENTITY_UID_TAKEN' })],
  ])('connecting from billing while nothing is compulsory, %s: Back goes where they were', async (_, answer) => {
    stubApi(routes({ 'GET /v1/me': () => ok(linked()), [LINK]: answer }));
    const { user, router } = renderPortal(withToken());
    if (_ === 'another address') await itIsMine(user);
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/owed`));
  });

  it('linked in another tab meanwhile: straight in', async () => {
    stubApi(routes({ 'GET /v1/me': () => ok(linked()), [LINK]: () => fail(409, 'CONFLICT', { reason: 'ACCOUNT_ALREADY_LINKED' }) }));
    const { router } = renderPortal(withToken());
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/owed`));
  });

  it('the server can’t check Barmajiyat: said, and Try again sends the same proof', async () => {
    let up = false;
    const api = server(() => (up ? ok(linked()) : fail(503, 'SERVICE_UNAVAILABLE')));
    const { user, router } = renderPortal(withToken());
    expect(await screen.findByRole('alert')).toHaveTextContent('Can’t reach Barmajiyat right now.');
    up = true;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/owed`));
    expect(api.count(LINK)).toBe(2);
  });

  it.each([
    ['EMAIL_NOT_VERIFIED', 'Verify your email in Barmajiyat first.'],
    ['TOKEN_STALE', 'This sign-in has expired. Start again.'],
  ])('%s is said, and the way on is a new proof', async (reason, text) => {
    server(() => fail(422, 'VALIDATION_FAILED', { reason }));
    renderPortal(withToken());
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByRole('button', { name: 'Continue with Barmajiyat' })).toBeInTheDocument();
  });

  it('cancelled on the Barmajiyat page: back at the door, nothing linked', async () => {
    const api = server(() => ok(linked()));
    renderPortal(back(`#error=cancelled&state=${STATE}`));
    expect(await screen.findByRole('heading', { name: TITLE })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Continue with Barmajiyat' })).toBeInTheDocument();
    expect(api.count(LINK)).toBe(0);
  });

  it('the session ended on the way, another address: links by address and password, never a second account', async () => {
    const api = stubApi(routes({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), [LINK]: () => fail(401, 'UNAUTHENTICATED'), [SIGN_IN]: () => ok({ state: 'needs_link', email: 'other@mail.ps', emailVerified: true, accountExists: false }) }));
    const { user } = renderPortal(withToken());
    expect(await screen.findByText('other@mail.ps')).toBeInTheDocument();
    await itIsMine(user);
    expect(await screen.findByLabelText('MTB3A email')).toHaveValue('');
    noNewAccount();
    expect(api.count('POST /v1/auth/identity/signup')).toBe(0);
  });

  it('the session ended on the way back to an invitation: their account, never the new-account form', async () => {
    const hold = vi.spyOn(newAccountProof, 'holdNewAccountProof');
    stubApi(routes({ ...doors({ barmajiyatSignupOnly: true }), 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), [LINK]: () => fail(401, 'UNAUTHENTICATED'), [SIGN_IN]: () => ok({ state: 'needs_link', email: 'other@mail.ps', emailVerified: true, accountExists: false }) }));
    const { user, router } = renderPortal(withToken({ next: '/firm-invite' }));
    await itIsMine(user);
    expect(await screen.findByLabelText('MTB3A password')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/identity/return');
    expect(hold).not.toHaveBeenCalled();
    noNewAccount();
  });

  it('the session ended and the Barmajiyat address is not verified: said, and back to Barmajiyat with the door kept', async () => {
    const go = vi.spyOn(identityPage, 'goToIdentityPage').mockImplementation(() => undefined);
    stubApi(routes({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), [LINK]: () => fail(401, 'UNAUTHENTICATED'), [SIGN_IN]: () => ok({ state: 'needs_link', email: null, emailVerified: false, accountExists: false }) }));
    const { user } = renderPortal(withToken());
    expect(await screen.findByRole('alert')).toHaveTextContent('Verify your email in Barmajiyat first.');
    expect(screen.queryByLabelText('MTB3A password')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Continue with Barmajiyat' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith(expect.objectContaining({ mode: 'signin', door: true, next: `/p/${ORG_A}/owed` })));
  });
});
