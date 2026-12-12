import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-1818 (MUT-1817 option B): the desk's pill is Client books · Messages [n] · My books. n is the unread conversations;
 * Messages is its own page (`?view=messages`) and shows only where the Messages tab did: an accountant, ACCOUNTANT_MESSAGES on.
 */

const thread = (n: number, unread: boolean) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  profileId: `11111111-1111-4111-8111-11111111111${n}`,
  profileName: `Client ${n}`,
  lastMessageAt: '2026-12-11T09:00:00.000Z',
  unread,
  lastFrom: 'client' as const,
});

function portal(path: string, opts: { features?: string[]; accountant?: boolean; threads?: ReturnType<typeof thread>[]; routes?: Record<string, Handler> } = {}) {
  const { features = ['accountant_messages', 'accountant_threads'], accountant = true, threads = [thread(1, true), thread(2, true), thread(3, false)], routes = {} } = opts;
  const account = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  stubApi({
    'GET /v1/me': () => ok({ ...account, user: { ...account.user, roles: { business: false, accountant }, features }, clients: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [] }),
    'GET /v1/clients/message-settings': () => ok({ officeName: null }),
    'GET /v1/clients/message-templates': () => ok({ items: [] }),
    'GET /v1/clients/messages': () => ok({ items: [{ id: 'a', scheduledFor: '2026-12-15T09:00:00.000Z' }, { id: 'b', scheduledFor: '2026-12-16T09:00:00.000Z' }] }),
    'GET /v1/clients/threads': () => ok({ threads, nextCursor: null }),
    ...routes,
  });
  return renderPortal(path);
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

describe('the desk pill', () => {
  it('reads Client books, Messages with the unread count, My books', async () => {
    portal('/client-books');
    const nav = await screen.findByRole('navigation', { name: /Client books/ });
    const entry = await within(nav).findByTestId('desk-pill-messages');
    await waitFor(() => expect(entry).toHaveTextContent('Messages2'));
    expect(entry).toHaveAccessibleName('Messages, 2 Unread');
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['Client books', 'Messages2', 'My books']);
  });

  it('shows no badge while nothing is unread', async () => {
    portal('/client-books', { threads: [thread(1, false)] });
    const entry = await screen.findByTestId('desk-pill-messages');
    await waitFor(() => expect(screen.getByTestId('desk-pill-messages')).toHaveTextContent(/^Messages$/));
    expect(entry).toHaveAccessibleName('Messages');
  });

  it('is absent while the server answers 404 on the message settings (the switch is off)', async () => {
    portal('/client-books', { routes: { 'GET /v1/clients/message-settings': () => fail(404, 'NOT_FOUND') } });
    await screen.findByRole('navigation', { name: /Client books/ });
    expect(screen.queryByTestId('desk-pill-messages')).toBeNull();
  });

  it('is absent for a person who is not an accountant', async () => {
    portal('/client-books', { accountant: false });
    await screen.findByRole('navigation', { name: /Client books/ });
    expect(screen.queryByTestId('desk-pill-messages')).toBeNull();
  });

  it('is there without a count while ACCOUNTANT_THREADS is off, and reads no inbox', async () => {
    const inbox = vi.fn(() => ok({ threads: [thread(1, true)], nextCursor: null }));
    portal('/client-books', { features: ['accountant_messages'], routes: { 'GET /v1/clients/threads': inbox } });
    const entry = await screen.findByTestId('desk-pill-messages');
    expect(entry).toHaveTextContent(/^Messages$/);
    expect(inbox).not.toHaveBeenCalled();
  });

  it('lights Client books on the clients view and Messages on the Messages page, never both', async () => {
    const { user } = portal('/client-books');
    const nav = await screen.findByRole('navigation', { name: /Client books/ });
    const entry = await within(nav).findByTestId('desk-pill-messages');
    expect(within(nav).getByRole('link', { name: 'Client books' })).toHaveAttribute('aria-current', 'page');
    expect(entry).not.toHaveAttribute('aria-current', 'page');
    await user.click(entry);
    await waitFor(() => expect(within(nav).getByTestId('desk-pill-messages')).toHaveAttribute('aria-current', 'page'));
    expect(within(nav).getByRole('link', { name: 'Client books' })).not.toHaveAttribute('aria-current', 'page');
  });

  it('opens the Messages page on Conversations and counts the tap with whether something was unread', async () => {
    const { user, router } = portal('/client-books');
    await user.click(await screen.findByTestId('desk-pill-messages'));
    await waitFor(() => expect(locationOf(router)).toContain('view=messages'));
    expect(locationOf(router)).toContain('tab=conversations');
    expect(trackPortal).toHaveBeenCalledWith('accountant_messages_pill_tapped', { unread: true });
  });

  it('opens Templates when conversations are off (the first subtab is Scheduled or Templates as before)', async () => {
    const { user, router } = portal('/client-books', { features: ['accountant_messages'] });
    await user.click(await screen.findByTestId('desk-pill-messages'));
    await waitFor(() => expect(locationOf(router)).toContain('tab=templates'));
    expect(trackPortal).toHaveBeenCalledWith('accountant_messages_pill_tapped', { unread: false });
  });
});

describe('the Messages page', () => {
  it('is titled Messages, carries Send, and counts Conversations and Scheduled on its subtabs', async () => {
    portal('/client-books?view=messages&tab=conversations');
    expect(await screen.findByRole('heading', { level: 1, name: 'Messages' })).toBeInTheDocument();
    expect(screen.getByTestId('send-message-button')).toBeInTheDocument();
    const conversations = await screen.findByTestId('msg-tab-conversations');
    await waitFor(() => expect(conversations).toHaveTextContent('Conversations2'));
    await waitFor(() => expect(screen.getByTestId('msg-tab-scheduled')).toHaveTextContent('Scheduled2'));
    expect(screen.getByTestId('msg-tab-sent')).toHaveTextContent(/^Sent$/);
    expect(screen.getByTestId('msg-tab-templates')).toHaveTextContent(/^Templates$/);
  });

  it('is not a tab of Client books any more: the clients view has no Messages tab or dot', async () => {
    portal('/client-books');
    await screen.findByRole('heading', { level: 1, name: 'Client books' });
    expect(screen.queryByTestId('messages-tab-button')).toBeNull();
    expect(screen.queryByTestId('messages-tab-dot')).toBeNull();
  });

  it('falls back to the clients view when the switch is off, whatever the address says', async () => {
    portal('/client-books?view=messages', { routes: { 'GET /v1/clients/message-settings': () => fail(404, 'NOT_FOUND') } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Client books' })).toBeInTheDocument();
  });
});
