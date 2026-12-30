import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { trackSupport } from '../../analytics/portalAnalytics';
import { resetRequestIdsForTests } from '../requestIds';
import { SUPPORT_DRAFT_KEY } from '../draft';

/**
 * MUT-1384 (epic MUT-1238, alternative 2 "Ask on the page"): Ask for help and the thread are URL-keyed drawers over any
 * page; You › Help lists the person's questions; `/support/<id>` (the mail's link) opens Home with the thread.
 * Through the real portal, /v1 stubbed.
 */

vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackSupport: vi.fn() }));

const THREAD = '44444444-4444-4444-8444-444444444444';
const PAGE = `/p/${ORG_B}/payments`;
const personal = profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null });
const studio = profile({ id: ORG_A, name: 'Nour Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });

function account(extra: Partial<Me> = {}, features: string[] = ['support'], locale: 'en' | 'ar' = 'en'): Me {
  const base = me([personal], locale);
  return { ...base, ...extra, user: { ...base.user, features } } as Me;
}

const row = (over: Record<string, unknown> = {}) => ({
  id: THREAD,
  category: 'money',
  status: 'open',
  replyBy: '2026-12-08T14:00:00.000Z',
  firstReplyAt: null,
  lastMessageAt: '2026-12-08T09:00:00.000Z',
  unread: false,
  createdAt: '2026-12-08T09:00:00.000Z',
  preview: 'The total is off by 40',
  ...over,
});

const thread = (over: Record<string, unknown> = {}) => {
  const rest: Record<string, unknown> = row(over);
  delete rest.preview;
  return {
    ...rest,
    messages: [
      { id: 'm1', from: 'you', staffName: null, fromTeam: false, body: 'The total is off by 40', createdAt: '2026-12-08T09:00:00.000Z' },
      { id: 'm2', from: 'staff', staffName: null, fromTeam: true, body: 'Looking at it now', createdAt: '2026-12-08T10:00:00.000Z' },
      { id: 'm3', from: 'system', staffName: null, fromTeam: false, body: 'attachment_dropped', createdAt: '2026-12-08T10:01:00.000Z' },
    ],
    ...((over.messages ? { messages: over.messages } : {}) as object),
  };
};

function portal(path: string, who: Me = account(), routes: Record<string, Handler> = {}) {
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(who),
    'GET /v1/support/threads': () => ok({ threads: [], nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-08T10:00:00Z') });
  vi.mocked(trackSupport).mockReset();
  resetRequestIdsForTests();
  localStorage.removeItem(SUPPORT_DRAFT_KEY);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('with the desk off (AC1)', () => {
  it('You › Help is Guides only, and a load error has no Ask', async () => {
    portal(`/p/${ORG_B}/settings/help`, account({}, []));
    expect(await screen.findByRole('region', { name: 'Guides' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask for help' })).not.toBeInTheDocument();
  });

  it('opens no drawer from an `?ask` address', async () => {
    portal(`${PAGE}?ask=help`, account({}, []));
    await screen.findByRole('main');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ask for help' })).not.toBeInTheDocument());
  });

  it('a load error offers Retry only', async () => {
    portal(PAGE, account({}, []), { 'GET /v1/payments': () => fail(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask for help' })).not.toBeInTheDocument();
  });
});

describe('You › Help (AC2, AC11)', () => {
  it('offers Ask for help above the guides, and no Your questions without a question', async () => {
    portal(`/p/${ORG_B}/settings/help`);
    expect(await screen.findByRole('button', { name: 'Ask for help' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Guides' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your questions' })).not.toBeInTheDocument();
  });

  it('lists the questions with their state words; an unread one is bold with a dot', async () => {
    portal(`/p/${ORG_B}/settings/help`, account(), {
      'GET /v1/support/threads': () =>
        ok({ threads: [row({ id: THREAD, unread: true, status: 'waiting_on_person' }), row({ id: '55555555-5555-4555-8555-555555555555', category: 'idea', status: 'closed', preview: 'Dark mode' })], nextCursor: null }),
    });
    const list = await screen.findByRole('region', { name: 'Your questions' });
    const rows = within(list).getAllByRole('button');
    expect(rows[0]).toHaveTextContent('Money looks wrong');
    expect(rows[0]).toHaveTextContent('MTB3A support replied');
    expect(rows[0]).toHaveClass('hp-support-row--unread');
    expect(within(rows[0]).getByRole('img', { name: 'New reply' })).toBeInTheDocument();
    expect(rows[1]).toHaveTextContent('Closed');
    expect(rows[1]).toHaveTextContent('Dark mode');
  });

  it('a row opens its thread over the page', async () => {
    const { user, router } = portal(`/p/${ORG_B}/settings/help`, account(), {
      'GET /v1/support/threads': () => ok({ threads: [row()], nextCursor: null }),
      [`GET /v1/support/threads/${THREAD}`]: () => ok(thread()),
      [`POST /v1/support/threads/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
    });
    const list = await screen.findByRole('region', { name: 'Your questions' });
    await user.click(within(list).getByRole('button', { name: /Money looks wrong/ }));
    expect(await screen.findByRole('dialog', { name: 'Money looks wrong' })).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/p/${ORG_B}/settings/help?thread=${THREAD}`);
  });
});

describe('Ask for help (AC3–AC9)', () => {
  const created = (replyBy = '2026-12-09T11:00:00.000Z') => () => ok({ ...thread(), replyBy }, 201);

  it('opens over the page by URL, picks a topic, sends with the context, and shows the reply-by time', async () => {
    const { user, router, api } = portal(`/p/${ORG_B}/settings/help?back=${encodeURIComponent(`/p/${ORG_B}/expenses`)}`, account({ profiles: [personal, studio] }), { 'POST /v1/support/threads': created() });
    await user.click(await screen.findByRole('button', { name: 'Ask for help' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    expect(locationOf(router)).toContain('ask=help');
    expect(trackSupport).toHaveBeenCalledWith('support_ask_opened', { door: 'help' });
    const topics = within(dialog).getAllByRole('button').filter((b) => b.classList.contains('hp-support-topic'));
    expect(topics.map((b) => b.textContent)).toEqual(['Sign-in', 'Money looks wrong', 'Tax Authority', 'Account security', 'How do I…', 'Plan and payment', 'Idea', 'Something else']);
    await user.click(within(dialog).getByRole('button', { name: 'Money looks wrong' }));
    expect(within(dialog).getByRole('button', { name: /Change the topic/ })).toHaveTextContent('Money looks wrong');
    expect(within(dialog).getByText('Screen, plan and app version are attached')).toBeInTheDocument();
    const send = within(dialog).getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox', { name: 'Your message' }), 'The total is off by 40');
    await user.click(send);
    expect(await within(dialog).findByRole('heading', { name: 'Received' })).toBeInTheDocument();
    expect(within(dialog).getByText('Reply by tomorrow 13:00')).toBeInTheDocument();
    const post = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/support/threads')!;
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
    expect(post.body).toMatchObject({ category: 'money', body: 'The total is off by 40', profileId: ORG_B, context: { platform: 'web', route: '/p/$profileId/expenses', screen: 'expenses' } });
    expect(JSON.stringify(post.body)).not.toContain(ORG_B + '/');
    expect(trackSupport).toHaveBeenCalledWith('support_message_sent', { door: 'help', category: 'money', has_context: true });
    expect(localStorage.getItem(SUPPORT_DRAFT_KEY)).toBeNull();
  });

  it('Remove sends context null; Undo brings it back; no confirm', async () => {
    const { user, api } = portal(`${PAGE}?ask=help&askCategory=money`, account(), { 'POST /v1/support/threads': created() });
    const dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(within(dialog).getByText('Nothing attached')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(within(dialog).getByText('Screen, plan and app version are attached')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Your message' }), 'Hi');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    await within(dialog).findByRole('heading', { name: 'Received' });
    const post = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/support/threads')!;
    expect((post.body as { context: unknown }).context).toBeNull();
    expect(trackSupport).toHaveBeenCalledWith('support_message_sent', { door: 'help', category: 'money', has_context: false });
  });

  it('tapping the line shows the exact values', async () => {
    const { user } = portal(`${PAGE}?ask=help&askCategory=money`);
    const dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    await user.click(within(dialog).getByRole('button', { name: 'Screen, plan and app version are attached' }));
    const details = within(dialog).getByRole('group', { name: 'What we send with your message' });
    expect(details).toHaveTextContent('owed');
    expect(details).toHaveTextContent('App version');
  });

  it('keeps the draft on this device when closed', async () => {
    const { user, router } = portal(`${PAGE}?ask=help&askCategory=money`);
    let dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Your message' }), 'Half written');
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ask for help' })).not.toBeInTheDocument());
    await router.navigate({ to: PAGE, search: { ask: 'help' } as never });
    dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    expect(within(dialog).getByRole('textbox', { name: 'Your message' })).toHaveValue('Half written');
  });

  it('offline: not sent, draft kept, Retry sends with the same key', async () => {
    let calls = 0;
    const { user, api } = portal(`${PAGE}?ask=help&askCategory=money`, account(), {
      'POST /v1/support/threads': () => {
        calls += 1;
        if (calls === 1) throw new TypeError('Failed to fetch');
        return created()();
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Your message' }), 'Hi');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText("Not sent. You're offline.")).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Your message' })).toHaveValue('Hi');
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }));
    await within(dialog).findByRole('heading', { name: 'Received' });
    const keys = api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/support/threads').map((c) => c.headers.get('Idempotency-Key'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('a server error says Not sent; too many says when to try again', async () => {
    let status = 500;
    const { user } = portal(`${PAGE}?ask=help&askCategory=money`, account(), {
      'POST /v1/support/threads': () => (status === 500 ? fail(500, 'INTERNAL') : fail(429, 'RATE_LIMITED', null, { 'Retry-After': '600' })),
    });
    const dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Your message' }), 'Hi');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText('Not sent.')).toBeInTheDocument();
    status = 429;
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(await within(dialog).findByText(/Too many messages\. Try again at \d\d:\d\d/)).toBeInTheDocument();
  });
});

describe('the doors (AC10)', () => {
  it('a load error offers Ask for help, carrying that request’s id', async () => {
    const { user, router } = portal(PAGE, account(), { 'GET /v1/payments': () => fail(500, 'INTERNAL') });
    await user.click(await screen.findByRole('button', { name: 'Ask for help' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    expect(locationOf(router)).toContain('askError=req-test');
    await user.click(within(dialog).getByRole('button', { name: 'Money looks wrong' }));
    await user.click(within(dialog).getByRole('button', { name: 'Screen, error, plan and app version are attached' }));
    expect(within(dialog).getByRole('group', { name: 'What we send with your message' })).toHaveTextContent('req-test');
    expect(trackSupport).toHaveBeenCalledWith('support_ask_opened', { door: 'error' });
  });
});

describe('the thread (AC12, AC13)', () => {
  const routes = (over: Record<string, unknown> = {}): Record<string, Handler> => ({
    [`GET /v1/support/threads/${THREAD}`]: () => ok(thread(over)),
    [`POST /v1/support/threads/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
  });

  it('shows the bubbles with the team’s name and the system line, and marks it seen once', async () => {
    const { api } = portal(`${PAGE}?thread=${THREAD}`, account(), routes({ unread: true }));
    const dialog = await screen.findByRole('dialog', { name: 'Money looks wrong' });
    expect(await within(dialog).findByText('Looking at it now')).toBeInTheDocument();
    expect(within(dialog).getByText('MTB3A support')).toBeInTheDocument();
    expect(within(dialog).getByText("Attachments aren't kept.")).toBeInTheDocument();
    expect(within(dialog).getByText('Reply by today 16:00')).toBeInTheDocument();
    await waitFor(() => expect(api.count(`POST /v1/support/threads/${THREAD}/seen`)).toBe(1));
    expect(trackSupport).toHaveBeenCalledWith('support_reply_seen', {});
  });

  it('a staff name shows where the desk sends one', async () => {
    portal(`${PAGE}?thread=${THREAD}`, account(), routes({ messages: [{ id: 'm2', from: 'staff', staffName: 'Sara', fromTeam: false, body: 'Hi', createdAt: '2026-12-08T10:00:00.000Z' }] }));
    const dialog = await screen.findByRole('dialog', { name: 'Money looks wrong' });
    expect(await within(dialog).findByText('Sara')).toBeInTheDocument();
  });

  it('answers on the thread with a key', async () => {
    const { user, api } = portal(`${PAGE}?thread=${THREAD}`, account(), { ...routes(), [`POST /v1/support/threads/${THREAD}/messages`]: () => ok(thread(), 201) });
    const dialog = await screen.findByRole('dialog', { name: 'Money looks wrong' });
    await user.type(await within(dialog).findByRole('textbox', { name: 'Reply' }), 'Thanks');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.count(`POST /v1/support/threads/${THREAD}/messages`)).toBe(1));
    const post = api.calls.find((c) => c.url.pathname.endsWith('/messages'))!;
    expect(post.body).toEqual({ body: 'Thanks' });
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('closed: Ask again opens Ask with the same topic', async () => {
    const { user, router } = portal(`${PAGE}?thread=${THREAD}`, account(), routes({ status: 'closed' }));
    const dialog = await screen.findByRole('dialog', { name: 'Money looks wrong' });
    expect(within(dialog).queryByRole('textbox', { name: 'Reply' })).not.toBeInTheDocument();
    await user.click(await within(dialog).findByRole('button', { name: 'Ask again' }));
    const ask = await screen.findByRole('dialog', { name: 'Ask for help' });
    expect(within(ask).getByRole('button', { name: /Change the topic/ })).toHaveTextContent('Money looks wrong');
    expect(locationOf(router)).toContain('askCategory=money');
  });

  it('someone else’s or an unknown thread goes to Your questions', async () => {
    const { router } = portal(`${PAGE}?thread=${THREAD}`, account(), { [`GET /v1/support/threads/${THREAD}`]: () => fail(404, 'NOT_FOUND') });
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}/settings/help`));
  });
});

describe('the mail’s link (AC15)', () => {
  it('/support/<id> opens Home with the thread', async () => {
    const { router } = portal(`/support/${THREAD}`, account(), {
      [`GET /v1/support/threads/${THREAD}`]: () => ok(thread()),
      [`POST /v1/support/threads/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
    });
    expect(await screen.findByRole('dialog', { name: 'Money looks wrong' })).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/p/${ORG_B}?thread=${THREAD}`);
  });

  it('without a profile it opens You › Help with the thread', async () => {
    const { router } = portal(`/support/${THREAD}`, { ...account(), profiles: [] } as Me, {
      [`GET /v1/support/threads/${THREAD}`]: () => ok(thread()),
      [`POST /v1/support/threads/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
    });
    await waitFor(() => expect(locationOf(router)).toBe(`/settings/help?thread=${THREAD}`));
  });
});

describe('the reply dot (AC14)', () => {
  it('shows on the You island and the Help tab from /v1/me', async () => {
    portal(`/p/${ORG_B}/you/account`, account({ supportUnread: true }));
    const island = await screen.findByRole('link', { name: /^Settings/ });
    expect(within(island).getByRole('img', { name: /./ })).toBeInTheDocument();
    const help = await within(await screen.findByRole('navigation', { name: 'Settings' })).findByRole('link', { name: /Help/ });
    expect(help.querySelector('.hp-section-tab-dot')).not.toBeNull();
  });

  it('no dot when /v1/me says nothing is unread, without asking for the list', async () => {
    const { api } = portal(PAGE, account({ supportUnread: false }));
    const island = await screen.findByRole('link', { name: /^Settings/ });
    expect(island.querySelector('.hp-island-dot')).toBeNull();
    expect(api.count('GET /v1/support/threads')).toBe(0);
  });

  it('no dot with the desk off', async () => {
    portal(PAGE, account({ supportUnread: true }, []));
    const island = await screen.findByRole('link', { name: /^Settings/ });
    expect(island.querySelector('.hp-island-dot')).toBeNull();
  });
});

describe('Arabic (AC17)', () => {
  it('reads right to left with Arabic words and the Arabic help icon', async () => {
    portal(`/p/${ORG_B}/settings/help`, account({}, ['support'], 'ar'));
    const ask = await screen.findByRole('button', { name: 'اطلب المساعدة' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(ask.querySelector('[data-icon="help-ar"]')).not.toBeNull();
  });
});

describe('the save-failure door (AC10c)', () => {
  const EXPENSE_NEW = `/p/${ORG_B}/expenses?newExpense=1`;
  const categories = { items: [{ id: 'cat-1', name: 'Software', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] };
  const failingSave = { 'GET /v1/expense-categories': () => ok(categories), 'POST /v1/expenses': () => fail(503, 'INTERNAL') };

  it('an expense that did not save offers Ask for help, which opens Ask with that request’s id attached', async () => {
    const { user, router } = portal(EXPENSE_NEW, account(), failingSave);
    await user.type(await screen.findByPlaceholderText('0.00'), '12.50');
    await user.selectOptions(await screen.findByDisplayValue('Choose a category'), 'cat-1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const banner = await screen.findByRole('alert');
    await user.click(within(banner).getByRole('button', { name: 'Ask for help' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ask for help' });
    expect(locationOf(router)).toContain('askError=req-test');
    await user.click(within(dialog).getByRole('button', { name: 'Money looks wrong' }));
    await user.click(within(dialog).getByRole('button', { name: 'Screen, error, plan and app version are attached' }));
    expect(within(dialog).getByRole('group', { name: 'What we send with your message' })).toHaveTextContent('req-test');
    expect(trackSupport).toHaveBeenCalledWith('support_ask_opened', { door: 'error' });
  });

  it('offers no Ask where the desk is off', async () => {
    const { user } = portal(EXPENSE_NEW, account({}, []), failingSave);
    await user.type(await screen.findByPlaceholderText('0.00'), '12.50');
    await user.selectOptions(await screen.findByDisplayValue('Choose a category'), 'cat-1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Saving…' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Ask for help' })).toBeNull();
  });
});
