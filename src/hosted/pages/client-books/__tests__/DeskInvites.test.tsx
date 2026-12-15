import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { AccountantInviteRow } from '../../../api/client';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal, countPublicPage: vi.fn() }));

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): the desk's Invites tab (both directions in one table, filters, the row's one
 * action) and Invite a client (the send drawer: validation, the sent pane, the 429's wait, the approval gate).
 */
const ID_IN = 'a1111111-1111-4111-8111-111111111111';
const ID_OUT = 'b2222222-2222-4222-8222-222222222222';
const ID_EXPIRED = 'c3333333-3333-4333-8333-333333333333';
const ID_DECLINED = 'd4444444-4444-4444-8444-444444444444';
const ID_DONE = 'e5555555-5555-4555-8555-555555555555';

const row = (over: Partial<AccountantInviteRow>): AccountantInviteRow => ({
  id: ID_OUT, direction: 'outgoing', name: 'hiba@example.ps', email: 'hiba@example.ps', profileNames: [], status: 'pending',
  createdAt: '2026-12-14T09:00:00.000Z', expiresAt: '2026-12-28T09:00:00.000Z', respondedAt: null, ...over,
});
const INVITES: AccountantInviteRow[] = [
  row({ id: ID_IN, direction: 'incoming', name: 'Noa Levi', email: 'noa@studio.il', profileNames: ['Noa Studio'], createdAt: '2026-12-13T09:00:00.000Z' }),
  row({ id: ID_OUT, name: 'hiba@example.ps', email: 'hiba@example.ps' }),
  row({ id: ID_EXPIRED, name: 'sami@example.ps', email: 'sami@example.ps', status: 'expired', createdAt: '2026-11-20T09:00:00.000Z', expiresAt: '2026-12-04T09:00:00.000Z' }),
  row({ id: ID_DECLINED, name: 'mahmoud@example.ps', email: 'mahmoud@example.ps', status: 'declined', createdAt: '2026-12-01T09:00:00.000Z', respondedAt: '2099-01-01T09:00:00.000Z' }),
  row({ id: ID_DONE, name: 'Amal Haddad', email: 'amal@example.ps', status: 'accepted', createdAt: '2026-11-25T09:00:00.000Z', respondedAt: '2026-11-26T09:00:00.000Z' }),
];

function desk(path = '/client-books?view=invites', { on = true, approved = true, items = INVITES, routes = {} as Record<string, Handler> } = {}) {
  const person = me([profile({ owned: true, isPersonalDefault: true, type: 'PERSONAL' })]);
  const api = stubApi({
    'GET /v1/me': () => ok({ ...person, user: { ...person.user, features: on ? ['accountant_requests'] : [], roles: { business: false, accountant: true } } }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [] }),
    'GET /v1/accountant/customers': () => (approved ? ok({ items: [], nextBefore: null }) : fail(403, 'ACCOUNTANT_NOT_APPROVED')),
    'GET /v1/clients/requests': () => ok({ items, nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const rowOf = (table: HTMLElement, text: string) => within(table).getAllByRole('row').find((r) => r.textContent?.includes(text))!;

describe('the Invites tab', () => {
  it('counts what waits in its name (2: the invite to answer and the request sent) and shows both directions in one table, what waits first', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Invites' });
    expect(screen.getByRole('tab', { name: /Invites/ })).toHaveTextContent('Invites · 2');
    const names = within(table).getAllByRole('row').slice(1).map((r) => r.textContent ?? '');
    expect(names[0]).toContain('Noa Levi');
    expect(names[0]).toContain('Noa Studio');
    expect(names[1]).toContain('hiba@example.ps');
    expect(table).toHaveTextContent('Amal Haddad');
    expect(rowOf(table, 'Noa Levi')).toHaveTextContent('Invited you');
    expect(rowOf(table, 'hiba@example.ps')).toHaveTextContent('Waiting for reply · Ends');
  });

  it('shows a chip only for a declined or expired request; the rest are plain words', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Invites' });
    expect(rowOf(table, 'sami@example.ps')).toHaveTextContent('Expired');
    expect(rowOf(table, 'mahmoud@example.ps')).toHaveTextContent('Declined');
    expect(rowOf(table, 'Amal Haddad')).toHaveTextContent('Accepted');
    expect(rowOf(table, 'Amal Haddad').querySelector('.badge, [class*="badge"]')).toBeNull();
  });

  it('filters All · Waiting for you · Sent, with counts', async () => {
    const { user } = desk();
    const table = await screen.findByRole('table', { name: 'Invites' });
    const chips = screen.getByRole('group', { name: 'Show' });
    expect(within(chips).getByRole('button', { name: /All/ })).toHaveTextContent('5');
    expect(within(chips).getByRole('button', { name: /Waiting for you/ })).toHaveTextContent('1');
    await user.click(within(chips).getByRole('button', { name: /Waiting for you/ }));
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(table).toHaveTextContent('Noa Levi');
    await user.click(within(chips).getByRole('button', { name: /Sent/ }));
    expect(screen.getByRole('table', { name: 'Invites' })).not.toHaveTextContent('Noa Levi');
    expect(within(screen.getByRole('table', { name: 'Invites' })).getAllByRole('row')).toHaveLength(5);
  });

  it('opens the row a mail link names', async () => {
    desk(`/client-books?view=invites&invite=${ID_IN}`);
    const table = await screen.findByRole('table', { name: 'Invites' });
    expect(rowOf(table, 'Noa Levi')).toHaveClass('hp-row-open');
    expect(rowOf(table, 'hiba@example.ps')).not.toHaveClass('hp-row-open');
  });

  it('says so when there are none, with the button that sends one', async () => {
    desk('/client-books?view=invites', { items: [] });
    expect(await screen.findByRole('heading', { name: 'No invites' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Invite a client' }).length).toBeGreaterThan(1);
  });

  it('is not there while the server’s switch is off: no tab, no button, and the link falls back to the clients', async () => {
    desk('/client-books?view=invites', { on: false });
    await screen.findByRole('heading', { name: 'No clients yet' });
    expect(screen.queryByRole('tab', { name: /Invites/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite a client' })).toBeNull();
  });

  it('is the tab’s own for an accountant the operator has not approved: no Invite a client', async () => {
    desk('/client-books?view=invites', { approved: false });
    await screen.findByRole('table', { name: 'Invites' });
    expect(screen.queryByRole('button', { name: 'Invite a client' })).toBeNull();
  });
});

describe('the row’s one action', () => {
  it('accepts an invite that waits for the accountant, and counts it', async () => {
    const posts: string[] = [];
    const { user } = desk('/client-books?view=invites', { routes: { [`POST /v1/clients/invites/${ID_IN}/accept`]: () => (posts.push('accept'), ok({ profileId: 'p', name: 'Noa Studio' })) } });
    const table = await screen.findByRole('table', { name: 'Invites' });
    await user.click(within(rowOf(table, 'Noa Levi')).getByRole('button', { name: /Accept/ }));
    await waitFor(() => expect(posts).toEqual(['accept']));
    expect(trackPortal).toHaveBeenCalledWith('accountant_invite_answered', { answer: 'accepted', where: 'desk' });
  });

  it('declines it, and counts it', async () => {
    const posts: string[] = [];
    const { user } = desk('/client-books?view=invites', { routes: { [`POST /v1/clients/invites/${ID_IN}/decline`]: () => (posts.push('decline'), new Response(null, { status: 204 })) } });
    const table = await screen.findByRole('table', { name: 'Invites' });
    await user.click(within(rowOf(table, 'Noa Levi')).getByRole('button', { name: /Decline/ }));
    await waitFor(() => expect(posts).toEqual(['decline']));
    expect(trackPortal).toHaveBeenCalledWith('accountant_invite_answered', { answer: 'declined', where: 'desk' });
  });

  it('cancels a request the accountant sent, with a calm toast', async () => {
    const posts: string[] = [];
    const { user } = desk('/client-books?view=invites', { routes: { [`POST /v1/clients/requests/${ID_OUT}/cancel`]: () => (posts.push('cancel'), ok(row({ status: 'cancelled' }))) } });
    const table = await screen.findByRole('table', { name: 'Invites' });
    await user.click(within(rowOf(table, 'hiba@example.ps')).getByRole('button', { name: /Cancel invite/ }));
    await waitFor(() => expect(posts).toEqual(['cancel']));
    expect(await screen.findByText('Invite cancelled')).toBeInTheDocument();
  });

  it('sends an expired one again, counted as a resend', async () => {
    const posts: string[] = [];
    const { user } = desk('/client-books?view=invites', { routes: { [`POST /v1/clients/requests/${ID_EXPIRED}/resend`]: () => (posts.push('resend'), ok(row({ id: ID_EXPIRED }))) } });
    const table = await screen.findByRole('table', { name: 'Invites' });
    await user.click(within(rowOf(table, 'sami@example.ps')).getByRole('button', { name: /Send again/ }));
    await waitFor(() => expect(posts).toEqual(['resend']));
    expect(trackPortal).toHaveBeenCalledWith('accountant_request_sent', { resend: true });
  });

  it('keeps a declined request off until its cool-off day, which the row names', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Invites' });
    const button = within(rowOf(table, 'mahmoud@example.ps')).getByRole('button', { name: /Send again after/ });
    expect(button).toBeDisabled();
  });

  it('offers nothing on an accepted row', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Invites' });
    expect(within(rowOf(table, 'Amal Haddad')).queryAllByRole('button')).toHaveLength(0);
  });
});

describe('Invite a client', () => {
  async function open(user: ReturnType<typeof desk>['user']) {
    await user.click((await screen.findAllByRole('button', { name: 'Invite a client' }))[0]!);
    return screen.findByRole('dialog', { name: 'Invite a client' });
  }

  it('is the desk’s primary button beside Add client, and opens the drawer over the tab', async () => {
    const { user, router } = desk();
    const dialog = await open(user);
    expect(locationOf(router)).toContain('inviteClient=true');
    expect(locationOf(router)).toContain('view=invites');
    expect(within(dialog).getByLabelText('Email')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Message (optional)')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add client' }).length).toBeGreaterThan(0);
  });

  it('asks for a real address, and refuses the accountant’s own', async () => {
    const { user } = desk();
    const dialog = await open(user);
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText('Required')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Email'), 'not-an-address');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText('Check the email')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Email'));
    await user.type(within(dialog).getByLabelText('Email'), 'Nour@Firm.ps');
    expect(within(dialog).getByText("That's your own address.")).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  it('sends the address and the note once, and answers with where it went and the one way back', async () => {
    const posts: { body: unknown; key: string | null }[] = [];
    const { user } = desk('/client-books?view=invites', { routes: { 'POST /v1/clients/requests': (req) => (posts.push({ body: req.body, key: req.headers.get('Idempotency-Key') }), ok({ id: ID_OUT, status: 'pending' }, 202)) } });
    const dialog = await open(user);
    await user.type(within(dialog).getByLabelText('Email'), 'Amal@Example.PS');
    await user.type(within(dialog).getByLabelText('Message (optional)'), 'Hello Amal');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByRole('heading', { name: /Sent to/ })).toHaveTextContent('amal@example.ps');
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({ email: 'amal@example.ps', note: 'Hello Amal' });
    expect(posts[0]!.key).toBeTruthy();
    expect(trackPortal).toHaveBeenCalledWith('accountant_request_sent', { resend: false });
    expect(within(dialog).getByRole('button', { name: 'Cancel invite' })).toBeInTheDocument();
  });

  it('takes a typo back with Cancel invite', async () => {
    const cancels: string[] = [];
    const { user } = desk('/client-books?view=invites', {
      routes: {
        'POST /v1/clients/requests': () => ok({ id: ID_OUT, status: 'pending' }, 202),
        [`POST /v1/clients/requests/${ID_OUT}/cancel`]: () => (cancels.push('x'), ok(row({ status: 'cancelled' }))),
      },
    });
    const dialog = await open(user);
    await user.type(within(dialog).getByLabelText('Email'), 'amal@exmaple.ps');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Cancel invite' }));
    await waitFor(() => expect(cancels).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Invite a client' })).toBeNull());
  });

  it('names the wait when the limits answer 429, and keeps what was typed', async () => {
    const { user } = desk('/client-books?view=invites', { routes: { 'POST /v1/clients/requests': () => fail(429, 'RATE_LIMITED', { retryAfterSeconds: 7200 }, { 'Retry-After': '7200' }) } });
    const dialog = await open(user);
    await user.type(within(dialog).getByLabelText('Email'), 'amal@example.ps');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Invite limit reached\. Try again after .+\d{2}:\d{2}/);
    expect(within(dialog).getByLabelText('Email')).toHaveValue('amal@example.ps');
    expect(trackPortal).not.toHaveBeenCalledWith('accountant_request_sent', expect.anything());
  });

  it('refuses a throwaway address in words', async () => {
    const { user } = desk('/client-books?view=invites', { routes: { 'POST /v1/clients/requests': () => fail(422, 'VALIDATION_FAILED', { reason: 'ADDRESS_REFUSED' }) } });
    const dialog = await open(user);
    await user.type(within(dialog).getByLabelText('Email'), 'amal@mailinator.com');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Use the client');
  });

  it('notes an address that already has a request waiting', async () => {
    const { user } = desk();
    const dialog = await open(user);
    await user.type(within(dialog).getByLabelText('Email'), 'hiba@example.ps');
    expect(within(dialog).getByText('You have an invite waiting for this address')).toBeInTheDocument();
  });

  it('does not open for an accountant the operator has not approved', async () => {
    desk('/client-books?view=invites&inviteClient=true', { approved: false });
    await screen.findByRole('table', { name: 'Invites' });
    expect(screen.queryByRole('dialog', { name: 'Invite a client' })).toBeNull();
  });
});
