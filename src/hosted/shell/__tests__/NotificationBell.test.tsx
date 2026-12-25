import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { Me } from '../../session/me';

/**
 * MUT-2084: the portal's notification bell. A dot (never a count) while `/v1/me.notificationsUnread`; a press opens one
 * list; a row opens its target and is marked read, which clears the dot. No bell without BUSINESS_HOME.
 */

const EMPTY = ok({ items: [], nextCursor: null });
const THREAD = 'message:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REMINDER = 'reminder:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const person = (opts: { feature?: boolean; unread?: boolean } = {}): Me => {
  const base = me([profile()]);
  const { feature = true, unread = true } = opts;
  return { ...base, user: { ...base.user, features: feature ? ['business_home'] : [] }, ...(feature ? { notificationsUnread: unread } : {}) } as Me;
};

const items = (readIds: string[] = []) => [
  { id: THREAD, kind: 'message', reminderKind: null, profileId: ORG_A, profileName: 'Nour Studio', subject: 'Samir Accounting', at: '2026-12-16T08:00:00.000Z', read: readIds.includes(THREAD), target: { type: 'thread', threadId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', profileId: ORG_A } },
  { id: REMINDER, kind: 'reminder', reminderKind: 'receipts_ready', profileId: ORG_A, profileName: 'Nour Studio', subject: null, at: '2026-12-16T07:00:00.000Z', read: readIds.includes(REMINDER), target: { type: 'receipts', profileId: ORG_A } },
];

function portal(body: Me, list: () => Response | Promise<Response> = () => ok({ items: items() })) {
  const read: string[] = [];
  const api = stubApi({
    'GET /v1/me': () => ok(body.user.features.includes('business_home') ? { ...body, notificationsUnread: body.notificationsUnread === true && read.length < 2 } : body),
    'GET /v1/me/notifications': () => (read.length ? ok({ items: items(read) }) : list()),
    ...Object.fromEntries([THREAD, REMINDER].map((id) => [`POST /v1/me/notifications/${encodeURIComponent(id)}/read`, () => (read.push(id), new Response(null, { status: 204 }))])),
    ...emptyProfileRoutes(),
    'GET /v1/expenses': () => EMPTY,
    'GET /v1/expense-groups': () => EMPTY,
    'GET /v1/conversions': () => EMPTY,
    'GET /v1/summaries/verdict': () => new Promise<Response>(() => {}),
  });
  return { ...renderPortal(`/p/${ORG_A}/expenses`), api, read };
}

describe('the notification bell', () => {
  it('has no bell without business_home', async () => {
    portal(person({ feature: false }));
    await screen.findByRole('link', { name: 'Settings' });
    expect(screen.queryByRole('button', { name: /^Notifications/ })).not.toBeInTheDocument();
  });

  it('shows a dot, not a count, while something is unread, and names it for a screen reader', async () => {
    portal(person());
    const bell = await screen.findByRole('button', { name: 'Notifications, new' });
    expect(within(bell).getByTestId('bell-dot')).toBeInTheDocument();
    expect(bell).toHaveAttribute('aria-haspopup', 'dialog');
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows no dot when nothing is unread', async () => {
    portal(person({ unread: false }));
    const bell = await screen.findByRole('button', { name: 'Notifications' });
    expect(within(bell).queryByTestId('bell-dot')).not.toBeInTheDocument();
  });

  it('opens the list, and Escape closes it with focus back on the bell', async () => {
    const { user } = portal(person());
    const bell = await screen.findByRole('button', { name: 'Notifications, new' });
    await user.click(bell);
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    await within(panel).findByText(/^Message from .Samir Accounting.$/);
    expect(within(panel).getByText('Receipts read')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it('keeps Tab inside the open list, as a dialog does', async () => {
    const { user } = portal(person());
    await user.click(await screen.findByRole('button', { name: 'Notifications, new' }));
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    await within(panel).findByText(/^Message from .Samir Accounting.$/);
    for (let i = 0; i < 4; i += 1) {
      await user.tab();
      expect(screen.getByRole('dialog', { name: 'Notifications' })).toBeInTheDocument();
      expect(panel.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  it('opens a row’s target on its own profile, marks it read and clears the dot once nothing is left', async () => {
    const { user, router, read } = portal(person());
    await user.click(await screen.findByRole('button', { name: 'Notifications, new' }));
    await user.click(await screen.findByRole('button', { name: /Receipts read/ }));
    // MUT-2606: several (no receipt named) open the list of them
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?view=receipts&layout=grid`));
    await waitFor(() => expect(read).toEqual([REMINDER]));
    await user.click(await screen.findByRole('button', { name: 'Notifications, new' }));
    await user.click(await screen.findByRole('button', { name: /Message from .Samir Accounting/ }));
    await waitFor(() => expect(locationOf(router)).toContain('talks='));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByTestId('bell-dot')).not.toBeInTheDocument());
  });

  it('words each row with the approved lines (MUT-2061 copy): the accountant’s name, never a document’s text', async () => {
    const row = (id: string, kind: string, reminderKind: string | null, subject: string | null, target: Record<string, string>) => ({ id, kind, reminderKind, profileId: ORG_A, profileName: 'Nour Studio', subject, at: '2026-12-16T08:00:00.000Z', read: false, target });
    const list = [
      row('inquiry:t2', 'inquiry', null, 'Samir Accounting', { type: 'thread', threadId: 't2', profileId: ORG_A }),
      row('reminder:a', 'reminder', 'accountant_accepted', 'Samir Accounting', { type: 'accountant', profileId: ORG_A }),
      row('reminder:b', 'reminder', 'receipts_asked', '2026-11', { type: 'period', profileId: ORG_A, periodKey: '2026-11' }),
      row('reminder:c', 'reminder', 'period_ready', '2026-11', { type: 'period', profileId: ORG_A, periodKey: '2026-11' }),
      { ...row('request:r1', 'request', null, 'Samir Accounting', { type: 'request', requestId: 'r1' }), profileId: null, profileName: null },
    ];
    const { user } = portal(person(), () => ok({ items: list }));
    await user.click(await screen.findByRole('button', { name: 'Notifications, new' }));
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(await within(panel).findByText(/^.Samir Accounting. asked about a document$/)).toBeInTheDocument();
    expect(within(panel).getByText(/^Invite accepted · .Samir Accounting.$/)).toBeInTheDocument();
    expect(within(panel).getByText('Receipts requested')).toBeInTheDocument();
    expect(within(panel).getByText(/^.Nour Studio.: period ready for review$/)).toBeInTheDocument();
    expect(within(panel).getByText(/^Connection request from .Samir Accounting.$/)).toBeInTheDocument();
  });

  it('says a deleted receipt is deleted (MUT-2606)', async () => {
    const { user } = portal(person(), () => ok({ items: [{ ...items()[1], target: { type: 'receipts', profileId: ORG_A, deleted: true } }] }));
    await user.click(await screen.findByRole('button', { name: 'Notifications, new' }));
    expect(await screen.findByRole('button', { name: /Receipt deleted/ })).toBeInTheDocument();
  });

  it('names the money in a row, and states no amount where the server sent none (MUT-2619)', async () => {
    const row = (id: string, over: Record<string, unknown>) => ({ ...items()[1], id: `reminder:${id}`, ...over });
    const list = [
      row('a', { money: { headline: 'SPENT', amountMinor: '500', currency: 'ILS', party: 'Aroma' } }),
      row('b', { money: { headline: 'TO_CHECK', amountMinor: null, currency: null, party: 'Paz' } }),
      row('c', { reminderKind: 'money_received', money: { headline: 'RECEIVED', amountMinor: '90000', currency: 'ILS', party: 'Dana' } }),
      row('d', { count: 3, money: { headline: 'TO_CHECK', amountMinor: null, currency: null, party: null } }),
    ];
    const { user } = portal(person(), () => ok({ items: list }));
    await user.click(await screen.findByRole('button', { name: 'Notifications, new' }));
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(await within(panel).findByText(/₪5.* spent at .Aroma./)).toBeInTheDocument();
    expect(within(panel).getByText(/^Document from .Paz. to review$/)).toBeInTheDocument();
    expect(within(panel).getByText(/₪900.* collected from .Dana./)).toBeInTheDocument();
    expect(within(panel).getByText('3 documents to review')).toBeInTheDocument();
    // No buttons on a row: each row is itself the one button.
    for (const li of within(panel).getAllByRole('listitem')) expect(within(li).getAllByRole('button')).toHaveLength(1);
  });

  it('offers Mark all read only while something is unread, and it clears the dot (MUT-2619)', async () => {
    let marked = false;
    stubApi({
      'GET /v1/me': () => ok({ ...person(), notificationsUnread: !marked }),
      'GET /v1/me/notifications': () => ok({ items: items(marked ? [THREAD, REMINDER] : []) }),
      'POST /v1/me/notifications/read-all': () => ((marked = true), new Response(null, { status: 204 })),
      ...emptyProfileRoutes(),
      'GET /v1/expenses': () => EMPTY,
      'GET /v1/expense-groups': () => EMPTY,
      'GET /v1/conversions': () => EMPTY,
      'GET /v1/summaries/verdict': () => new Promise<Response>(() => {}),
    });
    const { user } = renderPortal(`/p/${ORG_A}/expenses`);
    await user.click(await screen.findByRole('button', { name: 'Notifications, new' }));
    await user.click(await screen.findByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mark all read' })).not.toBeInTheDocument());
    expect(marked).toBe(true);
    await waitFor(() => expect(screen.queryByTestId('bell-dot')).not.toBeInTheDocument());
  });

  it('says Nothing new when the list is empty', async () => {
    const { user } = portal(person({ unread: false }), () => ok({ items: [] }));
    await user.click(await screen.findByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText('Nothing new')).toBeInTheDocument();
  });

  it('offers Try again when the list fails', async () => {
    const { user } = portal(person(), () => fail(500, 'internal'));
    await user.click(await screen.findByRole('button', { name: 'Notifications, new' }));
    expect(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
