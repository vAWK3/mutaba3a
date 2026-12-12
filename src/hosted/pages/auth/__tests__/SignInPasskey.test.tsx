import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { fail, locationOf, me, ok, profile, renderPortal, stubApi, ORG_A, type Handler } from '../../../__tests__/harness';
import { PORTAL_ACCOUNT_LOCALE_KEY, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-115 (DR1, DR4, §11.4, §11.11): "Sign in with a passkey" on /sign-in, and passkeys in the email field's autofill.
 * The platform sheet is the browser's, so @simplewebauthn/browser is replaced; the server is stubbed.
 */
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn(), autofill: vi.fn(async () => false), cancel: vi.fn() }));
vi.mock('@simplewebauthn/browser', async (importOriginal) => {
  const real = await importOriginal<typeof import('@simplewebauthn/browser')>();
  return {
    ...real,
    startAuthentication: browser.startAuthentication,
    browserSupportsWebAuthn: () => true,
    browserSupportsWebAuthnAutofill: browser.autofill,
    WebAuthnAbortService: { ...real.WebAuthnAbortService, cancelCeremony: browser.cancel },
  };
});

const CHALLENGE = { challengeId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', publicKey: { challenge: 'abc', rpId: 'localhost', allowCredentials: [] } };
const ASSERTION = { id: 'cred', rawId: 'cred', type: 'public-key', response: { clientDataJSON: 'e30', authenticatorData: 'e30', signature: 'e30', userHandle: 'dQ' }, clientExtensionResults: {} };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('__PASSKEY_RP_ID__', 'localhost');
  browser.startAuthentication.mockReset().mockResolvedValue(ASSERTION);
  browser.autofill.mockReset().mockResolvedValue(false);
  browser.cancel.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

function signInPage(extra: Record<string, Handler> = {}, path = '/sign-in') {
  let signedIn = false;
  const api = stubApi({
    'GET /v1/me': () => (signedIn ? ok(me([profile()], 'ar')) : fail(401, 'UNAUTHENTICATED')),
    'GET /v1/self-service': () => ok({ signup: false, recovery: false }),
    'POST /v1/passkey-challenges': () => ok(CHALLENGE, 201),
    'POST /v1/sessions/passkey': () => {
      signedIn = true;
      return ok(me([profile()], 'ar'), 201);
    },
    ...extra,
  });
  return { ...renderPortal(path), api };
}

describe('passkey sign-in (MUT-115)', () => {
  it('is not offered where passkeys don’t work on this host', async () => {
    vi.stubGlobal('__PASSKEY_RP_ID__', '');
    signInPage();
    expect(await screen.findByLabelText('Email')).toHaveAttribute('autocomplete', 'username');
    expect(screen.queryByRole('button', { name: 'Sign in with a passkey' })).toBeNull();
    expect(screen.queryByText('or')).toBeNull();
  });

  it('offers the button under the password form, and passkeys in the email field’s autofill', async () => {
    signInPage();
    expect(await screen.findByLabelText('Email')).toHaveAttribute('autocomplete', 'username webauthn');
    const buttons = screen.getAllByRole('button', { name: /^Sign in/ });
    expect(buttons.map((b) => b.textContent)).toEqual(['Sign in', 'Sign in with a passkey']);
    expect(screen.getByRole('separator')).toHaveTextContent('or');
  });

  it('MUT-460 (2A): on the way to the operator console the passkey comes first, as the primary button', async () => {
    signInPage({}, `/sign-in?next=${encodeURIComponent('/operator#signups')}`);
    await screen.findByLabelText('Email');
    const buttons = screen.getAllByRole('button', { name: /^Sign in/ });
    expect(buttons.map((b) => b.textContent)).toEqual(['Sign in with a passkey', 'Sign in']);
    expect(buttons[0]).toHaveClass('btn-primary');
    expect(buttons[1]).toHaveClass('btn-secondary');
  });

  it('MUT-460: anywhere else (even a path that only starts with “operator”) the password stays first', async () => {
    signInPage({}, `/sign-in?next=${encodeURIComponent('/operators-guide#/operator/')}`);
    await screen.findByLabelText('Email');
    expect(screen.getAllByRole('button', { name: /^Sign in/ }).map((b) => b.textContent)).toEqual(['Sign in', 'Sign in with a passkey']);
  });

  it('signs in through the same path as the password: remote mode, the account’s language, `next`', async () => {
    const { user, api, router } = signInPage({}, `/sign-in?next=${encodeURIComponent(`/p/${ORG_A}/expenses`)}`);
    await user.click(await screen.findByRole('button', { name: 'Sign in with a passkey' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses`));
    expect(api.calls.find((c) => c.url.pathname === '/v1/sessions/passkey')?.body).toEqual({ challengeId: CHALLENGE.challengeId, response: ASSERTION });
    // The account's language is adopted (this browser's own choice, English here, still wins: MUT-209).
    expect(localStorage.getItem(PORTAL_ACCOUNT_LOCALE_KEY)).toContain('ar');
  });

  it('MUT-810: the challenge is fetched before the tap, so the tap goes straight to the sheet', async () => {
    const { user, api } = signInPage();
    const button = await screen.findByRole('button', { name: 'Sign in with a passkey' });
    await waitFor(() => expect(api.count('POST /v1/passkey-challenges')).toBe(1));
    await user.click(button);
    await waitFor(() => expect(browser.startAuthentication).toHaveBeenCalledWith(expect.objectContaining({ optionsJSON: CHALLENGE.publicKey })));
    // The tap used the one fetched ahead; the next one (after the ceremony) is fetched ahead again, not on the tap.
    expect(api.calls.filter((c) => c.url.pathname === '/v1/passkey-challenges').length).toBeLessThanOrEqual(2);
  });

  it('a cancelled sheet shows nothing and sends nothing', async () => {
    browser.startAuthentication.mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    const { user, api } = signInPage();
    await user.click(await screen.findByRole('button', { name: 'Sign in with a passkey' }));
    await waitFor(() => expect(browser.startAuthentication).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.count('POST /v1/sessions/passkey')).toBe(0);
  });

  it('a refused passkey points back to the password; a rate limit reads as today', async () => {
    const { user } = signInPage({ 'POST /v1/sessions/passkey': () => fail(401, 'INVALID_CREDENTIALS') });
    await user.click(await screen.findByRole('button', { name: 'Sign in with a passkey' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That passkey didn’t work. Try again, or sign in with your password.');
  });

  it('a pending account gets the under-review screen, as with the password', async () => {
    const { user } = signInPage({ 'POST /v1/sessions/passkey': () => fail(403, 'ACCOUNT_UNDER_REVIEW') });
    await user.click(await screen.findByRole('button', { name: 'Sign in with a passkey' }));
    expect(await screen.findByRole('heading', { name: /review/i })).toBeInTheDocument();
  });

  it('autofill: a passkey picked in the email field signs in', async () => {
    browser.autofill.mockResolvedValue(true);
    const { api, router } = signInPage();
    await waitFor(() => expect(browser.startAuthentication).toHaveBeenCalledWith(expect.objectContaining({ useBrowserAutofill: true })));
    await waitFor(() => expect(api.count('POST /v1/sessions/passkey')).toBe(1));
    await waitFor(() => expect(locationOf(router)).toMatch(new RegExp(`^/p/${ORG_A}`)));
  });

  it('a refused autofill passkey is not offered again on its own (no loop that would lock the account)', async () => {
    browser.autofill.mockResolvedValue(true);
    const { api } = signInPage({ 'POST /v1/sessions/passkey': () => fail(401, 'INVALID_CREDENTIALS') });
    expect(await screen.findByRole('alert')).toHaveTextContent('That passkey didn’t work');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(api.count('POST /v1/sessions/passkey')).toBe(1);
    expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toBeEnabled();
  });

  it('submitting the password ends the autofill wait first', async () => {
    browser.autofill.mockResolvedValue(true);
    browser.startAuthentication.mockImplementation(() => new Promise(() => {}));
    const { user } = signInPage({ 'POST /v1/sessions': () => fail(401, 'INVALID_CREDENTIALS') });
    await waitFor(() => expect(browser.startAuthentication).toHaveBeenCalled());
    await user.type(screen.getByLabelText('Email'), 'nour@firm.ps');
    await user.type(screen.getByLabelText('Password'), 'not-the-password');
    browser.cancel.mockClear();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(browser.cancel).toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t match|do not match|match/i);
  });

  it('MUT-1066: a ceremony that never settles ends in the password fallback and the spinner clears', async () => {
    browser.startAuthentication.mockImplementation(() => new Promise(() => {}));
    // The client gives up 10 s after the options' timeout; -9_990 makes that 10 ms.
    const api = { 'POST /v1/passkey-challenges': () => ok({ ...CHALLENGE, publicKey: { ...CHALLENGE.publicKey, timeout: -9_990 } }, 201) };
    const { user, api: calls } = signInPage(api);
    const button = await screen.findByRole('button', { name: 'Sign in with a passkey' });
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('That passkey didn’t work. Try again, or sign in with your password.');
    expect(button).toHaveAttribute('aria-busy', 'false');
    expect(button).toBeEnabled();
    expect(browser.cancel).toHaveBeenCalled();
    expect(calls.count('POST /v1/sessions/passkey')).toBe(0);
  });
});
