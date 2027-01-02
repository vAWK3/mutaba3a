import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { fail, ok, renderPortal, stubApi } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { takeLinkedEmail } from '../../../session/linkedEmail';
import { rememberTypedEmail } from '../../../session/useTypedEmail';

/** MUT-2765: the phone app opens `/recover#email=…`; the portal reads it, takes it off the address and fills the field. */

const at = (pathname: string, hash: string, search = '?lang=ar') => {
  const replaced: string[] = [];
  const history = { state: null, replaceState: (_d: unknown, _u: string, url?: string) => void replaced.push(url!) };
  return { email: takeLinkedEmail({ pathname, search, hash }, history), replaced };
};
const link = (value: string) => `#email=${encodeURIComponent(value)}`;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('__PASSKEY_RP_ID__', '');
});
afterEach(() => vi.unstubAllGlobals());

describe('takeLinkedEmail', () => {
  it.each(['rana@studio.ps', 'rana+work@studio.ps', 'رنا@مثال.ps'])('reads %s and takes the fragment off', (email) => {
    expect(at('/recover', link(email))).toEqual({ email, replaced: ['/recover?lang=ar'] });
  });

  it('reads a trailing-slash path too', () => {
    expect(at('/recover/', link('a@b.co'), '')).toEqual({ email: 'a@b.co', replaced: ['/recover/'] });
  });

  it.each([
    ['not an address', link('rana')],
    ['markup', link('<img src=x onerror=alert(1)>')],
    ['two lines', link('a@b.co\nBcc: x@y.co')],
    ['a control character', link('a\u0000@b.co')],
    ['too long', link(`${'a'.repeat(250)}@b.co`)],
    ['a broken escape', '#email=%E0%A4%A'],
    ['another name', '#token=abc'],
  ])('ignores %s, and still takes it off', (_name, hash) => {
    expect(at('/recover', hash)).toEqual({ email: null, replaced: ['/recover?lang=ar'] });
  });

  it('leaves every other page its fragment', () => {
    expect(at('/setup', link('a@b.co'))).toEqual({ email: null, replaced: [] });
  });

  it('does nothing without a fragment', () => {
    expect(at('/recover', '')).toEqual({ email: null, replaced: [] });
  });
});

it('fills Forgot your password and sends nothing until pressed', async () => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  fakeTurnstile();
  const api = stubApi({
    'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
    'GET /v1/self-service': () => ok({ signup: false, recovery: true, emailFirstSignIn: false }),
  });
  window.history.replaceState(null, '', '/recover#email=rana%40studio.ps');
  const email = takeLinkedEmail();
  expect(window.location.href).not.toContain('rana');
  const { queryClient } = renderPortal('/recover');
  rememberTypedEmail(queryClient, email!);

  await waitFor(() => expect(screen.getByLabelText('Email')).toHaveValue('rana@studio.ps'));
  expect(api.calls.some((c) => c.method !== 'GET' || `${c.url.href}${JSON.stringify(c.body ?? null)}`.includes('rana'))).toBe(false);
});
