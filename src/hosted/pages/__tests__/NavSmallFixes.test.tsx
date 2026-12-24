import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { monthCloseKey } from '../../data/closeQueries';
import { ClosedMonthNotice } from '../../components/ClosedMonthNotice';
import { ToastProvider } from '../../components/Toast';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { parsePartnersSearch, parseUsageSearch } from '../../operator/reportSearch';
import { useHistoryBack } from '../../components/useHistoryBack';

/** MUT-2553: the smaller navigation problems of the portal map. */

const history = vi.hoisted(() => ({ mocked: false, nav: true, canGoBack: () => true, back: vi.fn() }));

vi.mock('@tanstack/react-router', async (original) => {
  const real = await original<typeof import('@tanstack/react-router')>();
  return { ...real, useRouter: ((...args: unknown[]) => (history.mocked ? { history } : (real.useRouter as (...a: unknown[]) => unknown)(...args))) as typeof real.useRouter };
});
vi.mock('../../session/features', async (original) => {
  const real = await original<typeof import('../../session/features')>();
  return { ...real, usePortalNav: () => (history.mocked ? history.nav : real.usePortalNav()) };
});

const PROJECT = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const EXPENSE = 'e1111111-1111-4111-8111-111111111111';
const stamp = '2026-12-01T00:00:00.000Z';
const SHOP = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', business: true, access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });
const EMPTY = ok({ items: [], nextCursor: null });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  history.mocked = false;
  vi.unstubAllGlobals();
});

function account(features: string[]) {
  const body = me([SHOP]);
  body.user.features = features;
  return body;
}

function portal(path: string, features: string[], routes: Record<string, Handler> = {}) {
  const project = { id: PROJECT, name: 'Jordan trip', customerId: null, currency: 'ILS', status: 'ACTIVE', version: 1, createdAt: stamp, updatedAt: stamp, archivedAt: null, startOn: null, endOn: null, notes: null };
  const api = stubApi({
    'GET /v1/me': () => ok(account(features)),
    ...emptyProfileRoutes(),
    'GET /v1/projects': () => ok({ items: [project], nextCursor: null }),
    [`GET /v1/projects/${PROJECT}`]: () => ok(project),
    [`GET /v1/summaries/projects/${PROJECT}`]: () => ok({ projectId: PROJECT, currency: 'ILS', kind: 'NONE', agreed: null, monthly: null, byCurrency: [] }),
    'GET /v1/expenses': () => ok({ items: [{ id: EXPENSE, occurredOn: '2026-12-02', title: 'Hotel', amount: '100.00', currency: 'ILS', projectId: PROJECT }], nextCursor: null }),
    'GET /v1/expense-categories': () => EMPTY,
    ...routes,
  });
  return { ...renderPortal(path), api };
}

describe('a project’s page', () => {
  const PATH = `/p/${ORG_A}/projects/${PROJECT}`;

  it('opens a row, and records a new entry, without leaving the project', async () => {
    const { user, router } = portal(PATH, ['projects_v2', 'portal_nav']);
    await user.click(await screen.findByRole('button', { name: /Hotel/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`${PATH}?expense=${EXPENSE}`));
    await router.navigate({ to: PATH });
    await user.click(await screen.findByRole('button', { name: 'Log expense' }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ newExpense: true, forProject: PROJECT }));
    expect(router.state.location.pathname).toBe(PATH);
  });

  it('switch off: rows are text and Log expense goes to Expenses, as before', async () => {
    const { user, router } = portal(PATH, ['projects_v2']);
    expect(await screen.findByText('Hotel')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hotel/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Log expense' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/expenses`));
  });
});

describe('an unpaid entry on a customer’s page', () => {
  const CUSTOMER = 'c1111111-1111-4111-8111-111111111111';
  const OWED = 'b1111111-1111-4111-8111-111111111111';
  const customer = { id: CUSTOMER, name: 'Al-Quds Bakery', phone: null, email: null, version: 1, createdAt: stamp, updatedAt: stamp, archivedAt: null };
  const line = { id: OWED, kind: 'CHARGE', origin: { type: 'ADJUSTMENT', title: 'Work' }, date: '2026-12-01', number: 'CHG-1', projectId: null, debit: '1170.00', credit: '0.00', runningBalance: '1170.00', documents: [], due: null, receivableId: OWED, outstanding: '1170.00' };

  it.each([
    [['portal_nav'], 'income'],
    [[], 'settle'],
  ])('features %j: the row opens ?%s=, as %s does', async (features, key) => {
    const { user, router } = portal(`/p/${ORG_A}/clients/${CUSTOMER}`, features, {
      [`GET /v1/customers/${CUSTOMER}`]: () => ok(customer),
      [`GET /v1/summaries/customers/${CUSTOMER}`]: () => ok({ customerId: CUSTOMER, lastPaymentOn: null, currencies: [{ currency: 'ILS' }] }),
      [`GET /v1/customers/${CUSTOMER}/statement`]: () => ok({ customerId: CUSTOMER, currency: 'ILS', projectId: null, from: null, to: null, asOf: '2026-12-24', openingBalance: '0.00', totals: { debit: '1170.00', credit: '0.00' }, closingBalance: '1170.00', lines: [line], nextCursor: null }),
    });
    const row = await screen.findByTestId('ledger-line');
    await user.click(within(row).getByRole('button'));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ [key]: OWED }));
  });
});

describe('a settings section the person may not open', () => {
  it('opens Details and says why', async () => {
    const { router } = portal(`/p/${ORG_A}/profiles/${ORG_A}/members`, []);
    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/profiles/${ORG_A}`);
  });
});

describe('an ended invitation', () => {
  it.each(['/accountant-invite', '/owner-invite'])('%s has a way on', async (path) => {
    sessionStorage.clear();
    stubApi({ 'GET /v1/me': () => ok(account([])), ...emptyProfileRoutes() });
    renderPortal(path);
    expect(await screen.findByRole('link', { name: /MTB3A|Back/ })).toHaveAttribute('href', '/');
  });
});

describe('a closed month refusing a form', () => {
  function notice(closedThrough: string | null, role: 'OWNER' | 'BOOKKEEPER' = 'OWNER', client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
    const api = stubApi({
      'GET /v1/close': () => ok({ closedThrough, next: null, pending: { count: 0 } }),
      'POST /v1/close/reopen': () => ok({ closedThrough: '2026-09', next: null, pending: { count: 0 } }),
    });
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <QueryClientProvider client={client}>
        <HostedLanguageProvider>
          <ToastProvider>
            <form onSubmit={onSubmit}>
              <input aria-label="typed" />
              <ClosedMonthNotice month="2026-10" profile={{ id: ORG_A, role }} />
            </form>
          </ToastProvider>
        </HostedLanguageProvider>
      </QueryClientProvider>,
    );
    return { api, onSubmit, user: userEvent.setup() };
  }

  it('reopens the latest month in place; Enter never saves the form around it', async () => {
    const { api, onSubmit, user } = notice('2026-11');
    await user.type(screen.getByLabelText('typed'), 'kept');
    await user.click(await screen.findByRole('button', { name: /Reopen November 2026/ }));
    await user.type(screen.getByRole('textbox', { name: /Reason/ }), 'late receipt{Enter}');
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST')?.body).toEqual({ month: '2026-11', reason: 'late receipt' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('typed')).toHaveValue('kept');
  });

  it('a copy read before the month was closed never hides the refusal', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    client.setQueryData(monthCloseKey(ORG_A), { closedThrough: null, next: null, pending: { count: 0 } });
    notice('2026-10', 'OWNER', client);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Reopen October 2026/ })).toBeInTheDocument();
  });

  it('a role that cannot reopen only reads it', async () => {
    notice('2026-11', 'BOOKKEEPER');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Back on a record’s page', () => {
  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
  ])('switch %s, somewhere to go back to %s: steps back %s', (nav, canGoBack, offered) => {
    Object.assign(history, { mocked: true, nav, canGoBack: () => canGoBack });
    const { result } = renderHook(() => useHistoryBack());
    expect(Boolean(result.current)).toBe(offered);
  });
});

describe('the staff console’s reports', () => {
  it('keeps the view, month and source from the address and drops anything else', () => {
    expect(parseUsageSearch({ view: 'routes', month: '2026-11', filter: 'all', extra: 1 })).toEqual({ view: 'routes', month: '2026-11', filter: 'all' });
    expect(parseUsageSearch({ view: 'x', month: 'November' })).toEqual({});
    expect(parsePartnersSearch({ range: 'custom', from: '2026-01-01', to: 'x', source: 'nope' })).toEqual({ range: 'custom', from: '2026-01-01' });
  });
});
