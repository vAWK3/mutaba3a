import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { fail, ok, renderPortal, stubApi } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { setMode } from '../../../session/mode';
import { takeSiteAcquisition } from '../../../../lib/analytics/siteAcquisition';

/**
 * MUT-2266 (ADR-703): the site page that brought the tab rides the sign-up as `acquisition`, from this tab's
 * sessionStorage only, and is forgotten once the sign-up was accepted.
 */
const SIGNUP = 'POST /v1/signups';
const routes = {
  'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
  'GET /v1/self-service': () => ok({ signup: true, recovery: true }),
  'GET /v1/plans': () => fail(500, 'INTERNAL'),
  [SIGNUP]: () => ok({ status: 'sent' }, 202),
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  setMode('local');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function signUp() {
  fakeTurnstile();
  const api = stubApi(routes);
  renderPortal('/signup');
  const email = await screen.findByLabelText('Email');
  const { default: userEvent } = await import('@testing-library/user-event');
  const user = userEvent.setup();
  await user.type(email, 'rana@studio.example');
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('heading', { level: 1, name: 'Check your email' });
  return { api, user };
}

const bodies = (api: ReturnType<typeof stubApi>) => api.calls.filter((c) => `${c.method} ${c.url.pathname}` === SIGNUP).map((c) => c.body as Record<string, unknown>);

describe('MUT-2266 sign-up carries the site acquisition', () => {
  it('sends what the site link left in this tab, then forgets it', async () => {
    const history = { state: null, replaceState: vi.fn() };
    takeSiteAcquisition({ pathname: '/signup', search: '?lang=en&from=tool&tool=vat&site_lang=ar&ref_kind=ai&ai_source=chatgpt&utm_campaign=mutaba3a-site-tool', hash: '' }, history, sessionStorage);
    const { api } = await signUp();
    expect(bodies(api)[0]?.acquisition).toEqual({ from: 'tool', tool: 'vat', lang: 'ar', ref_kind: 'ai', ai_source: 'chatgpt', utm_campaign: 'mutaba3a-site-tool' });
    expect(sessionStorage.length).toBe(0);
  });

  it('no site link, no acquisition', async () => {
    const { api } = await signUp();
    expect(bodies(api)[0]).not.toHaveProperty('acquisition');
  });

  it('nothing is ever written to a cookie or localStorage', async () => {
    takeSiteAcquisition({ pathname: '/', search: '?from=home&site_lang=he&ref_kind=search', hash: '' }, { state: null, replaceState: vi.fn() }, sessionStorage);
    await signUp();
    expect(document.cookie).toBe('');
    expect(Object.keys(localStorage).filter((k) => /acquisition/i.test(k) || /from=|ref_kind/.test(localStorage.getItem(k) ?? ''))).toEqual([]);
  });
});
