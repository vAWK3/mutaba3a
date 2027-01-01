import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { fail, locationOf, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-2765: the email typed at sign-in follows the person to "Forgot your password?" and back, and never into the address or the browser's storage. */

const TYPED = 'rana@studio.ps';

function page(emailFirst: boolean) {
  fakeTurnstile();
  stubApi({
    'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
    'GET /v1/self-service': () => ok({ signup: false, recovery: true, emailFirstSignIn: emailFirst }),
    'POST /v1/sessions': () => ok(me([profile()], 'en')),
  });
  return renderPortal('/sign-in');
}

const emailField = () => document.querySelector<HTMLInputElement>('input[type="email"]')!;
const linkTo = (href: string) => document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!;
const stored = () => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), window.history.state]);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('__PASSKEY_RP_ID__', '');
});
afterEach(() => vi.unstubAllGlobals());

describe.each([
  ['the email and password form', false],
  ['the email-first card', true],
])('from %s', (_name, emailFirst) => {
  it.each(['ar', 'en', 'he'])('the typed email is on Forgot your password, editable, and back on sign-in (%s)', async (language) => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
    const { user, router } = page(emailFirst);
    // The doors arrive a moment after the page: wait for the card this test is about.
    await waitFor(() => {
      expect(document.querySelector('input[type="password"]') === null).toBe(emailFirst);
      expect(emailField()).not.toBeNull();
      if (!emailFirst) expect(linkTo('/recover')).not.toBeNull();
    });
    await user.type(emailField(), TYPED);
    if (emailFirst) await user.click(document.querySelectorAll<HTMLButtonElement>('form.hp-signin-card button[type="button"].btn')[2]!);
    await user.click(linkTo('/recover'));

    await waitFor(() => expect(locationOf(router)).toBe('/recover'));
    await waitFor(() => expect(emailField()).toHaveValue(TYPED));
    await user.clear(emailField());
    await user.type(emailField(), 'rana@office.ps');
    expect(stored()).not.toContain('rana@');

    await user.click(linkTo('/sign-in'));
    await waitFor(() => expect(locationOf(router)).toBe('/sign-in'));
    await waitFor(() => expect(emailField()).toHaveValue('rana@office.ps'));
    expect(stored()).not.toContain('rana@');
  });
});

it('a sign-in drops the typed email', async () => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  const { user, queryClient } = page(false);
  await user.type(await screen.findByLabelText('Email'), TYPED);
  await user.type(screen.getByLabelText('Password'), 'a long password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(queryClient.getQueryData(['typed-email'])).toBeUndefined());
});
