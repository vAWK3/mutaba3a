import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-984: the client's side of accountant messages. MUT-1715: the old "From your accountant" page, its Settings row and
 * its calls went (the conversations hold the messages); its addresses land on the conversation door; the mute stays.
 */

const M1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const ACCOUNTANT = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function portal(path: string, state: { muted: boolean }, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/me/accountant-message-mutes': () => ok({ items: [{ accountantUserId: ACCOUNTANT, accountantName: 'Sami Khoury', muted: state.muted }] }),
    [`PUT /v1/me/accountant-message-mutes/${ACCOUNTANT}`]: (request) => {
      state.muted = (request.body as { muted: boolean }).muted;
      return ok({ accountantUserId: ACCOUNTANT, accountantName: 'Sami Khoury', muted: state.muted });
    },
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  localStorage.clear();
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('From your accountant', () => {
  it.each(['/messages', `/messages/${M1}`])('MUT-1715: %s (an old mail\'s link) lands on the profile\'s conversation door and reads no old list', async (path) => {
    const { router, api } = portal(path, { muted: false });
    await waitFor(() => expect(locationOf(router).startsWith(`/p/${ORG_A}?`)).toBe(true));
    expect(locationOf(router)).toContain(`talks=${ORG_A}`);
    expect(api.calls.some((c) => c.url.pathname.startsWith('/v1/me/accountant-messages'))).toBe(false);
  });

  it('Settings has no From your accountant row (MUT-1715)', async () => {
    const { api } = portal(`/p/${ORG_A}/settings`, { muted: false });
    await screen.findByRole('link', { name: /Notifications/ });
    expect(screen.queryByRole('link', { name: /From your accountant/ })).toBeNull();
    expect(api.calls.some((c) => c.url.pathname.startsWith('/v1/me/accountant-messages'))).toBe(false);
  });

  it('mutes one accountant from You > Notifications and says so to the server', async () => {
    const state = { muted: false };
    const { user } = portal(`/p/${ORG_A}/you/notifications`, state, { 'GET /v1/mail-prefs': () => ok({ accountantNotices: { on: true }, periodNotices: { on: true }, dailyCheckin: { on: true } }) });
    const toggle = await screen.findByRole('switch', { name: 'Sami Khoury · Notifications and email' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(() => expect(state.muted).toBe(true));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Sami Khoury · Notifications and email' })).toHaveAttribute('aria-checked', 'false'));
    expect(trackPortal).toHaveBeenCalledWith('client_acct_msg_muted', { source: 'settings' });
  });
});
