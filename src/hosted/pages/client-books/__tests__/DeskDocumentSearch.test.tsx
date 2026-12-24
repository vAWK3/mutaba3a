import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats, Schemas } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { parseDocumentSearch } from '../../../../../server/src/accountants/document-search';
import { documentSearchReady, isOverdue } from '../deskDocumentSearchRules';

/** MUT-1838 (epic MUT-1540): the desk's search box also finds the clients' documents. */

const { trackDeskResultOpened } = vi.hoisted(() => ({ trackDeskResultOpened: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackDeskResultOpened }));

const AMAL = '55555555-5555-4555-8555-555555555555';
const DOC_A = '77777777-7777-4777-8777-777777777777';
const DOC_B = '88888888-8888-4888-8888-888888888888';

const row = (profileId: string, name: string): AccountantClientWithStats =>
  ({ profileId, name, ownerName: name, sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, needsPlan: false, entriesThisMonth: 1, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, viaPartnerLink: false }) as AccountantClientWithStats;
const clients = [row(AMAL, 'Haddad Studio'), row('66666666-6666-4666-8666-666666666666', 'Safa Garage')];

const found = (documentId: string, over: Partial<Schemas['ClientDocumentMatch']> = {}): Schemas['ClientDocumentMatch'] => ({
  profileId: AMAL, clientName: 'Haddad Studio', documentId, docType: 'TAX_INVOICE', number: 1042, displayNumber: '1042', documentDate: '2026-10-05',
  customerName: 'Haddad Bakery', total: '1170.00', currency: 'ILS', state: 'PAID', dueDate: null, matched: 'customer', ...over,
});

function portal(routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok({ ...me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]), clients: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: clients }),
    'GET /v1/clients/documents': () => ok({ items: [found(DOC_A, { state: 'OPEN', dueDate: '2020-01-01' }), found(DOC_B, { state: 'CANCELLED', matched: 'number' })], more: false }),
    ...routes,
  });
  return { ...renderPortal('/client-books'), api };
}
const searches = (api: ReturnType<typeof portal>['api']) => api.calls.filter((c) => c.url.pathname.endsWith('/v1/clients/documents'));
const box = () => screen.findByRole('combobox');
const results = () => screen.findByTestId('desk-search-results');
let phone = false;

beforeEach(() => {
  localStorage.clear();
  trackDeskResultOpened.mockClear();
  phone = false;
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') || (phone && query.includes('max-width: 600px')), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the minimums', () => {
  it('agree with the server', () => {
    for (const q of ['', 'a', 'ha', 'had', '1', '10', '1,170', '1170.00', '١٠', '0', 'PR-7', 'أم', 'أمل', '  ab  ', '5-0', '12 345']) {
      expect([q, documentSearchReady(q)]).toEqual([q, parseDocumentSearch(q) !== null]);
    }
  });

  it('calls a document overdue only while it is unpaid and past due', () => {
    expect(isOverdue({ state: 'PARTLY_PAID', dueDate: '2026-01-01' }, '2026-01-02')).toBe(true);
    expect(isOverdue({ state: 'PAID', dueDate: '2026-01-01' }, '2026-01-02')).toBe(false);
    expect(isOverdue({ state: 'OPEN', dueDate: '2026-01-02' }, '2026-01-02')).toBe(false);
  });
});

describe('the desk search results', () => {
  it('asks only from three characters, after a pause, and shows clients then documents with their chips', async () => {
    const { user, api } = portal();
    await user.type(await box(), 'Ha');
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByTestId('desk-search-results')).toBeNull();
    expect(searches(api)).toHaveLength(0);
    await user.type(await box(), 'ddad');
    const list = await results();
    await waitFor(() => expect(within(list).getAllByRole('option')).toHaveLength(3));
    expect(searches(api).map((c) => c.url.searchParams.get('q'))).toEqual(['Haddad']);
    expect(searches(api)[0]!.url.searchParams.get('mine')).toBeNull();
    const [client, overdue, cancelled] = within(list).getAllByRole('option');
    expect(client).toHaveTextContent('Haddad Studio');
    expect(overdue).toHaveTextContent('1042');
    expect(overdue).toHaveTextContent('Haddad Bakery · Haddad Studio');
    expect(overdue).toHaveTextContent('Overdue');
    expect(cancelled).toHaveTextContent('Cancelled');
  });

  it('moves with the arrows, closes on Esc keeping the text, and opens a document with Enter', async () => {
    const { user, router } = portal();
    const input = await box();
    await user.type(input, 'Haddad');
    await waitFor(() => expect(within(screen.getByTestId('desk-search-results')).getAllByRole('option')).toHaveLength(3));
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('desk-search-results')).toBeNull();
    expect(input).toHaveValue('Haddad');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(input.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1]!.id);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/client-books/${AMAL}`));
    expect(router.state.location.search).toMatchObject({ view: 'invoices', invoice: DOC_A });
    expect(router.state.location.searchStr).not.toContain('Haddad');
    expect(trackDeskResultOpened).toHaveBeenCalledWith('document', 'customer');
    await act(async () => { await router.navigate({ to: '/client-books' }); });
    expect(await box()).toHaveValue('Haddad');
    expect(screen.queryByTestId('desk-search-results')).toBeNull();
  });

  it('closes on a press outside, and a client result opens its book', async () => {
    const { user, router } = portal();
    await user.type(await box(), 'Haddad');
    await results();
    await user.click(screen.getByRole('heading', { level: 1 }));
    expect(screen.queryByTestId('desk-search-results')).toBeNull();
    await user.click(await box());
    await user.click(within(await results()).getAllByRole('option')[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/client-books/${AMAL}`));
    expect(trackDeskResultOpened).toHaveBeenCalledWith('client', 'name');
  });

  it('says there are no documents, and keeps the clients when the search fails or the browser is offline', async () => {
    const empty = portal({ 'GET /v1/clients/documents': () => ok({ items: [], more: false }) });
    await empty.user.type(await box(), 'Haddad');
    expect(await screen.findByText('No documents')).toBeInTheDocument();
    empty.unmount();

    const failing = portal({ 'GET /v1/clients/documents': () => fail(500, 'INTERNAL') });
    await failing.user.clear(await box());
    await failing.user.type(await box(), 'Haddad');
    expect(await within(await results()).findByRole('button', { name: /try again/i })).toBeInTheDocument();
    expect(screen.getByText('Couldn’t search documents')).toBeInTheDocument();
    expect(within(screen.getByTestId('desk-search-results')).getAllByRole('option')).toHaveLength(1);

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => { window.dispatchEvent(new Event('offline')); });
    expect(await within(screen.getByTestId('desk-search-results')).findByText('Searching documents needs a connection.')).toBeInTheDocument();
    // The query client hears the event too: leave it online for the next test.
    vi.restoreAllMocks();
    act(() => { window.dispatchEvent(new Event('online')); });
  });

  it('shows the groups in the page at phone width', async () => {
    phone = true;
    const { user } = portal();
    await user.type(await box(), 'Haddad');
    const list = await results();
    expect(list).not.toHaveClass('hp-desk-results-drop');
    await waitFor(() => expect(within(list).getAllByRole('option')).toHaveLength(3));
  });
});
