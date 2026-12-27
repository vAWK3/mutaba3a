import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** `/sign-in` with the `emailFirstSignIn` door open (MUT-2319, epic MUT-2316, option C). */

const DOORS_OPEN = { signup: true, recovery: true, malafatSignIn: true, signInCode: true, emailFirstSignIn: true };
const ASK = 'POST /v1/sign-in-codes';
const SESSIONS = 'POST /v1/sessions';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('__PASSKEY_RP_ID__', '');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function page(doors: Record<string, unknown> = DOORS_OPEN, extra: Record<string, Handler> = {}) {
  fakeTurnstile();
  const api = stubApi({
    'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
    'GET /v1/self-service': () => ok(doors),
    [ASK]: () => ok({ status: 'sent' }, 202),
    [SESSIONS]: () => ok(me([profile()], 'en')),
    ...extra,
  });
  return { ...renderPortal('/sign-in'), api };
}

describe('the email-first card', () => {
  it('shows one email field, and the three buttons only once the address is valid', async () => {
    const view = page();
    // The doors arrive a moment after the page opens: today's form (with its password field) gives way to the card.
    await screen.findByLabelText('Email');
    await vi.waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('autocomplete', 'username');
    expect(screen.queryByRole('button', { name: 'Email code' })).toBeNull();
    await view.user.type(email, 'rana@');
    expect(screen.queryByRole('button', { name: 'Email code' })).toBeNull();
    await view.user.type(email, 'studio.ps');
    expect(screen.getByRole('button', { name: 'Email code' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Passkey' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Password' })).toBeInTheDocument();
  });

  it('has no Sign in with Malafat button, whatever the door says', async () => {
    page();
    await screen.findByLabelText('Email');
    expect(screen.queryByRole('link', { name: /Malafat/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Malafat/ })).toBeNull();
  });

  it('Email code opens the code step; "Another way" brings the buttons back with the email kept', async () => {
    const view = page();
    await view.user.type(await screen.findByLabelText('Email'), 'rana@studio.ps');
    await view.user.click(screen.getByRole('button', { name: 'Email code' }));
    expect(await screen.findByLabelText('Sign-in code')).toBeInTheDocument();
    await view.user.click(screen.getByRole('button', { name: 'Another way' }));
    expect(await screen.findByLabelText('Email')).toHaveValue('rana@studio.ps');
    expect(screen.getByRole('button', { name: 'Password' })).toBeInTheDocument();
  });

  it('the code step signs in on the sixth digit, with no Sign in button', async () => {
    const view = page(DOORS_OPEN, { 'POST /v1/sessions/code': () => ok(me([profile()], 'en'), 201) });
    await view.user.type(await screen.findByLabelText('Email'), 'rana@studio.ps');
    await view.user.click(screen.getByRole('button', { name: 'Email code' }));
    const code = await screen.findByLabelText('Sign-in code');
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    await view.user.type(code, '48291');
    expect(view.api.calls.some((c) => c.url.pathname === '/v1/sessions/code')).toBe(false);
    await view.user.type(code, '3');
    await vi.waitFor(() => expect(view.api.calls.find((c) => c.url.pathname === '/v1/sessions/code')?.body).toEqual({ email: 'rana@studio.ps', code: '482913' }));
  });

  it('Password opens its field in the card, with Forgot; signing in posts the credentials', async () => {
    const view = page();
    await view.user.type(await screen.findByLabelText('Email'), 'rana@studio.ps');
    await view.user.click(screen.getByRole('button', { name: 'Password' }));
    expect(screen.getByRole('link', { name: 'Forgot your password?' })).toHaveAttribute('href', '/recover');
    await view.user.type(screen.getByLabelText('Password'), 'a long enough passphrase');
    await view.user.click(screen.getByRole('button', { name: 'Sign in' }));
    await vi.waitFor(() => expect(view.api.calls.some((c) => `${c.method} ${c.url.pathname}` === SESSIONS)).toBe(true));
    expect(view.api.calls.find((c) => `${c.method} ${c.url.pathname}` === SESSIONS)?.body).toEqual({ email: 'rana@studio.ps', password: 'a long enough passphrase' });
  });

  it('a wrong password answers the generic message, and "Another way" returns to the buttons', async () => {
    const view = page(DOORS_OPEN, { [SESSIONS]: () => fail(401, 'INVALID_CREDENTIALS') });
    await view.user.type(await screen.findByLabelText('Email'), 'rana@studio.ps');
    await view.user.click(screen.getByRole('button', { name: 'Password' }));
    await view.user.type(screen.getByLabelText('Password'), 'not the password');
    await view.user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That email and password don't match.");
    await view.user.click(screen.getByRole('button', { name: 'Another way' }));
    expect(screen.getByRole('button', { name: 'Email code' })).toBeInTheDocument();
  });

  it('keeps Terms in the footer, and the way to create an account', async () => {
    vi.stubGlobal('__TERMS_URL__', 'https://landing.test/terms');
    page();
    await screen.findByLabelText('Email');
    expect(await screen.findByRole('link', { name: 'Terms of service' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/signup');
  });
});

describe('with the Barmajiyat door open', () => {
  const DOORS = { ...DOORS_OPEN, barmajiyatSignIn: true };

  it('Continue with Barmajiyat is there before the email, and opens the Barmajiyat page', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, origin: 'https://app.example.com', assign });
    const view = page(DOORS);
    await screen.findByRole('button', { name: 'Continue with Barmajiyat' });
    await vi.waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
    expect(screen.getByLabelText('Email')).toHaveValue('');
    await view.user.click(screen.getByRole('button', { name: 'Continue with Barmajiyat' }));
    const url = new URL(assign.mock.calls[0]![0] as string);
    expect(url.origin).toBe('https://id.brmajiyat.com');
    expect(url.searchParams.get('mode')).toBe('signin');
    expect(url.searchParams.get('return')).toBe('https://app.example.com/identity/return');
  });

  it('is the one main button, the three MTB3A ways stay under it, and it leaves while the password is typed', async () => {
    const view = page(DOORS);
    await screen.findByRole('button', { name: 'Continue with Barmajiyat' });
    await vi.waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
    await view.user.type(screen.getByLabelText('Email'), 'rana@studio.ps');
    expect(screen.getByRole('button', { name: 'Continue with Barmajiyat' })).toHaveClass('btn-primary');
    for (const name of ['Email code', 'Passkey', 'Password']) expect(screen.getByRole('button', { name })).toHaveClass('btn-secondary');
    await view.user.click(screen.getByRole('button', { name: 'Password' }));
    expect(screen.queryByRole('button', { name: 'Continue with Barmajiyat' })).toBeNull();
  });

  it('is not there with the door closed', async () => {
    page();
    await screen.findByLabelText('Email');
    await vi.waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Continue with Barmajiyat' })).toBeNull();
  });
});

describe('the door closed', () => {
  it("is today's screen: email and password together, no method buttons", async () => {
    page({ ...DOORS_OPEN, emailFirstSignIn: false, malafatSignIn: false });
    const email = await screen.findByLabelText('Email');
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    await (await import('@testing-library/user-event')).default.setup().type(email, 'rana@studio.ps');
    expect(screen.queryByRole('button', { name: 'Email code' })).toBeNull();
  });
});
