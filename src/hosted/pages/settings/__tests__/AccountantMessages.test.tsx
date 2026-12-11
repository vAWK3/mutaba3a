import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-984: the client's "From your accountant": You row, list, a message (its email link), read state and the per-accountant mute. */

const M1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const M2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const ACCOUNTANT = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const message = (id: string, body: string, readAt: string | null) => ({ id, accountantName: 'Sami Khoury', body, createdAt: '2026-12-02T09:00:00.000Z', readAt });

function portal(path: string, state: { read: Set<string>; muted: boolean }, routes: Record<string, Handler> = {}) {
  const items = () => [message(M1, 'Please send receipts.\nThank you.', state.read.has(M1) ? 'x' : null), message(M2, 'Office closed', 'x')];
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/me/accountant-messages': () => ok({ items: items(), nextCursor: null, unread: items().filter((i) => i.readAt === null).length }),
    [`GET /v1/me/accountant-messages/${M1}`]: () => ok(items()[0]),
    [`POST /v1/me/accountant-messages/${M1}/read`]: () => (state.read.add(M1), new Response(null, { status: 204 })),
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
  it('shows a row in Settings after Notifications with the unread count, and opens the list newest first with an unread dot (MUT-1658)', async () => {
    const { user, router } = portal(`/p/${ORG_A}/settings`, { read: new Set(), muted: false });
    const row = await screen.findByRole('link', { name: /From your accountant/ });
    expect(row).toHaveTextContent('Unread · 1');
    const rows = [...document.querySelectorAll('.hp-settings-list a.hp-you-row')].map((node) => node.textContent ?? '');
    expect(rows.findIndex((text) => text.includes('From your accountant'))).toBe(rows.findIndex((text) => text.includes('Notifications')) + 1);
    await user.click(row);
    await waitFor(() => expect(locationOf(router)).toBe('/messages'));
    const messages = await screen.findAllByTestId('client-message-row');
    expect(messages).toHaveLength(2);
    expect(within(messages[0]).getByTestId('unread-dot')).toBeInTheDocument();
    expect(within(messages[1]).queryByTestId('unread-dot')).toBeNull();
  });

  it('opens a message from its email link, shows it as text with its line break, marks it read once, and counts the email open', async () => {
    const state = { read: new Set<string>(), muted: false };
    const { api } = portal(`/messages/${M1}`, state);
    const article = await screen.findByTestId('client-message');
    await waitFor(() => expect(article).toHaveTextContent('Please send receipts.'));
    expect(article.querySelector('.hp-msg-text')?.textContent).toBe('Please send receipts.\nThank you.');
    expect(screen.queryByRole('textbox')).toBeNull();
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'POST' && c.url.pathname.endsWith('/read'))).toHaveLength(1));
    expect(trackPortal).toHaveBeenCalledWith('client_acct_msg_opened', { source: 'email' });
    await waitFor(() => expect(screen.queryByTestId('unread-dot')).toBeNull());
  });

  it('counts a message opened from the list as a list open', async () => {
    const { user } = portal('/messages', { read: new Set(), muted: false });
    await user.click((await screen.findAllByTestId('client-message-row'))[0].querySelector('button')!);
    await screen.findByTestId('client-message');
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('client_acct_msg_opened', { source: 'list' }));
  });

  it('is not offered while the server answers 404 (the switch is off)', async () => {
    portal(`/p/${ORG_A}?profiles=1`, { read: new Set(), muted: false }, { 'GET /v1/me/accountant-messages': () => fail(404, 'NOT_FOUND') });
    await screen.findByRole('dialog', { name: 'Profiles' });
    expect(screen.queryByRole('link', { name: /From your accountant/ })).toBeNull();
  });

  it('mutes one accountant from You > Notifications and says so to the server', async () => {
    const state = { read: new Set<string>(), muted: false };
    const { user } = portal(`/p/${ORG_A}/you/notifications`, state, { 'GET /v1/mail-prefs': () => ok({ accountantNotices: { on: true }, periodNotices: { on: true }, dailyCheckin: { on: true } }) });
    const toggle = await screen.findByRole('switch', { name: 'Sami Khoury · Notifications and email' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(() => expect(state.muted).toBe(true));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Sami Khoury · Notifications and email' })).toHaveAttribute('aria-checked', 'false'));
    expect(trackPortal).toHaveBeenCalledWith('client_acct_msg_muted', { source: 'settings' });
  });
});
