import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, never, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { setMode } from '../../../session/mode';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { SESSION_CHANNEL, SIGNED_OUT } from '../../../session/channel';

/** `/setup` (MUT-236), mut-236-setup-page-tests.md "Component", one block per state. */

const TOKEN = 'k'.repeat(43);
const EMAIL = 'nour@firm.ps';
const PASSWORD = 'a long enough passphrase';
const CHECK = 'POST /v1/account-setup/check';
const REDEEM = 'POST /v1/account-setup';
const SIGN_IN = 'POST /v1/sessions';
/** While the server opens no self-service door (GET /v1/self-service, MUT-368 D1), these pages show none, in either language. */
const BANNED = /sign ?up|create account|forgot|reset password|invite|إنشاء حساب|نسيت|إعادة تعيين|دعوة|اشترك/i;

const TERMS_VERSION = '2026-10-19';
const TERMS_URL = 'https://mutaba3a.example/terms';
const valid = (overrides: { locale?: 'en' | 'ar'; purpose?: 'SETUP' | 'RESET' | 'SIGNUP' } = {}) => () =>
  ok({
    state: 'valid',
    email: EMAIL,
    locale: overrides.locale ?? 'en',
    purpose: overrides.purpose ?? 'SETUP',
    expiresAt: '2026-10-19T09:00:00.000Z',
    termsVersion: TERMS_VERSION,
  });
const unusable = (state: string) => () => fail(410, 'SETUP_LINK_UNUSABLE', { state });

function routes(extra: Record<string, Handler> = {}): Record<string, Handler> {
  return {
    ...emptyProfileRoutes(),
    'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
    [CHECK]: valid(),
    [REDEEM]: () => ok({ email: EMAIL }),
    [SIGN_IN]: () => ok(me()),
    ...extra,
  };
}

const chooseEnglish = () => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');

async function openForm(extra: Record<string, Handler> = {}) {
  const api = stubApi(routes(extra));
  const view = renderPortal(`/setup#${TOKEN}`);
  const password = await screen.findByLabelText('New password');
  return { ...view, api, password };
}

/** MUT-324: saving needs the terms ticked; every save below agrees unless a test says otherwise. */
async function save(user: ReturnType<typeof renderPortal>['user'], password: HTMLElement, value = PASSWORD, agree = true) {
  await user.clear(password);
  await user.type(password, value);
  const terms = screen.getByRole('checkbox', { name: /terms of service/ });
  if (agree && !(terms as HTMLInputElement).checked) await user.click(terms);
  await user.click(screen.getByRole('button', { name: 'Save and sign in' }));
}

const redeems = (api: { calls: Array<{ method: string; url: URL; body: unknown }> }) => api.calls.filter((c) => `${c.method} ${c.url.pathname}` === REDEEM);

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a valid link', () => {
  it('checks the token from the fragment, strips the fragment, and opens the form in the account language', async () => {
    const { api, router } = await openForm();
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === CHECK)?.body).toEqual({ token: TOKEN });
    expect(locationOf(router)).toBe('/setup');
    expect(router.history.location.href).not.toContain('#');
    expect(screen.getByRole('heading', { level: 1, name: 'Set your password' })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('lang', 'en');
  });

  it('opens in Arabic, right to left, for an Arabic account', async () => {
    stubApi(routes({ [CHECK]: valid({ locale: 'ar' }) }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'اختر كلمة المرور' })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
  });

  it('keeps a language chosen in this browser over the account locale (MUT-209)', async () => {
    chooseEnglish();
    stubApi(routes({ [CHECK]: valid({ locale: 'ar' }) }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Set your password' })).toBeInTheDocument();
  });

  it('words a reset link as a new password that signs the account out elsewhere', async () => {
    await openForm({ [CHECK]: valid({ purpose: 'RESET' }) });
    expect(screen.getByRole('heading', { level: 1, name: 'Choose a new password' })).toBeInTheDocument();
    expect(screen.getByText(/signs you out everywhere else/)).toBeInTheDocument();
  });

  it('hands password managers a visible read-only username and a new-password field, with the rule shown (D2)', async () => {
    const { container, password } = await openForm();
    const account = screen.getByLabelText('Account');
    expect(account).toHaveValue(EMAIL);
    expect(account).toHaveAttribute('autocomplete', 'username');
    expect(account).toHaveAttribute('readonly');
    expect(container.querySelectorAll('input[autocomplete="username"]')).toHaveLength(1);
    expect(password).toHaveAttribute('autocomplete', 'new-password');
    expect(password).toHaveAttribute('dir', 'ltr');
    expect(password).toHaveFocus();
    expect(password).toHaveAccessibleDescription('Use 12 to 128 characters.');
  });

  it('never re-checks the link when the window regains focus (eng review A1)', async () => {
    const { api } = await openForm();
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await act(async () => {});
    expect(api.count(CHECK)).toBe(1);
  });
});

describe('the password rule', () => {
  it('says a common password is too common (422 PASSWORD_COMMON), under the field (MUT-2244)', async () => {
    chooseEnglish();
    const { user, password } = await openForm({ [REDEEM]: () => fail(422, 'VALIDATION_FAILED', { reason: 'PASSWORD_COMMON', fields: ['password'], issues: [] }) });
    await save(user, password, 'Password1234');
    expect(await screen.findByText('Choose a less common password.')).toBeInTheDocument();
    expect(screen.queryByText('Use at least 12 characters.')).toBeNull();
  });

  it('refuses a short or a long password inline and sends nothing', async () => {
    const { api, user, password } = await openForm();
    await save(user, password, 'a'.repeat(11));
    expect(screen.getByText('Use at least 12 characters.')).toBeInTheDocument();
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveFocus();
    await save(user, password, 'a'.repeat(129));
    expect(screen.getByText('Use 128 characters or fewer.')).toBeInTheDocument();
    expect(api.count(REDEEM)).toBe(0);
  });
});

describe('saving', () => {
  it('sets the password, signs in with it, and lands on Home', async () => {
    const { api, user, password, router } = await openForm();
    await save(user, password);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === REDEEM)?.body).toEqual({
      token: TOKEN,
      password: PASSWORD,
      acceptedTermsVersion: TERMS_VERSION,
      termsLocale: 'en',
      // MUT-354: the release that showed the page; tests define no __APP_VERSION__
      clientRelease: 'web-v0.0.0',
    });
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === SIGN_IN)?.body).toEqual({ email: EMAIL, password: PASSWORD });
  });

  it('holds the button while saving, so a second click sends nothing', async () => {
    const { api, user, password } = await openForm({ [REDEEM]: never });
    await save(user, password);
    const button = screen.getByRole('button', { name: 'Saving…' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await user.click(button);
    expect(api.count(REDEEM)).toBe(1);
  });

  it('says the link expired when it ran out while the form was open, and drops the form', async () => {
    const { user, password } = await openForm({ [REDEEM]: unusable('expired') });
    await save(user, password);
    expect(await screen.findByRole('heading', { level: 1, name: 'This link has expired' })).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).toBeNull();
  });

  it('shows a plain "used" on a first attempt, without trying to sign in', async () => {
    const { api, user, password } = await openForm({ [REDEEM]: unusable('used') });
    await save(user, password);
    expect(await screen.findByRole('heading', { level: 1, name: 'This link has been used' })).toBeInTheDocument();
    expect(api.count(SIGN_IN)).toBe(0);
  });

  it('after a lost answer, a "used" retry signs in with the typed password (TD-149, D3)', async () => {
    let attempt = 0;
    const { api, user, password, router } = await openForm({
      [REDEEM]: () => (++attempt === 1 ? Promise.reject(new TypeError('Failed to fetch')) : unusable('used')()),
    });
    await save(user, password);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach MTB3A");
    expect(screen.getByLabelText('New password')).toHaveValue(PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Save and sign in' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === SIGN_IN)?.body).toEqual({ email: EMAIL, password: PASSWORD });
  });

  it('after a lost answer, if that sign-in fails it says the password is probably saved, never "ask for a new link"', async () => {
    let attempt = 0;
    const { user, password } = await openForm({
      [REDEEM]: () => (++attempt === 1 ? fail(504, 'UNKNOWN') : unusable('used')()),
      [SIGN_IN]: () => fail(401, 'INVALID_CREDENTIALS'),
    });
    await save(user, password);
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Save and sign in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Your password is probably saved' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByText(/new link/)).toBeNull();
  });

  it('says a rate limit in minutes and keeps the form', async () => {
    const { user, password } = await openForm({ [REDEEM]: () => fail(429, 'RATE_LIMITED', { retryAfterSeconds: 120 }) });
    await save(user, password);
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 2 minutes.');
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
  });

  it('when the password is set but the sign-in fails, says so and links to sign-in', async () => {
    const { user, password } = await openForm({ [SIGN_IN]: () => fail(429, 'RATE_LIMITED') });
    await save(user, password);
    expect(await screen.findByRole('heading', { level: 1, name: 'Your password is saved' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/sign-in');
  });
});

describe('a link for an account with two-step sign-in (MUT-710 D11)', () => {
  const CHALLENGE = { challengeToken: 'c'.repeat(43), method: 'totp', expiresAt: '2026-11-24T10:10:00.000Z' };
  const twoStep = () => () =>
    ok({ state: 'valid', email: EMAIL, locale: 'en', purpose: 'RESET', expiresAt: '2026-10-19T09:00:00.000Z', termsVersion: TERMS_VERSION, twoFactor: { method: 'totp' } });

  it('after the link’s step, the sign-in’s own second step leads on to Home, and the used link is never asked again', async () => {
    let session = false;
    const { api, user, password, router } = await openForm({
      [CHECK]: twoStep(),
      'POST /v1/account-setup/two-factor': () => ok(CHALLENGE, 201),
      [SIGN_IN]: () => fail(403, 'TWO_FACTOR_REQUIRED', CHALLENGE),
      'POST /v1/sessions/two-factor': () => {
        session = true;
        return ok(me(), 201);
      },
      'GET /v1/me': () => (session ? ok(me()) : fail(401, 'UNAUTHENTICATED')),
    });
    await user.type(await screen.findByLabelText('Code'), '123456');
    await save(user, password);
    await screen.findByRole('heading', { level: 1, name: 'Two-step sign-in' });
    await user.type(screen.getByLabelText('Code'), '654321');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
    expect(api.count('POST /v1/account-setup/two-factor')).toBe(1);
  });
});

describe('the terms (MUT-324)', () => {
  it('refuses to save until the terms are ticked, says why, and sends nothing', async () => {
    const { api, user, password } = await openForm();
    await save(user, password, PASSWORD, false);
    expect(await screen.findByText('Tick to agree to the terms before you continue.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /terms of service/ })).toHaveFocus();
    expect(redeems(api)).toHaveLength(0);
  });

  it('on an Arabic page, links the Arabic text and records Arabic', async () => {
    vi.stubGlobal('__TERMS_URL__', TERMS_URL);
    const api = stubApi(routes({ [CHECK]: valid({ locale: 'ar' }) }));
    const { user } = renderPortal(`/setup#${TOKEN}`);
    const password = await screen.findByLabelText('كلمة المرور الجديدة');
    expect(screen.getByRole('link', { name: 'شروط الخدمة' })).toHaveAttribute('href', `${TERMS_URL}/${TERMS_VERSION}?lang=ar`);
    await user.type(password, PASSWORD);
    await user.click(screen.getByRole('checkbox', { name: /شروط الخدمة/ }));
    await user.click(screen.getByRole('button', { name: 'احفظ وسجّل الدخول' }));
    await waitFor(() => expect(redeems(api)).toHaveLength(1));
    expect(redeems(api)[0]?.body).toEqual({ token: TOKEN, password: PASSWORD, acceptedTermsVersion: TERMS_VERSION, termsLocale: 'ar', clientRelease: 'web-v0.0.0' });
  });

  it('links the exact version being accepted, in the language recorded, in a new tab', async () => {
    vi.stubGlobal('__TERMS_URL__', TERMS_URL);
    await openForm();
    const link = screen.getByRole('link', { name: 'terms of service' });
    expect(link).toHaveAttribute('href', `${TERMS_URL}/${TERMS_VERSION}?lang=en`);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('when the terms changed while the page was open, asks to read the new version and tick again', async () => {
    vi.stubGlobal('__TERMS_URL__', TERMS_URL);
    const { api, user, password } = await openForm({ [REDEEM]: () => fail(409, 'TERMS_VERSION_STALE', { current: '2027-01-01' }) });
    await save(user, password);
    expect(await screen.findByText(/The terms changed while this page was open/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /terms of service/ })).not.toBeChecked();
    expect(screen.getByRole('link', { name: 'terms of service' })).toHaveAttribute('href', `${TERMS_URL}/2027-01-01?lang=en`);
    expect(screen.queryByText('Use 12 to 128 characters.', { selector: '.hp-field-error' })).not.toBeInTheDocument();
    await save(user, password);
    await waitFor(() => expect(redeems(api)).toHaveLength(2));
    expect((redeems(api)[1]?.body as { acceptedTermsVersion: string }).acceptedTermsVersion).toBe('2027-01-01');
  });

  it('when the server says the terms changed but not to what, asks the link again for the version, so the retry is not stale', async () => {
    vi.stubGlobal('__TERMS_URL__', TERMS_URL);
    let checks = 0;
    const { api, user, password } = await openForm({
      [CHECK]: () => ok({ state: 'valid', email: EMAIL, locale: 'en', purpose: 'SETUP', expiresAt: '2026-10-19T09:00:00.000Z', termsVersion: ++checks === 1 ? TERMS_VERSION : '2027-01-01' }),
      [REDEEM]: (call) =>
        (call.body as { acceptedTermsVersion: string }).acceptedTermsVersion === '2027-01-01' ? ok({ email: EMAIL }) : fail(409, 'TERMS_VERSION_STALE'),
    });
    await save(user, password);
    expect(await screen.findByText(/The terms changed while this page was open/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('link', { name: 'terms of service' })).toHaveAttribute('href', `${TERMS_URL}/2027-01-01?lang=en`));
    await save(user, password);
    await waitFor(() => expect(redeems(api)).toHaveLength(2));
    expect((redeems(api)[1]?.body as { acceptedTermsVersion: string }).acceptedTermsVersion).toBe('2027-01-01');
  });

  it('switching the page language clears the tick, so agreeing follows a read in the language recorded (review pass 2)', async () => {
    const { api, user, password } = await openForm();
    await user.type(password, PASSWORD);
    await user.click(screen.getByRole('checkbox', { name: /terms of service/ }));
    await user.click(screen.getByRole('radio', { name: 'العربية' }));
    const terms = await screen.findByRole('checkbox', { name: /شروط الخدمة/ });
    expect(terms).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'احفظ وسجّل الدخول' }));
    expect(await screen.findByText('ضع علامة للموافقة على الشروط قبل المتابعة.')).toBeInTheDocument();
    expect(redeems(api)).toHaveLength(0);
  });

  it('when the terms changed but neither the answer nor the link can say to what, a dead link says so (review pass 2)', async () => {
    let checks = 0;
    const { user, password } = await openForm({
      [CHECK]: () => (++checks === 1 ? valid()() : ok({ state: 'expired' })),
      [REDEEM]: () => fail(409, 'TERMS_VERSION_STALE'),
    });
    await save(user, password);
    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeInTheDocument();
  });

  it('…and an unreachable re-check says the connection failed instead of resending the stale version silently (review pass 2)', async () => {
    let checks = 0;
    const { api, user, password } = await openForm({
      [CHECK]: () => (++checks === 1 ? valid()() : fail(503, 'INTERNAL')),
      [REDEEM]: () => fail(409, 'TERMS_VERSION_STALE'),
    });
    await save(user, password);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach MTB3A");
    expect(screen.getByRole('checkbox', { name: /terms of service/ })).not.toBeChecked();
    expect(redeems(api)).toHaveLength(1);
  });
});

describe('a link that cannot be used', () => {
  const CASES = [
    ['expired', 'This link has expired'],
    ['used', 'This link has been used'],
    ['superseded', 'A newer link replaced this one'],
    ['invalid', "This link doesn't work"],
  ] as const;

  for (const [state, heading] of CASES) {
    it(`says "${heading}" for a ${state} link, with no form`, async () => {
      chooseEnglish();
      const api = stubApi(routes({ [CHECK]: () => ok({ state }) }));
      const { container } = renderPortal(`/setup#${TOKEN}`);
      expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
      expect(screen.queryByLabelText('New password')).toBeNull();
      expect(container.querySelector('input')).toBeNull();
      expect(container.textContent).not.toMatch(BANNED);
      expect(api.count(REDEEM)).toBe(0);
      if (state === 'used') expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/sign-in');
    });
  }

  it('says each in Arabic too', async () => {
    stubApi(routes({ [CHECK]: () => ok({ state: 'expired' }) }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'انتهت صلاحية هذا الرابط' })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
  });

  it('treats a malformed token (422) as a link that does not work', async () => {
    chooseEnglish();
    stubApi(routes({ [CHECK]: () => fail(422, 'VALIDATION_FAILED') }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: "This link doesn't work" })).toBeInTheDocument();
  });

  it('says the link is incomplete when the fragment is missing, and asks the server nothing', async () => {
    chooseEnglish();
    const api = stubApi(routes());
    renderPortal('/setup');
    expect(await screen.findByRole('heading', { level: 1, name: 'This link is incomplete' })).toBeInTheDocument();
    expect(api.count(CHECK)).toBe(0);
  });
});

describe('a second link pasted into the same tab', () => {
  it('checks the new token, although only the fragment changed', async () => {
    chooseEnglish();
    const fresh = 'n'.repeat(43);
    const api = stubApi(routes({ [CHECK]: ({ body }) => ((body as { token: string }).token === fresh ? valid()() : ok({ state: 'expired' })) }));
    const { router } = renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'This link has expired' })).toBeInTheDocument();
    await act(() => router.navigate({ to: '/setup', hash: fresh }));
    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
    expect(api.calls.filter((c) => `${c.method} ${c.url.pathname}` === CHECK).map((c) => (c.body as { token: string }).token)).toEqual([TOKEN, fresh]);
    await waitFor(() => expect(locationOf(router)).toBe('/setup'));
  });
});

describe('when the check does not get through', () => {
  it('offers Try again when the server is unreachable, and the retry shows the form', async () => {
    chooseEnglish();
    let attempt = 0;
    stubApi(routes({ [CHECK]: () => (++attempt === 1 ? Promise.reject(new TypeError('Failed to fetch')) : valid()()) }));
    const { user } = renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByText("Couldn't reach MTB3A. Check your connection and try again.")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
  });

  it('says a rate limit in minutes', async () => {
    chooseEnglish();
    stubApi(routes({ [CHECK]: () => fail(429, 'RATE_LIMITED', { retryAfterSeconds: 60 }) }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByText('Too many attempts from this network. Try again in 1 minute.')).toBeInTheDocument();
  });
});

describe('another tab signing out', () => {
  it('leaves /setup where it is', async () => {
    const { router } = await openForm();
    const other = new BroadcastChannel(SESSION_CHANNEL);
    other.postMessage(SIGNED_OUT);
    other.close();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(locationOf(router)).toBe('/setup');
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
  });
});

describe('a signup link (MUT-368)', () => {
  const PERSONAL = profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL' });
  const signupRoutes = (extra: Record<string, Handler> = {}) => ({
    [CHECK]: valid({ purpose: 'SIGNUP' }),
    [REDEEM]: () => ok({ email: EMAIL, status: 'ACTIVE' }),
    [SIGN_IN]: () => ok(me([profile(), PERSONAL])),
    ...extra,
  });

  /** MUT-788: a signup link opens on the choice; the password field comes after a tile. */
  async function openSignup(extra: Record<string, Handler> = {}) {
    const api = stubApi(routes(extra));
    const view = renderPortal(`/setup#${TOKEN}`);
    await screen.findByRole('heading', { level: 1, name: 'What will you track?' });
    return { ...view, api };
  }

  /** MUT-788: a signup link asks the path first (the choice), then the password. */
  async function createAccount(user: ReturnType<typeof renderPortal>['user']) {
    const tile = screen.queryByRole('button', { name: 'For my own expenses' });
    if (tile) await user.click(tile);
    await user.type(await screen.findByLabelText('New password'), PASSWORD);
    await user.click(screen.getByRole('checkbox', { name: /terms of service/ }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
  }

  it('a link that carries the accepted terms shows no terms box and redeems without a version (MUT-2319)', async () => {
    chooseEnglish();
    const carried = () => ok({ state: 'valid', email: EMAIL, locale: 'en', purpose: 'SIGNUP', expiresAt: '2026-10-19T09:00:00.000Z', termsVersion: TERMS_VERSION, termsAccepted: true });
    const { api, user } = await openSignup(signupRoutes({ [CHECK]: carried }));
    await user.click(screen.getByRole('button', { name: 'For my own expenses' }));
    await user.type(await screen.findByLabelText('New password'), PASSWORD);
    expect(screen.queryByRole('checkbox')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(redeems(api)).toHaveLength(1));
    const body = redeems(api)[0]!.body as Record<string, unknown>;
    expect(body).not.toHaveProperty('acceptedTermsVersion');
    expect(body).toMatchObject({ token: TOKEN, password: PASSWORD });
  });

  it('every other link keeps the terms box, even when the check says nothing about terms (MUT-2319)', async () => {
    chooseEnglish();
    const { user } = await openSignup(signupRoutes());
    await user.click(screen.getByRole('button', { name: 'For my own expenses' }));
    await screen.findByLabelText('New password');
    expect(screen.getByRole('checkbox', { name: /terms of service/ })).toBeInTheDocument();
  });

  it('starts with the choice "What will you track?", then the password step, with no name, currency or time zone (MUT-788)', async () => {
    chooseEnglish();
    const { user } = await openSignup(signupRoutes());
    expect(screen.getByRole('heading', { level: 1, name: 'What will you track?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'For my own expenses' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Finish creating your account' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Your name (optional)')).toBeNull();
    expect(screen.queryByLabelText('Main currency')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
  });

  it('sends the default currency, the browser time zone and the choice with the redeem, and no display name (D9, MUT-788)', async () => {
    chooseEnglish();
    const { api, user } = await openSignup(signupRoutes());
    await createAccount(user);
    await waitFor(() => expect(redeems(api)).toHaveLength(1));
    const body = redeems(api)[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({ token: TOKEN, password: PASSWORD, defaultCurrency: 'ILS', timezone: expect.any(String), business: false });
    expect(body).not.toHaveProperty('displayName');
  });

  it('an account waiting for review shows the under-review screen, and never tries to sign in (MUT-367)', async () => {
    chooseEnglish();
    const { api, user } = await openSignup(signupRoutes({ [REDEEM]: () => ok({ email: EMAIL, status: 'PENDING_REVIEW' }) }));
    await createAccount(user);
    expect(await screen.findByRole('heading', { level: 1, name: "We're reviewing your account" })).toBeInTheDocument();
    expect(screen.getByText("We'll email you within 2 working days.")).toBeInTheDocument();
    expect(api.count(SIGN_IN)).toBe(0);
  });

  it('a sign-in refused as under review shows the same screen', async () => {
    chooseEnglish();
    const { user } = await openSignup(signupRoutes({ [SIGN_IN]: () => fail(403, 'ACCOUNT_UNDER_REVIEW') }));
    await createAccount(user);
    expect(await screen.findByRole('heading', { level: 1, name: "We're reviewing your account" })).toBeInTheDocument();
  });

  it('Sign out there ends a session someone already had on this browser (D16)', async () => {
    chooseEnglish();
    setMode('remote');
    const { api, user } = await openSignup(signupRoutes({ 'GET /v1/me': () => ok(me()), [REDEEM]: () => ok({ email: EMAIL, status: 'PENDING_REVIEW' }), 'DELETE /v1/sessions/current': () => new Response(null, { status: 204 }) }));
    await createAccount(user);
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(api.count('DELETE /v1/sessions/current')).toBe(1));
  });

  it('a refused time zone is said under the form, never as the password rule (review P1-2)', async () => {
    chooseEnglish();
    const { user } = await openSignup(signupRoutes({ [REDEEM]: () => fail(422, 'VALIDATION_FAILED', { fields: ['timezone'] }) }));
    await createAccount(user);
    expect(await screen.findByText('Choose a valid time zone')).toBeInTheDocument();
    expect(screen.queryByText('Use at least 12 characters.')).toBeNull();
  });
});

describe('a dead link the person can replace (MUT-368 D2)', () => {
  const doors = (signup: boolean, recovery: boolean) => ({ 'GET /v1/self-service': () => ok({ signup, recovery }) });

  it('an expired signup link offers a new one from /signup, without "ask the person who set up your account"', async () => {
    chooseEnglish();
    stubApi(routes({ [CHECK]: () => ok({ state: 'expired', purpose: 'SIGNUP' }), ...doors(true, true) }));
    const { container } = renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/signup');
    expect(container.textContent).not.toMatch(/person who set up your account/);
    expect(screen.queryByLabelText('New password')).toBeNull();
  });

  it('a used reset link offers sign-in and a new link from /recover', async () => {
    chooseEnglish();
    stubApi(routes({ [CHECK]: () => ok({ state: 'used', purpose: 'RESET' }), ...doors(false, true) }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/recover');
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/sign-in');
  });

  it('while the server mails no links, an operator link keeps today’s words and offers nothing new', async () => {
    chooseEnglish();
    stubApi(routes({ [CHECK]: () => ok({ state: 'expired', purpose: 'SETUP' }), ...doors(false, false) }));
    renderPortal(`/setup#${TOKEN}`);
    expect(await screen.findByText(/Ask the person who set up your account for a new link/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Send a new link' })).toBeNull();
  });

  it('a link that expires while the form is open keeps the purpose the check named', async () => {
    chooseEnglish();
    const api = stubApi(routes({ [CHECK]: valid({ purpose: 'SIGNUP' }), [REDEEM]: unusable('expired'), ...doors(true, true) }));
    const { user } = renderPortal(`/setup#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'For my own expenses' }));
    expect(api.count(CHECK)).toBe(1);
    await user.type(await screen.findByLabelText('New password'), PASSWORD);
    await user.click(screen.getByRole('checkbox', { name: /terms of service/ }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/signup');
  });
});
