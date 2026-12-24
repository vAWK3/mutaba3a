import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import {
  ORG_A,
  ORG_B,
  emptyProfileRoutes,
  fail,
  locationOf,
  me,
  never,
  ok,
  profile,
  renderPortal,
  stubApi,
  openYouEnd,
} from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { SESSION_CHANNEL } from '../channel';
import { leaving, useLeaving } from '../landingUrl';
import { pageStartsNow } from '../../../test/pageStart';

/** mut-43-auth-states.md §2–§3, one block per state. */

/** While the server opens no self-service door (GET /v1/self-service, MUT-368 D1), sign-in shows none, in either language. */
const BANNED = /sign ?up|create account|forgot|reset password|invite|إنشاء حساب|نسيت|إعادة تعيين|دعوة|اشترك/i;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function signedIn(extra = {}) {
  return stubApi({ 'GET /v1/me': () => ok(me()), ...emptyProfileRoutes(), ...extra });
}

describe('S1 checking session', () => {
  // MUT-207 D4: the boot splash's mark, then the bloom loader in its place; no wordmark text.
  it('shows neither the form nor the shell while /v1/me is pending: the mark first, the loader only after 400 ms', async () => {
    pageStartsNow();
    stubApi({ 'GET /v1/me': never });
    renderPortal('/');
    expect(await screen.findByRole('presentation')).toHaveClass('boot-splash-mark');
    expect(screen.queryByRole('img', { name: 'MTB3A' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    // The bloom loader's status carries its label as text, not as a name (MUT-206 DR14)
    expect(await screen.findByRole('status', {}, { timeout: 1500 })).toHaveTextContent('Checking your session');
    expect(screen.queryByRole('presentation')).toBeNull();
  });
});

describe('S2 boot unreachable', () => {
  it.each([
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 500', () => fail(500, 'INTERNAL')],
  ])('renders the boot card on %s, and Try again recovers', async (_label, failure) => {
    let attempt = 0;
    stubApi({
      'GET /v1/me': () => (++attempt === 1 ? failure() : ok(me())),
      ...emptyProfileRoutes(),
    });
    const { user } = renderPortal('/');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Can't reach MTB3A right now");
    expect(screen.queryByLabelText('Email')).toBeNull();
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
  });
});

describe('S3 sign in', () => {
  it('sends a 401 from /v1/me to /sign-in with next, focused on email, with no signup or reset affordance', async () => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { router, container } = renderPortal('/p/abc/owed');
    const email = await screen.findByLabelText('Email');
    expect(locationOf(router)).toBe('/sign-in?next=%2Fp%2Fabc%2Fowed');
    expect(email).toHaveFocus();
    expect(email).toHaveAttribute('autocomplete', 'username');
    expect(email).toHaveAttribute('dir', 'ltr');
    const password = screen.getByLabelText('Password');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(password).toHaveAttribute('dir', 'ltr');
    expect(container.textContent).not.toMatch(BANNED);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText("Can't sign in? Ask the person who set up your account for a new password.")).toBeInTheDocument();
  });

  it('adds no next when the person was headed to the root', async () => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { router } = renderPortal('/');
    await screen.findByLabelText('Email');
    expect(locationOf(router)).toBe('/sign-in');
  });

  // MUT-2544: a link into the portal from a mail or a page asks to sign in and comes back exactly as it was
  it.each(['/?billing=true&step=subscribe', '/?guide=record-income', `/p/${ORG_A}/owed?view=received`])('after signing in, the person lands on %s', async (link) => {
    let status = 401;
    stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => (status === 200 ? ok(me()) : fail(401, 'UNAUTHENTICATED')),
      'POST /v1/sessions': () => {
        status = 200;
        return ok(me(), 201);
      },
    });
    const { user, router } = renderPortal(link);
    await screen.findByLabelText('Email');
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(router.state.location.search).toEqual({ next: link });
    const visited: string[] = [];
    const unsubscribe = router.subscribe('onBeforeLoad', ({ toLocation }) => visited.push(toLocation.href));
    await submit(user);
    expect(await screen.findByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
    expect(visited[0]).toBe(link);
    unsubscribe();
  });

  it('a browser that still remembers the old mode behaves like any other', async () => {
    localStorage.setItem('mut-mode', 'local');
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { router } = renderPortal('/');
    await screen.findByLabelText('Email');
    expect(locationOf(router)).toBe('/sign-in');
    expect(screen.queryByText(/this device/i)).toBeNull();
  });

  it.each(['/welcome', '/carry-over', '/carry-over/receive'])('%s, an old link, opens the portal', async (old) => {
    signedIn();
    const { router } = renderPortal(old);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
  });

  it('an old link signed out ends on a plain sign-in', async () => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { router } = renderPortal('/welcome');
    await screen.findByLabelText('Email');
    expect(locationOf(router)).toBe('/sign-in');
  });

  it('toggles password visibility with an aria-pressed button', async () => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { user } = renderPortal('/sign-in');
    const toggle = await screen.findByRole('button', { name: 'Show' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('redirects to next when a session already exists', async () => {
    signedIn();
    const { router } = renderPortal(`/sign-in?next=${encodeURIComponent(`/p/${ORG_A}/owed`)}`);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/owed`));
  });
});

describe('S3b no account (MUT-188)', () => {
  const OFFER = 'https://landing.test/hosted';

  it('offers one outward link to the public offer page and nothing else, in the same tab', async () => {
    vi.stubGlobal('__HOSTED_OFFER_URL__', OFFER);
    const { container } = await onSignIn();
    const link = screen.getByRole('link', { name: 'Request one' });
    expect(link).toHaveAttribute('href', OFFER);
    expect(link).not.toHaveAttribute('target');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByText('No account?')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(BANNED);
  });

  it('reads the same in Arabic, right to left', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    vi.stubGlobal('__HOSTED_OFFER_URL__', OFFER);
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { container } = renderPortal('/sign-in');
    await screen.findByLabelText('البريد الإلكتروني');
    expect(screen.getByRole('link', { name: 'اطلب حسابًا' })).toHaveAttribute('href', OFFER);
    expect(screen.getByText('ليس لديك حساب؟')).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    expect(container.textContent).not.toMatch(BANNED);
  });
});

async function onSignIn(responses: Record<string, Parameters<typeof stubApi>[0][string]> = {}, path = '/sign-in') {
  const api = stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), ...emptyProfileRoutes(), ...responses });
  const portal = renderPortal(path);
  await screen.findByLabelText('Email');
  return { ...portal, api };
}

describe('S4 missing input', () => {
  it('sends nothing and marks both fields', async () => {
    const { user, api } = await onSignIn();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your email.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveFocus();
    expect(api.count('POST /v1/sessions')).toBe(0);
  });

  it('flags a malformed email', async () => {
    const { user, api } = await onSignIn();
    await user.type(screen.getByLabelText('Email'), 'nour-at-firm');
    await user.type(screen.getByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter an email address, like name@firm.ps.')).toBeInTheDocument();
    expect(api.count('POST /v1/sessions')).toBe(0);
  });
});

async function submit(user: ReturnType<typeof renderPortal>['user']) {
  await user.type(screen.getByLabelText('Email'), 'nour@firm.ps');
  await user.type(screen.getByLabelText('Password'), 'correct horse');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('S5 signing in', () => {
  it('disables the button and freezes the fields while the request is in flight', async () => {
    const { user, api } = await onSignIn({ 'POST /v1/sessions': never });
    await submit(user);
    const button = await screen.findByRole('button', { name: /Signing in/ });
    expect(button).toBeDisabled();
    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Password')).toHaveAttribute('readonly');
    await user.click(button);
    expect(api.count('POST /v1/sessions')).toBe(1);
  });
});

describe('S6 did not match', () => {
  it('shows one banner, clears and focuses the password, keeps the email', async () => {
    const { user } = await onSignIn({ 'POST /v1/sessions': () => fail(401, 'INVALID_CREDENTIALS') });
    await submit(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "That email and password don't match.",
    );
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveFocus();
    expect(screen.getByLabelText('Email')).toHaveValue('nour@firm.ps');
  });
});

describe('S7 too many attempts', () => {
  it('reads Retry-After and pluralises the minutes', async () => {
    const { user } = await onSignIn({
      'POST /v1/sessions': () => fail(429, 'RATE_LIMITED', { retryAfterSeconds: 150 }, { 'Retry-After': '150' }),
    });
    await submit(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 3 minutes.');
  });

  it('uses the Arabic few form', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    const api = stubApi({
      'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
      'POST /v1/sessions': () => fail(429, 'RATE_LIMITED', null, { 'Retry-After': '150' }),
    });
    const { user } = renderPortal('/sign-in');
    await user.type(await screen.findByLabelText('البريد الإلكتروني'), 'nour@firm.ps');
    await user.type(screen.getByLabelText('كلمة المرور'), 'x');
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('حاول مجدداً بعد 3 دقائق.');
    expect(api.count('POST /v1/sessions')).toBe(1);
  });
});

describe('S8 cannot reach (sign-in)', () => {
  it.each([
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 500', () => fail(500, 'INTERNAL')],
    ['a 403', () => fail(403, 'CROSS_SITE_REQUEST')],
  ])('keeps the values on %s', async (_label, failure) => {
    const { user } = await onSignIn({ 'POST /v1/sessions': failure });
    await submit(user);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach MTB3A. Check your connection and try again.");
    expect(screen.getByLabelText('Email')).toHaveValue('nour@firm.ps');
    expect(screen.getByLabelText('Password')).toHaveValue('correct horse');
  });
});

describe('S9/S10 arrival notes', () => {
  it('reason=expired notes it and returns to next after sign-in', async () => {
    const target = `/p/${ORG_A}/owed`;
    const { user, router } = await onSignIn({ 'POST /v1/sessions': () => ok(me(), 201) }, `/sign-in?next=${encodeURIComponent(target)}&reason=expired`);
    expect(screen.getByRole('note')).toHaveTextContent("You've been signed out. Sign in again to continue.");
    await submit(user);
    await waitFor(() => expect(locationOf(router)).toBe(target));
  });

  it('reason=signed_out notes it and drops next', async () => {
    const { user, router } = await onSignIn(
      { 'POST /v1/sessions': () => ok(me(), 201) },
      `/sign-in?next=${encodeURIComponent(`/p/${ORG_A}/owed`)}&reason=signed_out`,
    );
    expect(screen.getByRole('note')).toHaveTextContent("You've signed out.");
    await submit(user);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
  });
});

describe('S11 no profiles', () => {
  // MUT-183 (R7): the copy changes and New profile is added; no nav and Sign out stay.
  it('offers New profile and Sign out', async () => {
    stubApi({ 'GET /v1/me': () => ok(me([])) });
    const { user, router } = renderPortal('/');
    expect(await screen.findByText("You don't have a profile yet")).toBeInTheDocument();
    expect(screen.getByText('Create one to start recording income and expenses.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '+ New profile' }));
    expect(await screen.findByRole('dialog', { name: 'New profile' })).toBeInTheDocument();
    expect(locationOf(router)).toBe('/?newProfile=true');
  });
});

describe('S12 profile unavailable', () => {
  it('EM2: with no profiles left, offers New profile instead of asking an operator (MUT-183)', async () => {
    stubApi({ 'GET /v1/me': () => ok(me([])) });
    const { user } = renderPortal(`/p/${ORG_B}`);
    expect(await screen.findByText("You don't have a profile yet")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ New profile' }));
    expect(await screen.findByRole('dialog', { name: 'New profile' })).toBeInTheDocument();
  });

  it('offers the first remaining profile for an unknown id', async () => {
    signedIn();
    const { user, router } = renderPortal(`/p/${ORG_B}`);
    expect(await screen.findByText("This profile isn't available")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Go to Haddad & Partners' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
  });

  it('turns a 404 into the removed-from-team screen when /v1/me no longer lists the open profile (BAR-69)', async () => {
    let meCalls = 0;
    stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => ok(++meCalls === 1 ? me() : me([profile({ id: ORG_B, name: 'Other firm' })])),
      'GET /v1/receivables': () => fail(404, 'NOT_FOUND'),
    });
    renderPortal(`/p/${ORG_A}/owed`);
    // BAR-69: a profile that was open and drops out of /v1/me shows the removed-from-team screen (not S12).
    expect(await screen.findByText(/no longer on/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch profile' })).toBeInTheDocument();
  });

  it('keeps an ordinary not-found when the profile is still listed', async () => {
    signedIn({ 'GET /v1/receivables': () => fail(404, 'NOT_FOUND') });
    renderPortal(`/p/${ORG_A}/owed`);
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach MTB3A right now");
    expect(screen.queryByText("This profile isn't available")).toBeNull();
  });
});

describe('S13 / E2 sign out', () => {
  it('keeps the person in place with a toast when DELETE fails', async () => {
    signedIn({ 'DELETE /v1/sessions/current': () => Promise.reject(new TypeError('offline')) });
    const { user, router } = renderPortal(`/p/${ORG_A}`);
    await openYouEnd(user);
    await user.click(screen.getByRole('button', { name: /^Sign out/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't sign out. Check your connection and try again.");
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/settings/end`);
  });

  it('clears the cache, broadcasts and lands on the signed-out note', async () => {
    const received: unknown[] = [];
    const listener = new BroadcastChannel(SESSION_CHANNEL);
    listener.onmessage = (event) => received.push(event.data);
    let meStatus = 200;
    stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => (meStatus === 200 ? ok(me()) : fail(401, 'UNAUTHENTICATED')),
      'DELETE /v1/sessions/current': () => {
        meStatus = 401;
        return new Response(null, { status: 204 });
      },
    });
    const { user, router, queryClient } = renderPortal(`/p/${ORG_A}`);
    await openYouEnd(user);
    await user.click(screen.getByRole('button', { name: /^Sign out/ }));
    expect(await screen.findByText("You've signed out.")).toBeInTheDocument();
    expect(locationOf(router)).toBe('/sign-in?reason=signed_out');
    expect(queryClient.getQueryCache().findAll({ queryKey: ['p'], predicate: (query) => query.state.data !== undefined })).toHaveLength(0);
    await waitFor(() => expect(received).toEqual(['signed_out']));
    // This tab hears its own announcement too; the sign-in form must survive it (not fall back to the session check).
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    listener.close();
  });
});

// MUT-2548: a build that names the website (`__HOSTED_OFFER_URL__`) ends a sign-out there.
describe('S13 / E2 sign out, to the website', () => {
  let leave: MockInstance<(url: string) => void>;
  beforeEach(() => {
    vi.stubGlobal('__HOSTED_OFFER_URL__', 'https://landing.test/hosted');
    leave = vi.spyOn(leaving, 'replace').mockImplementation(() => {});
  });
  afterEach(() => useLeaving.setState({ leaving: false }));

  function signsOut() {
    let gone = false;
    return stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => (gone ? fail(401, 'UNAUTHENTICATED') : ok(me())),
      'DELETE /v1/sessions/current': () => {
        gone = true;
        return new Response(null, { status: 204 });
      },
    });
  }

  it.each([
    ['ar', 'https://landing.test/'],
    ['en', 'https://landing.test/en/'],
    ['he', 'https://landing.test/he/'],
  ])('in %s, leaves for %s with nothing of the account on screen or in memory', async (language, home) => {
    vi.stubEnv('VITE_HEBREW_UI', 'true');
    localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
    signsOut();
    const { user, queryClient, container } = renderPortal(`/p/${ORG_A}/settings/end`);
    await user.click(await screen.findByRole('button', { name: /^(Sign out|تسجيل الخروج|יציאה|התנתקות)/ }));
    await waitFor(() => expect(leave).toHaveBeenCalledExactlyOnceWith(home));
    expect(container.textContent).not.toContain('Nour Haddad');
    expect(queryClient.getQueryCache().getAll().filter((query) => query.state.data !== undefined)).toEqual([]);
    vi.unstubAllEnvs();
  });

  it('stays, signed in, when DELETE fails', async () => {
    signedIn({ 'DELETE /v1/sessions/current': () => Promise.reject(new TypeError('offline')) });
    const { user, router } = renderPortal(`/p/${ORG_A}/settings/end`);
    await user.click(await screen.findByRole('button', { name: /^Sign out/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't sign out. Check your connection and try again.");
    expect(leave).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/settings/end`);
  });

  it('another tab ends the same way', async () => {
    signedIn();
    renderPortal(`/p/${ORG_A}`);
    await screen.findByRole('navigation', { name: 'Sections' });
    const other = new BroadcastChannel(SESSION_CHANNEL);
    other.postMessage('signed_out');
    await waitFor(() => expect(leave).toHaveBeenCalledExactlyOnceWith('https://landing.test/en/'));
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
    other.close();
  });

  it('an expired session is not a sign-out: it asks to sign in again and return', async () => {
    let expired = false;
    stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => (expired ? fail(401, 'SESSION_EXPIRED') : ok(me())),
      'GET /v1/receivables': () => (expired ? fail(401, 'SESSION_EXPIRED') : ok({ items: [], nextCursor: null })),
    });
    const { router, queryClient } = renderPortal(`/p/${ORG_A}/owed`);
    await screen.findByText('Nothing is owed on this profile right now');
    expired = true;
    await act(() => queryClient.invalidateQueries({ queryKey: ['p'] }));
    expect(await screen.findByText("You've been signed out. Sign in again to continue.")).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ next: `/p/${ORG_A}/owed`, reason: 'expired' });
    expect(leave).not.toHaveBeenCalled();
  });
});

describe('E1 session ends mid-use', () => {
  it('clears the cache before the sign-in route renders, and keeps next', async () => {
    let fail401 = false;
    stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => (fail401 ? fail(401, 'SESSION_EXPIRED') : ok(me())),
      'GET /v1/receivables': () => (fail401 ? fail(401, 'SESSION_EXPIRED') : ok({ items: [], nextCursor: null })),
    });
    const { router, queryClient } = renderPortal(`/p/${ORG_A}/owed`);
    await screen.findByText('Nothing is owed on this profile right now');
    fail401 = true;
    const seenOnSignIn: number[] = [];
    const unsubscribe = router.subscribe('onResolved', () => {
      if (router.state.location.pathname === '/sign-in') seenOnSignIn.push(queryClient.getQueryCache().getAll().filter((q) => q.state.data !== undefined && q.queryKey[0] === 'p').length);
    });
    await act(() => queryClient.invalidateQueries({ queryKey: ['p'] }));
    expect(await screen.findByText("You've been signed out. Sign in again to continue.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(router.state.location.search).toEqual({ next: `/p/${ORG_A}/owed`, reason: 'expired' });
    expect(seenOnSignIn.every((n) => n === 0)).toBe(true);
    unsubscribe();
  });
});

describe('E3 signed out in another tab', () => {
  it('clears and navigates on a signed_out broadcast', async () => {
    let revoked = false;
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => (revoked ? fail(401, 'SESSION_EXPIRED') : ok(me())) });
    const { router } = renderPortal(`/p/${ORG_A}`);
    await screen.findByRole('navigation', { name: 'Sections' });
    revoked = true; // the other tab's DELETE revoked the shared cookie's session
    const other = new BroadcastChannel(SESSION_CHANNEL);
    other.postMessage('signed_out');
    expect(await screen.findByText("You've signed out.")).toBeInTheDocument();
    expect(locationOf(router)).toBe('/sign-in?reason=signed_out');
    other.close();
  });
});

describe('E3 on the sign-in page', () => {
  it('leaves the form alone when a signed_out announcement arrives (the signing-out tab hears its own)', async () => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { user } = renderPortal('/sign-in?reason=signed_out');
    await screen.findByLabelText('Email');
    const announcer = new BroadcastChannel(SESSION_CHANNEL);
    announcer.postMessage('signed_out');
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Any re-render after the announcement (here a language switch) must still find a settled session check.
    await user.click(screen.getByRole('radio', { name: 'العربية' }));
    expect(await screen.findByLabelText('البريد الإلكتروني', {}, { timeout: 1500 })).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    announcer.close();
  });
});

describe('MUT-111 /capture web fallback', () => {
  it('signed-out: redirected to /sign-in with next, same as any other authed route', async () => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { router } = renderPortal('/capture');
    await screen.findByLabelText('Email');
    expect(locationOf(router)).toBe('/sign-in?next=%2Fcapture');
  });

  it('signed-in with a profile: that profile\'s expenses page, with the new-expense drawer open (MUT-2552)', async () => {
    stubApi({
      'GET /v1/me': () => ok(me()),
      ...emptyProfileRoutes(),
      'GET /v1/expense-categories': () => ok({ items: [] }),
      'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
    });
    const { router } = renderPortal('/capture');
    expect(await screen.findByRole('dialog', { name: 'Record expense' })).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?newExpense=true`);
  });

  it('signed-in with no profiles: offers New profile and Sign out, same as S11, not a crash or 404', async () => {
    stubApi({ 'GET /v1/me': () => ok(me([])) });
    const { user } = renderPortal('/capture');
    expect(await screen.findByText("You don't have a profile yet")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ New profile' }));
    expect(await screen.findByRole('dialog', { name: 'New profile' })).toBeInTheDocument();
  });
});

describe('MUT-2552: addresses the mails link to with no profile in them', () => {
  it.each([
    ['/plans', 'billing=true'],
    ['/expenses/receipts', 'emailReceipts=true'],
  ])('%s signed in opens its drawer on the person\'s profile', async (path, key) => {
    stubApi({ 'GET /v1/me': () => ok(me()), ...emptyProfileRoutes() });
    const { router } = renderPortal(path);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}?${key}`));
  });

  it.each(['/plans', '/expenses/receipts'])('%s signed out asks to sign in and comes back', async (path) => {
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
    const { router } = renderPortal(path);
    await screen.findByLabelText('Email');
    expect(locationOf(router)).toBe(`/sign-in?next=${encodeURIComponent(path)}`);
  });

  it('an accountant keeps the drawer the mail named, rather than landing on the desk', async () => {
    const accountant = me();
    stubApi({ 'GET /v1/me': () => ok({ ...accountant, user: { ...accountant.user, role: 'accountant' } }), ...emptyProfileRoutes() });
    const { router } = renderPortal('/plans');
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}?billing=true`));
  });

  it('a quote-accepted mail already sent (?open=) opens the quote itself', async () => {
    stubApi({ 'GET /v1/me': () => ok(me()), ...emptyProfileRoutes() });
    const { router } = renderPortal(`/p/${ORG_A}/documents?open=doc-1`);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/documents/issued/doc-1`));
  });

  it('a security alert\'s /recover opens Change password for someone signed in', async () => {
    stubApi({ 'GET /v1/me': () => ok(me()), ...emptyProfileRoutes() });
    const { router } = renderPortal('/recover');
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}?changePassword=true`));
  });
});

describe('E4 account locale', () => {
  it('applies the account locale after /v1/me when the browser has no stored choice', async () => {
    localStorage.clear();
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
    stubApi({ 'GET /v1/me': () => ok(me([profile()], 'ar')), ...emptyProfileRoutes() });
    renderPortal(`/p/${ORG_A}`);
    expect(await screen.findByRole('navigation', { name: 'الأقسام' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });
});
