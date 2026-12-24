import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import type { Me } from '../../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { resetCameFrom } from '../../nav/cameFrom';
import { forgetOrigin } from '../searchReturn';
import type { SearchItem, SearchKind } from '../searchRules';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2546: the search through the real router and frame. What may be found is the server's (routes-search.test.ts). */
const NAV = ['portal_nav', 'quotes', 'cheques', 'projects_v2'];
const EMPTY = () => ok({ items: [], nextCursor: null });
const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const studio = profile({ id: ORG_A, name: 'Rimal Studio', type: 'BUSINESS', writerOfRecord: null });
const law = profile({ id: ORG_B, name: 'Nasser Law', type: 'BUSINESS', writerOfRecord: null });
const item = (over: Partial<SearchItem>): SearchItem => ({ id: id(1), profileId: ORG_A, profileName: 'Rimal Studio', name: 'Gulf Hotels', detail: null, number: null, amountMinor: null, currency: null, on: null, docType: null, round: null, direction: null, draft: false, balances: [], ...over });
const answer = (...groups: Array<[SearchKind, SearchItem[], boolean?]>) => ({ groups: groups.map(([kind, items, more = false]) => ({ kind, items, more })) });
const CUSTOMER = item({ balances: [{ currency: 'ILS', amountMinor: '960000' }] });
const asked: Array<{ path: string; body: { q: string; kind?: string } }> = [];

function person(profiles = [studio, law], features = NAV): Me {
  const body = me(profiles);
  body.user.features = features;
  return body;
}
function portal(path: string, respond: (body: { q: string; kind?: string }, path: string) => Response | Promise<Response>, body = person(), routes: Record<string, Handler> = {}) {
  const search = (name: string): Handler => async (request) => {
    const sent = request.body as { q: string; kind?: string };
    asked.push({ path: name, body: sent });
    return respond(sent, name);
  };
  stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(body),
    'GET /v1/expenses': EMPTY,
    'GET /v1/expense-groups': EMPTY,
    'GET /v1/conversions': EMPTY,
    'GET /v1/waiting': () => ok({ status: 'ok', failed: [], total: 0, groups: [], generatedAt: '2026-12-24T08:00:00.000Z' }),
    'POST /v1/search': search('/v1/search'),
    'POST /v1/me/search': search('/v1/me/search'),
    'POST /v1/clients/search': search('/v1/clients/search'),
    ...routes,
  });
  return renderPortal(path);
}
const box = () => screen.findByRole('combobox', { name: /^Search/ });
const openSearch = async (user: ReturnType<typeof renderPortal>['user']) => {
  await user.click(await screen.findByRole('button', { name: 'Search everything' }));
  return box();
};

beforeEach(() => {
  asked.length = 0;
  trackPortal.mockClear();
  resetCameFrom();
  forgetOrigin();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('off', () => {
  it('there is no search, no key and no overlay from an address', async () => {
    const { user } = portal(`/p/${ORG_A}/owed?find=1&found=expense:${id(1)}`, () => ok(answer()), person([studio], []));
    await screen.findByRole('navigation', { name: 'Sections' });
    await user.keyboard('/');
    expect(screen.queryByRole('button', { name: 'Search everything' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the search', () => {
  it('opens with /, finds in groups with what is owed, and the words are in no address or event', async () => {
    const { user, router } = portal(`/p/${ORG_A}/budget`, () => ok(answer(['customers', [CUSTOMER]], ['quotes', [item({ id: id(2), detail: 'Website', number: 'QT-0007', round: 2, amountMinor: '100', currency: 'ILS' })]])));
    await screen.findByRole('button', { name: 'Search everything' });
    await user.keyboard('/');
    const input = await box();
    expect(input).toHaveFocus();
    expect(input).toHaveValue('');
    await user.type(input, 'gulf');
    const list = screen.getByRole('listbox');
    const row = within(await within(list).findByRole('group', { name: 'Customers' })).getByRole('option');
    expect(row).toHaveTextContent(/Gulf Hotels.*Owes.*9,600/);
    expect(within(list).getByRole('group', { name: 'Quotes' })).toHaveTextContent(/Website.*Gulf Hotels.*QT-0007.*Round 2/);
    expect(asked).toEqual([{ path: '/v1/search', body: { q: 'gulf' } }]);
    expect(locationOf(router)).not.toMatch(/gulf/i);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('portal_search_answered', { scope: 'business', results: 'few' }));
    expect(JSON.stringify(trackPortal.mock.calls)).not.toMatch(/gulf/i);
  });

  it('/ types a slash in a field', async () => {
    const { user } = portal(`/p/${ORG_A}/clients`, () => ok(answer()));
    const field = await screen.findByPlaceholderText('Search clients');
    await user.type(field, 'a/b');
    expect(field).toHaveValue('a/b');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Enter opens the first row; Back and Escape return to the page, filters kept, with the focus', async () => {
    const { user, router } = portal(`/p/${ORG_A}/clients?q=x`, () => ok(answer(['customers', [CUSTOMER]])));
    for (const back of ['history', 'escape']) {
      await user.type(await openSearch(user), 'gulf');
      await screen.findByRole('option');
      await user.keyboard('{Enter}');
      await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/clients/${id(1)}`));
      if (back === 'history') act(() => router.history.back());
      else await user.keyboard('{Escape}');
      await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/clients?q=x`));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Search everything' })).toHaveFocus());
    }
    expect(trackPortal).toHaveBeenCalledWith('portal_search_result_opened', { kind: 'customers', scope: 'business' });
  });

  it('a record opens over the page, and closing it is the page as it was', async () => {
    const { user, router } = portal(`/p/${ORG_A}/clients?q=x`, () => ok(answer(['expenses', [item({ detail: 'Fuel', name: 'Paz' })]])), undefined, { [`GET /v1/expenses/${id(1)}`]: () => new Promise<Response>(() => {}) });
    await user.type(await openSearch(user), 'fuel');
    await user.click(await screen.findByRole('option'));
    await waitFor(() => expect(router.state.location.search).toEqual({ q: 'x', found: `expense:${id(1)}` }));
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/clients`);
    const drawer = await screen.findByRole('dialog');
    await user.click(within(drawer).getAllByRole('button', { name: /Close/ })[0]!);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/clients?q=x`));
  });

  it('Escape closes it and gives the focus back to where it was', async () => {
    const { user, router } = portal(`/p/${ORG_A}/clients`, () => ok(answer()));
    const link = await screen.findByRole('link', { name: 'Suppliers' });
    link.focus();
    await user.keyboard('/');
    await box();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(link).toHaveFocus();
    expect(locationOf(router)).toBe(`/p/${ORG_A}/clients`);
  });

  it('looks in every business when asked, each row with its business, and opens it there', async () => {
    const { user, router } = portal(`/p/${ORG_A}/budget`, (_body, path) => ok(answer(['customers', path === '/v1/me/search' ? [CUSTOMER, item({ id: id(2), profileId: ORG_B, profileName: 'Nasser Law' })] : [CUSTOMER]])));
    await user.type(await openSearch(user), 'gulf');
    await screen.findByRole('option');
    await user.click(screen.getByRole('button', { name: 'All my businesses' }));
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
    expect(screen.getAllByRole('option').map((row) => /Rimal Studio|Nasser Law/.exec(row.textContent ?? '')?.[0])).toEqual(['Rimal Studio', 'Nasser Law']);
    expect(screen.getByRole('button', { name: 'All my businesses' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getAllByRole('option')[1]!);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_B}/clients/${id(2)}`));
  });

  it('one business has no choice of where to look', async () => {
    const { user } = portal(`/p/${ORG_A}/budget`, () => ok(answer()), person([studio]));
    await openSearch(user);
    expect(screen.queryByRole('button', { name: 'All my businesses' })).toBeNull();
  });

  it('a slow answer to an earlier word never takes the place of a later one', async () => {
    let late: (response: Response) => void = () => {};
    const { user } = portal(`/p/${ORG_A}/budget`, ({ q }) => (q === 'gu' ? new Promise<Response>((resolve) => (late = resolve)) : ok(answer(['customers', [item({ name: 'Later' })]]))));
    const input = await openSearch(user);
    await user.type(input, 'gu');
    await waitFor(() => expect(asked.map((a) => a.body.q)).toEqual(['gu']));
    await user.type(input, 'lf');
    expect(await screen.findByRole('option')).toHaveTextContent('Later');
    await act(async () => late(ok(answer(['customers', [item({ name: 'Earlier' })]]))));
    expect(screen.getByRole('option')).toHaveTextContent('Later');
  });

  it('more of one kind, then everything again when typing goes on', async () => {
    const { user } = portal(`/p/${ORG_A}/budget`, ({ kind }) => ok(kind ? answer(['customers', [CUSTOMER, item({ id: id(3), name: 'Gulf Seven' })]]) : answer(['customers', [CUSTOMER], true])));
    await user.type(await openSearch(user), 'gulf');
    await user.click(await screen.findByRole('option', { name: 'Show more' }));
    expect(await screen.findByRole('option', { name: /Gulf Seven/ })).toBeInTheDocument();
    expect(asked.at(-1)!.body).toEqual({ q: 'gulf', kind: 'customers' });
    await user.type(await box(), 's');
    await waitFor(() => expect(asked.at(-1)!.body).toEqual({ q: 'gulfs' }));
  });

  it('goes to a page by its name', async () => {
    const { user, router } = portal(`/p/${ORG_A}/budget`, () => ok(answer()));
    await user.type(await openSearch(user), 'suppl');
    await user.click(await within(await screen.findByRole('group', { name: 'Go to' })).findByRole('option', { name: 'Suppliers' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/suppliers`));
  });

  it('says when there is nothing, and when it failed, with a way to try again', async () => {
    let broken = true;
    const { user } = portal(`/p/${ORG_A}/budget`, ({ q }) => (q === 'zz' ? ok(answer()) : broken ? fail(500, 'INTERNAL') : ok(answer(['customers', [CUSTOMER]]))));
    const input = await openSearch(user);
    await user.type(input, 'zz');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Nothing here.'));
    await user.clear(input);
    await user.type(input, 'gulf');
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t search');
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('option')).toHaveTextContent('Gulf Hotels');
  });

  it('an accountant searches their clients and documents, and nothing else', async () => {
    const body = person([]);
    body.user.roles = { business: false, accountant: true };
    const { user, router } = portal('/client-books', () => ok({ clients: [{ profileId: ORG_B, name: 'Nasser Law', ownerName: 'Rana' }], documents: [item({ id: id(4), profileId: ORG_B, profileName: 'Nasser Law', docType: 'TAX_INVOICE', number: 'INV-0058', amountMinor: '100', currency: 'ILS' })], more: { clients: false, documents: false } }), body, {
      'GET /v1/accountant-clients': () => ok({ items: [] }),
      'GET /v1/clients': () => ok({ items: [] }),
    });
    await user.click(await screen.findByRole('button', { name: 'Search clients and documents' }));
    await user.type(await box(), 'nasser');
    const list = screen.getByRole('listbox');
    expect(await within(list).findByRole('group', { name: 'Clients' })).toHaveTextContent('Nasser Law');
    expect(asked).toEqual([{ path: '/v1/clients/search', body: { q: 'nasser' } }]);
    await user.click(within(within(list).getByRole('group', { name: 'Documents' })).getByRole('option'));
    await waitFor(() => expect(locationOf(router)).toBe(`/client-books/${ORG_B}?view=invoices&invoice=${id(4)}`));
  });

  it('in Arabic, right to left, by the approved words', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    const body = person();
    body.user.locale = 'ar';
    const { user } = portal(`/p/${ORG_A}/budget`, () => ok(answer(['customers', [CUSTOMER]])), body);
    await user.click(await screen.findByRole('button', { name: 'بحث في كل شيء' }));
    await user.type(await screen.findByRole('combobox'), 'الخليج');
    expect(await screen.findByRole('option')).toHaveTextContent('المستحق عليه');
    expect(screen.getByRole('group', { name: 'الزبائن' })).toBeInTheDocument();
  });
});
