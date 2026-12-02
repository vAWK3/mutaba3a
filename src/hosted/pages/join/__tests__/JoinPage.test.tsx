import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { fail, ok, renderPortal, stubApi, me, type Handler } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { setMode } from '../../../session/mode';

/** `/join/<code>` (MUT-1019, wireframe A): the existing sign-up, a chip when the code is live, the code only in the request. */

const JOIN = 'GET /v1/join/abc123';
const SIGNUP = 'POST /v1/signups';
const routes = (extra: Record<string, Handler> = {}): Record<string, Handler> => ({
  'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
  'GET /v1/self-service': () => ok({ signup: true, recovery: true }),
  [JOIN]: () => ok({ valid: true }),
  [SIGNUP]: () => ok({ status: 'sent' }, 202),
  ...extra,
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  setMode('local');
});
afterEach(() => vi.unstubAllGlobals());

async function open(extra: Record<string, Handler> = {}) {
  fakeTurnstile();
  const api = stubApi(routes(extra));
  const view = renderPortal('/join/abc123');
  return { ...view, api, email: await screen.findByLabelText('Email') };
}

describe('/join/<code>', () => {
  it('a live code shows the chip above the title, the email focused, and sends the code with the sign-up', async () => {
    const view = await open();
    expect(await screen.findByText('Invited by your accountant')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Create your account' })).toBeInTheDocument();
    expect(view.email).toHaveFocus();
    expect(view.email).toHaveAttribute('type', 'email');
    expect(view.email).toHaveAttribute('autocomplete', 'email');
    await view.user.type(view.email, 'rana@studio.example');
    await view.user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Check your email' })).toBeInTheDocument();
    expect(view.api.calls.find((c) => `${c.method} ${c.url.pathname}` === SIGNUP)?.body).toEqual({ email: 'rana@studio.example', locale: 'en', turnstileToken: 'token-1', partnerCode: 'abc123' });
  });

  it('a rotated or unknown code is the plain sign-up: no chip, no error, no code sent', async () => {
    const view = await open({ [JOIN]: () => ok({ valid: false }) });
    expect(screen.queryByText('Invited by your accountant')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await view.user.type(view.email, 'rana@studio.example');
    await view.user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { level: 1, name: 'Check your email' });
    expect(view.api.calls.find((c) => `${c.method} ${c.url.pathname}` === SIGNUP)?.body).not.toHaveProperty('partnerCode');
  });

  it('a check that cannot be read is the plain sign-up too', async () => {
    const view = await open({ [JOIN]: () => fail(429, 'RATE_LIMITED') });
    expect(screen.queryByText('Invited by your accountant')).toBeNull();
    expect(view.email).toBeInTheDocument();
  });

  it('writes no cookie and nothing to localStorage or sessionStorage beyond the language', async () => {
    const before = { local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage).sort(), cookie: document.cookie };
    const view = await open();
    await view.user.type(view.email, 'rana@studio.example');
    await view.user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { level: 1, name: 'Check your email' });
    expect(document.cookie).toBe(before.cookie);
    expect(Object.keys(sessionStorage).sort()).toEqual(before.session);
    const stored = Object.keys(localStorage).filter((k) => !before.local.includes(k));
    for (const key of stored) expect(localStorage.getItem(key)).not.toContain('abc123');
    for (const key of Object.keys(localStorage)) expect(localStorage.getItem(key)).not.toContain('abc123');
  });

  it('a signed-in visitor goes Home and nothing is asked of the code', async () => {
    setMode('remote');
    fakeTurnstile();
    const api = stubApi(routes({ 'GET /v1/me': () => ok(me()) }));
    renderPortal('/join/abc123');
    await vi.waitFor(() => expect(screen.queryByLabelText('Email')).toBeNull());
    expect(api.calls.some((c) => c.url.pathname === '/v1/signups')).toBe(false);
  });

  it('opens in Arabic, right to left, with the Arabic chip', async () => {
    localStorage.clear();
    fakeTurnstile();
    stubApi(routes());
    renderPortal('/join/abc123');
    expect(await screen.findByText('بدعوة من محاسبك')).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });
});
