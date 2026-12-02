import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { fail, renderPortal, stubApi } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { setMode } from '../../../session/mode';
import { deviceCheckReturnUrl } from '../handOff';

/** `/device-check` (MUT-1045, ADR-378 §9): the phone's Turnstile check, its token handed straight back to the app. */

const handOff = vi.hoisted(() => vi.fn());
vi.mock('../handOff', async (importOriginal) => ({ ...(await importOriginal<typeof import('../handOff')>()), handOffToApp: handOff }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  setMode('local');
  handOff.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

function open(path = '/device-check', mode: 'pass' | 'hold' | 'fail' = 'pass') {
  const turnstile = fakeTurnstile(mode);
  const api = stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED') });
  return { ...renderPortal(path), turnstile, api };
}

describe('/device-check', () => {
  it('renders the check with action device-signup and hands the token to the app on its fixed callback', async () => {
    const view = open();
    await waitFor(() => expect(handOff).toHaveBeenCalledWith('mutaba3a://auth/captcha?token=token-1'));
    expect(view.turnstile.last()).toMatchObject({ action: 'device-signup', language: 'en' });
    // The same address stays on the page, for a browser that blocks a navigation no tap started.
    expect(screen.getByRole('link', { name: 'Back to the app' })).toHaveAttribute('href', 'mutaba3a://auth/captcha?token=token-1');
  });

  it.each(['ar', 'he'] as const)('speaks the language the app asks for (?lang=%s)', async (lang) => {
    const view = open(`/device-check?lang=${lang}`);
    await waitFor(() => expect(view.turnstile.last()).toMatchObject({ language: lang }));
  });

  it('ignores an unknown ?lang= and anything that names another return address', async () => {
    const view = open('/device-check?lang=xx&return=https://evil.example');
    await waitFor(() => expect(handOff).toHaveBeenCalledTimes(1));
    expect(handOff.mock.calls[0]![0]).toBe('mutaba3a://auth/captcha?token=token-1');
    expect(view.turnstile.last()).toMatchObject({ language: 'en' });
  });

  it('hands nothing over before the check passes, and a check that cannot run offers Try again', async () => {
    open('/device-check', 'fail');
    expect(await screen.findByRole('alert')).toHaveTextContent("The check that you're a person couldn't run.");
    expect(handOff).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Back to the app' })).toBeNull();
  });

  it('sends nothing to the API and stores no token', async () => {
    const before = { local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage).sort() };
    const view = open();
    await waitFor(() => expect(handOff).toHaveBeenCalled());
    expect(view.api.calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(Object.keys(sessionStorage).sort()).toEqual(before.session);
    for (const key of Object.keys(localStorage)) expect(localStorage.getItem(key)).not.toContain('token-1');
  });
});

describe('deviceCheckReturnUrl', () => {
  it('encodes the token into the fixed callback', () => {
    expect(deviceCheckReturnUrl('a+b/c=')).toBe('mutaba3a://auth/captcha?token=a%2Bb%2Fc%3D');
  });
});
