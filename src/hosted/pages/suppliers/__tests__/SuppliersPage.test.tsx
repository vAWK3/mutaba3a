import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { locationOf, me, ok, fail, profile, renderPortal, stubApi, emptyProfileRoutes, ORG_A, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-2551: the Suppliers list and page, and Customers most owed first, behind portal_nav. */

const business = (over = {}) => profile({ type: 'BUSINESS', owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write', bills: 'read-write' }, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: false }, writerOfRecord: 'USER', ...over });

const VENDOR = '00000000-0000-4000-8000-0000000000c1';
const ITEMS = [{ vendorId: VENDOR, name: 'Gulf Feed', categoryId: null, expenseCount: 6, spentThisYear: [{ currency: 'ILS', amount: '6240.00' }], toPay: [{ currency: 'ILS', amount: '4100.00' }] }];

function api(features: string[], p = business(), extra: Record<string, Handler> = {}) {
  const signedIn = me([p]);
  signedIn.user.features = features;
  return stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(signedIn),
    'GET /v1/suppliers/overview': ({ url }) => ok({ items: url.searchParams.get('q') === 'zzz' ? [] : ITEMS, nextCursor: null, total: 1 }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    [`GET /v1/vendors/${VENDOR}`]: () => ok({ id: VENDOR, name: 'Gulf Feed', registrationNo: null, phone: null, email: null, country: null, lastCategoryId: null, version: 1 }),
    'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
    'GET /v1/bills': () => ok({ items: [], nextCursor: null }),
    'GET /v1/cheques': () => ok({ items: [], nextCursor: null }),
    'POST /v1/vendors': () => ok({ id: VENDOR, name: 'Paz', registrationNo: null, phone: null, email: null, country: null, lastCategoryId: null, version: 1 }, 201),
    ...extra,
  });
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

const ON = ['portal_nav', 'cheques'];

describe('Suppliers', () => {
  it('lists what is to pay and this year’s spend, and searches in the address', async () => {
    const calls = api(ON);
    const { user, router } = renderPortal(`/p/${ORG_A}/suppliers`);
    const table = await screen.findByRole('table', { name: 'Suppliers' });
    expect(within(table).getByText('Gulf Feed')).toBeInTheDocument();
    expect(table).toHaveTextContent('6,240');
    expect(table).toHaveTextContent('4,100');
    await user.type(screen.getByPlaceholderText('Search suppliers'), 'zzz');
    await waitFor(() => expect(locationOf(router)).toContain('q=zzz'));
    expect(await screen.findByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
    await waitFor(() => expect(calls.calls.some((c) => c.url.searchParams.get('q') === 'zzz')).toBe(true));
  });

  it('adds a supplier and opens its page, whose back link returns to the list', async () => {
    const calls = api(ON);
    const { user, router } = renderPortal(`/p/${ORG_A}/suppliers?newSupplier=1`);
    await user.type(await screen.findByLabelText('Supplier'), 'Paz');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/vendors/${VENDOR}`));
    expect(calls.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/vendors')?.body).toEqual({ name: 'Paz' });
    expect(await screen.findByRole('tab', { name: 'Bills' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Cheques' }));
    expect(await screen.findByText('No cheques yet.')).toBeInTheDocument();
    // The sidebar's place and the page's own back link
    const links = screen.getAllByRole('link', { name: /Suppliers/ });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute('href', `/p/${ORG_A}/suppliers`);
  });

  it('MUT-2890: sends the country picked for a new supplier, and saves it on the supplier’s page', async () => {
    const saved = { id: VENDOR, name: 'Paz', registrationNo: null, phone: null, email: null, country: 'DE', lastCategoryId: null, version: 1 };
    const calls = api(ON, business(), { [`PATCH /v1/vendors/${VENDOR}`]: () => ok(saved) });
    const { user } = renderPortal(`/p/${ORG_A}/suppliers?newSupplier=1`);
    await user.type(await screen.findByLabelText('Supplier'), 'Paz');
    await user.selectOptions(screen.getByLabelText('Country'), 'CY');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/vendors')?.body).toEqual({ name: 'Paz', country: 'CY' }));
    await user.click(await screen.findByRole('tab', { name: 'Details' }));
    const select = await screen.findByLabelText('Country');
    expect(select).toHaveValue('');
    await user.selectOptions(select, 'DE');
    await waitFor(() => expect(select).toHaveValue('DE'));
    expect(calls.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ country: 'DE' });
  });

  it('says there are none, and shows a failed read', async () => {
    api(ON, business(), { 'GET /v1/suppliers/overview': () => ok({ items: [], nextCursor: null, total: 0 }) });
    const first = renderPortal(`/p/${ORG_A}/suppliers`);
    expect(await screen.findByText('No suppliers yet.')).toBeInTheDocument();
    first.unmount();
    api(ON, business(), { 'GET /v1/suppliers/overview': () => fail(500, 'INTERNAL') });
    renderPortal(`/p/${ORG_A}/suppliers`);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it.each([
    ['the switch is off', ['cheques'], business()],
    ['the role is a submitter', ON, business({ role: 'SUBMITTER' })],
    ['the profile is personal', ON, business({ type: 'PERSONAL', business: false })],
  ])('is not there when %s', async (_why, features, p) => {
    api(features, p);
    const { router } = renderPortal(`/p/${ORG_A}/suppliers`);
    await waitFor(() => expect(router.state.location.pathname).not.toContain('/suppliers'));
  });

  it('keeps the supplier page as before with the switch off', async () => {
    api(['cheques']);
    renderPortal(`/p/${ORG_A}/vendors/${VENDOR}`);
    await screen.findByTestId('vendor-page');
    expect(screen.queryByRole('tab', { name: 'Bills' })).toBeNull();
    expect(screen.getByRole('link', { name: '‹ Expenses' })).toBeInTheDocument();
  });
});

describe('Customers, most owed first', () => {
  const customer = (id: string, name: string) => ({ id, name, taxId: null, email: null, phone: null, version: 1, createdBy: null, createdByUserId: null });
  const line = (customerId: string, outstanding: string) => ({ customerId, outstanding, overdue: '0.00', lastPaymentOn: null, status: 'OUTSTANDING' });
  const routes: Record<string, Handler> = {
    'GET /v1/customers': () => ok({ items: [customer('k1', 'Ahmad'), customer('k2', 'Zein')], nextCursor: null }),
    'GET /v1/summaries/organization': () => ok({ asOf: '2026-12-24', currencies: [{ currency: 'ILS', outstanding: '900.00', customers: [line('k1', '100.00'), line('k2', '800.00')] }] }),
  };
  const names = () => screen.getAllByRole('link', { name: /^(Ahmad|Zein)$/ }).map((a) => a.textContent);

  it('orders by what each owes and shows the total, with the switch on', async () => {
    api(ON, business(), routes);
    renderPortal(`/p/${ORG_A}/clients`);
    expect(await screen.findByTestId('customers-owed-total')).toHaveTextContent('900');
    expect(names()).toEqual(['Zein', 'Ahmad']);
  });

  it('stays by name, without the total, with the switch off', async () => {
    api([], business(), routes);
    renderPortal(`/p/${ORG_A}/clients`);
    await screen.findByRole('link', { name: 'Ahmad' });
    expect(names()).toEqual(['Ahmad', 'Zein']);
    expect(screen.queryByTestId('customers-owed-total')).toBeNull();
  });
});
