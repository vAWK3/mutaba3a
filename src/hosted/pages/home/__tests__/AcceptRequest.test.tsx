import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { AccountantGrantList, ReceivedAccountantRequest } from '../../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal, countPublicPage: vi.fn() }));

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): the client's side. One card at the top of Home for each request waiting for them,
 * and the accept drawer (`?request=<id>`, over the current page): their own profiles to tick, already-shared and full
 * ones shown but not tickable, Accept and Decline, each counted.
 */
const REQ = 'f1111111-1111-4111-8111-111111111111';
const REQ_2 = 'f2222222-2222-4222-8222-222222222222';
const PERSONAL = 'a0000000-0000-4000-8000-000000000003';
const THIRD = 'a0000000-0000-4000-8000-000000000004';

const request = (over: Partial<ReceivedAccountantRequest> = {}): ReceivedAccountantRequest => ({
  id: REQ, accountant: { name: 'Nassar Accounting', email: 'rana@nassar.ps' }, note: 'Hello Amal, this is our office.', createdAt: '2026-12-14T09:00:00.000Z', expiresAt: '2026-12-28T09:00:00.000Z', ...over,
});
const grants = (items: AccountantGrantList['items'] = [], limit = 3): AccountantGrantList => ({ items, limit });
const grant = (email: string, status: AccountantGrantList['items'][number]['status']) => ({ id: `${email}-${status}`, email, name: null, status, invitedAt: '2026-12-01T09:00:00.000Z', expiresAt: '2026-12-15T09:00:00.000Z', acceptedAt: null, lastViewedAt: null });

const BAKERY = profile({ id: ORG_A, name: 'Amal Bakery', owned: true, type: 'BUSINESS', writerOfRecord: null });
const STUDIO = profile({ id: ORG_B, name: 'Amal Design', owned: true, type: 'BUSINESS', writerOfRecord: null });
const SELF = profile({ id: PERSONAL, name: 'Personal', owned: true, isPersonalDefault: true, type: 'PERSONAL', writerOfRecord: null });
const NOT_OURS = profile({ id: THIRD, name: 'Sami Cafe', owned: false, type: 'BUSINESS', writerOfRecord: null });

interface World {
  profiles?: ReturnType<typeof profile>[];
  on?: boolean;
  requests?: ReceivedAccountantRequest[];
  accountants?: Record<string, AccountantGrantList>;
  routes?: Record<string, Handler>;
}

function portal(path: string, world: World = {}) {
  const profiles = world.profiles ?? [BAKERY];
  const person = me(profiles);
  let waiting = world.requests ?? [request()];
  const accountants = Object.fromEntries(profiles.map((p) => [`GET /v1/profiles/${p.id}/accountants`, (() => ok(world.accountants?.[p.id] ?? grants())) as Handler]));
  const api = stubApi({
    'GET /v1/me': () => ok({ ...person, user: { ...person.user, features: world.on === false ? [] : ['accountant_requests'] } }),
    ...emptyProfileRoutes(),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    'GET /v1/me/accountant-requests': () => ok({ items: waiting }),
    ...accountants,
    [`POST /v1/me/accountant-requests/${REQ}/accept`]: (req) => {
      const ids = (req.body as { profileIds: string[] }).profileIds;
      waiting = waiting.filter((r) => r.id !== REQ);
      return ok({ granted: ids.map((profileId) => ({ profileId })), skipped: [] });
    },
    [`POST /v1/me/accountant-requests/${REQ}/decline`]: () => {
      waiting = waiting.filter((r) => r.id !== REQ);
      return new Response(null, { status: 204 });
    },
    ...world.routes,
  });
  return { ...renderPortal(path), api };
}

const HOME = `/p/${ORG_A}`;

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

describe('the card at the top of Home', () => {
  it('names who asks, shows when it ends, and opens the drawer with View', async () => {
    const { user, router } = portal(HOME);
    const card = await screen.findByTestId('accountant-request-card');
    expect(within(card).getByRole('heading', { name: /Connection request from .*Nassar Accounting/ })).toBeInTheDocument();
    expect(card).toHaveTextContent('rana@nassar.ps');
    expect(card).toHaveTextContent('Ends');
    await user.click(within(card).getByRole('button', { name: 'View' }));
    expect(await screen.findByRole('dialog', { name: /Connection request from/ })).toBeInTheDocument();
    expect(locationOf(router)).toContain(`request=${REQ}`);
  });

  it('is one card for each request', async () => {
    portal(HOME, { requests: [request(), request({ id: REQ_2, accountant: { name: 'Haddad & Co', email: 'office@haddad.ps' } })] });
    expect(await screen.findAllByTestId('accountant-request-card')).toHaveLength(2);
  });

  it('is not there while the server’s switch is off, nor with nothing waiting', async () => {
    portal(HOME, { on: false });
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    expect(screen.queryByTestId('accountant-request-card')).toBeNull();
    cleanup();
    const { api } = portal(HOME, { requests: [] });
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/me/accountant-requests')).toBe(true));
    expect(screen.queryByTestId('accountant-request-card')).toBeNull();
  });
});

describe('the accept drawer', () => {
  it('shows who is asking, their note as a quote, and one profile to choose from already ticked', async () => {
    portal(`${HOME}?request=${REQ}`);
    const dialog = await screen.findByRole('dialog', { name: /Connection request from/ });
    expect(await within(dialog).findByRole('checkbox', { name: /Amal Bakery/ })).toBeChecked();
    expect(dialog).toHaveTextContent('rana@nassar.ps');
    expect(dialog.querySelector('blockquote')).toHaveTextContent('Hello Amal, this is our office.');
    expect(within(dialog).getByRole('button', { name: 'Accept' })).toBeEnabled();
  });

  it('lists only the person’s own profiles, businesses first, Personal last, none ticked when there are several', async () => {
    const { user } = portal(`${HOME}?request=${REQ}`, { profiles: [SELF, BAKERY, STUDIO, NOT_OURS] });
    const dialog = await screen.findByRole('dialog', { name: /Connection request from/ });
    await within(dialog).findByRole('checkbox', { name: /Amal Bakery/ });
    const boxes = within(dialog).getAllByRole('checkbox');
    expect(boxes.map((box) => box.closest('label')?.textContent)).toEqual(['Amal Bakery', 'Amal Design', 'Personal']);
    boxes.forEach((box) => expect(box).not.toBeChecked());
    expect(within(dialog).getByRole('button', { name: 'Accept' })).toBeDisabled();
    await user.click(boxes[0]!);
    expect(within(dialog).getByRole('button', { name: 'Accept' })).toBeEnabled();
  });

  it('shows a profile already shared with this accountant, and one that holds the most, but cannot be ticked', async () => {
    portal(`${HOME}?request=${REQ}`, {
      profiles: [BAKERY, STUDIO, SELF],
      accountants: {
        [ORG_A]: grants([grant('Rana@Nassar.ps', 'active')]),
        [ORG_B]: grants([grant('a@x.ps', 'active'), grant('b@x.ps', 'pending'), grant('c@x.ps', 'active')]),
      },
    });
    const dialog = await screen.findByRole('dialog', { name: /Connection request from/ });
    const bakery = await within(dialog).findByRole('checkbox', { name: /Amal Bakery/ });
    await waitFor(() => expect(bakery).toBeDisabled());
    expect(bakery.closest('label')).toHaveTextContent('Shared');
    const design = within(dialog).getByRole('checkbox', { name: /Amal Design/ });
    expect(design).toBeDisabled();
    expect(design.closest('label')).toHaveTextContent('Full');
    // Personal is the only one left to choose from: it starts ticked.
    expect(within(dialog).getByRole('checkbox', { name: /Personal/ })).toBeChecked();
  });

  it('accepts the ticked profiles, counts it, says what is shared, and the card goes', async () => {
    const bodies: unknown[] = [];
    const { user } = portal(`${HOME}?request=${REQ}`, {
      profiles: [BAKERY, STUDIO],
      routes: { [`POST /v1/me/accountant-requests/${REQ}/accept`]: (req) => (bodies.push(req.body), ok({ granted: [{ profileId: ORG_A }, { profileId: ORG_B }], skipped: [] })) },
    });
    const dialog = await screen.findByRole('dialog', { name: /Connection request from/ });
    await user.click(await within(dialog).findByRole('checkbox', { name: /Amal Bakery/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Amal Design/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(bodies).toEqual([{ profileIds: [ORG_A, ORG_B] }]));
    expect(trackPortal).toHaveBeenCalledWith('accountant_request_answered', { answer: 'accepted', profiles: 'several' });
    expect(await screen.findByText(/2 profiles shared with/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Connection request from/ })).toBeNull());
  });

  it('counts one profile as one, and names it in the toast', async () => {
    const { user } = portal(`${HOME}?request=${REQ}`);
    const dialog = await screen.findByRole('dialog', { name: /Connection request from/ });
    await within(dialog).findByRole('checkbox', { name: /Amal Bakery/ });
    await user.click(within(dialog).getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText(/Amal Bakery.* is shared with/)).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('accountant_request_answered', { answer: 'accepted', profiles: 'one' });
  });

  it('declines, counts it, and the card goes', async () => {
    const { user } = portal(`${HOME}?request=${REQ}`);
    const dialog = await screen.findByRole('dialog', { name: /Connection request from/ });
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Request declined')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('accountant_request_answered', { answer: 'declined' });
    await waitFor(() => expect(screen.queryByTestId('accountant-request-card')).toBeNull());
  });

  it('stays open with a plain error when the answer does not go through, and counts nothing', async () => {
    const { user } = portal(`${HOME}?request=${REQ}`, { routes: { [`POST /v1/me/accountant-requests/${REQ}/accept`]: () => fail(500, 'INTERNAL') } });
    const dialog = await screen.findByRole('dialog', { name: /Connection request from/ });
    await within(dialog).findByRole('checkbox', { name: /Amal Bakery/ });
    await user.click(within(dialog).getByRole('button', { name: 'Accept' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(trackPortal).not.toHaveBeenCalled();
  });

  it('says the request has ended when it is not among theirs (answered, expired, cancelled, another account’s)', async () => {
    const { user } = portal(`${HOME}?request=${REQ_2}`);
    const dialog = await screen.findByRole('dialog', { name: 'This request has ended' });
    await user.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens from the mail’s link at the root, over the profile it lands on', async () => {
    const { router } = portal(`/?request=${REQ}`);
    expect(await screen.findByRole('dialog', { name: /Connection request from/ })).toBeInTheDocument();
    expect(locationOf(router)).toContain(`/p/${ORG_A}`);
    expect(locationOf(router)).toContain(`request=${REQ}`);
  });
});
