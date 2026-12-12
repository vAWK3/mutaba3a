import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, ORG_A, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1730 (epic MUT-1368, design §17.6, ux F3 wireframe A): Bill clients. The Fees tab on the office desk, the fee
 * drawer (link, fee, one-off), the office's owed figure on the desk row and "Client book ›" on the office customer.
 */
const LINKED = '33333333-3333-4333-8333-333333333333';
const UNLINKED = '44444444-4444-4444-8444-444444444444';
const CUST_1 = 'c1111111-1111-4111-8111-111111111111';
const CUST_2 = 'c2222222-2222-4222-8222-222222222222';

const book = (profileId: string, name: string, over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats =>
  ({
    profileId, name, ownerName: `${name} Owner`, sharedSince: '2026-11-01T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null,
    entriesThisMonth: 3, lastActivityAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, overdueBills: 0,
    managerUserId: null, ...over,
  }) as AccountantClientWithStats;

const FEE = { agreementId: 'ag1', amount: '1500.00', currency: 'ILS', cadence: 'BIMONTHLY', startMonth: '2026-11', billingDay: 5, pricingBasis: 'VAT_EXCLUSIVE', nextBillingDate: '2027-01-05' };
const BILLING = {
  clients: [
    { profileId: LINKED, name: 'Zeitoun Restaurant', customerId: CUST_1, fee: FEE, owed: [{ currency: 'ILS', balance: '3000.00' }, { currency: 'USD', balance: '40.00' }] },
    { profileId: UNLINKED, name: 'Amal Charity', customerId: null, fee: null, owed: null },
  ],
};
const CUSTOMER = (id: string, name: string) => ({ id, name, email: null, phone: null, notes: null, vatTreatment: 'STANDARD_RATED', taxId: null, address: null, documentsPreference: null, kind: 'BUSINESS', contactName: null, status: 'ACTIVE', archivedAt: null, externalReference: null, version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' });

function desk(path: string, routes: Record<string, Handler> = {}) {
  const person = me([profile({ id: ORG_A, name: 'Haddad Office', owned: true, type: 'BUSINESS', defaultCurrency: 'ILS' })]);
  const api = stubApi({
    'GET /v1/me': () => ok({ ...person, office: { profileId: ORG_A, role: 'OWNER' } }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () =>
      ok({ items: [book(LINKED, 'Zeitoun Restaurant', { customerId: CUST_1, officeOwed: [{ currency: 'ILS', balance: '3000.00' }] }), book(UNLINKED, 'Amal Charity', { customerId: null, officeOwed: null })] }),
    'GET /v1/accountant/customers': () => fail(403, 'ACCOUNTANT_NOT_APPROVED'),
    'GET /v1/clients/vat-periods': () => ok({ items: [] }),
    'GET /v1/clients/billing': () => ok(BILLING),
    'GET /v1/customers': () => ok({ items: [CUSTOMER(CUST_1, 'Zeitoun Restaurant'), CUSTOMER(CUST_2, 'Amal')], nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Fees tab', () => {
  it('lists each client with its fee, next billing and what it owes the office, per currency and never summed', async () => {
    desk('/client-books?view=fees');
    const table = await screen.findByRole('table', { name: 'Fees' });
    const zeitoun = within(table).getAllByRole('row').find((r) => r.textContent?.includes('Zeitoun'))!;
    expect(within(zeitoun).getByTestId('fee-cell')).toHaveTextContent(/1,500\.00/);
    expect(within(zeitoun).getByTestId('fee-cell')).toHaveTextContent('Every 2 months');
    expect(zeitoun).toHaveTextContent('Jan 5, 2027');
    const owed = within(zeitoun).getByTestId('fee-owed');
    expect(owed).toHaveTextContent(/3,000\.00/);
    expect(owed).toHaveTextContent(/40\.00/);
    expect(table.textContent).not.toMatch(/total/i);
  });

  it('marks only the unlinked client, in the table', async () => {
    desk('/client-books?view=fees');
    const table = await screen.findByRole('table', { name: 'Fees' });
    expect(within(table).getAllByTestId('fee-unlinked')).toHaveLength(1);
    const amal = within(table).getAllByRole('row').find((r) => r.textContent?.includes('Amal'))!;
    expect(within(amal).getByTestId('fee-unlinked')).toHaveTextContent('Not linked');
  });

  it('has no Fees tab while the server has fees off (404)', async () => {
    desk('/client-books', { 'GET /v1/clients/billing': () => fail(404, 'NOT_FOUND') });
    await screen.findByRole('table');
    await waitFor(() => expect(screen.queryByTestId('fees-tab-button')).not.toBeInTheDocument());
  });

  it('opens from the tab, and the desk row shows the office owed figure with its currency', async () => {
    const { user } = desk('/client-books');
    const row = (await screen.findAllByRole('row')).find((r) => r.textContent?.includes('Zeitoun'))!;
    expect(within(row).getByTestId('desk-office-owed')).toHaveTextContent(/3,000\.00/);
    await user.click(await screen.findByTestId('fees-tab-button'));
    expect(await screen.findByRole('table', { name: 'Fees' })).toBeInTheDocument();
  });
});

describe('the fee drawer', () => {
  it('sets a fee: amount, cadence, start and day go to PUT /fee, and the drawer closes', async () => {
    const put = vi.fn(() => ok({ profileId: LINKED, fee: FEE }));
    const { user } = desk(`/client-books?view=fees&fee=${LINKED}`, { [`PUT /v1/clients/${LINKED}/fee`]: put });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByTestId('fee-linked-name')).toHaveTextContent('Zeitoun Restaurant'));
    await user.click(within(dialog).getByRole('radio', { name: 'Yearly' }));
    const amount = within(dialog).getByTestId('fee-amount');
    await user.clear(amount);
    await user.type(amount, '1,800.50');
    await user.click(within(dialog).getByTestId('fee-save'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const calls = (put.mock.calls as unknown as Array<[{ body: unknown }]>);
    expect(calls[0]![0].body).toEqual({ fee: { amount: '1800.50', currency: 'ILS', cadence: 'YEARLY', startMonth: '2026-11', billingDay: 5 } });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows a missing VAT rate as a banner at the top and stays open', async () => {
    const { user } = desk(`/client-books?view=fees&fee=${LINKED}`, { [`PUT /v1/clients/${LINKED}/fee`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'VAT_RATE_MISSING' }) });
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Monthly' }));
    await user.click(within(dialog).getByTestId('fee-save'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Set a VAT rate first');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('names the month a covered start must move to', async () => {
    const { user } = desk(`/client-books?view=fees&fee=${LINKED}`, { [`PUT /v1/clients/${LINKED}/fee`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'START_MONTH_COVERED', from: '2027-01' }) });
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Monthly' }));
    await user.click(within(dialog).getByTestId('fee-save'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Start from January 2027');
  });

  it('cannot save a fee while the client is not linked, and the link section says so', async () => {
    const { user } = desk(`/client-books?view=fees&fee=${UNLINKED}`);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Monthly' }));
    await user.type(within(dialog).getByTestId('fee-amount'), '500');
    expect(within(dialog).getByTestId('fee-save')).toBeDisabled();
    expect(within(dialog).getByTestId('fee-link')).toHaveClass('hp-fee-unlinked');
  });

  it('links a customer of the office, and Unlink sends null', async () => {
    const link = vi.fn(() => ok({ profileId: UNLINKED, customerId: CUST_2 }));
    const { user } = desk(`/client-books?view=fees&fee=${UNLINKED}`, { [`PUT /v1/clients/${UNLINKED}/customer-link`]: link });
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByTestId('fee-link-link'));
    await user.click(await within(dialog).findByRole('button', { name: 'Amal' }));
    await waitFor(() => expect(link).toHaveBeenCalled());
    expect((link.mock.calls as unknown as Array<[{ body: unknown }]>)[0]![0].body).toEqual({ customerId: CUST_2 });
  });

  it('unlinks a linked client', async () => {
    const link = vi.fn(() => ok({ profileId: LINKED, customerId: null }));
    const { user } = desk(`/client-books?view=fees&fee=${LINKED}`, { [`PUT /v1/clients/${LINKED}/customer-link`]: link });
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByTestId('fee-link-unlink'));
    await waitFor(() => expect(link).toHaveBeenCalled());
    expect((link.mock.calls as unknown as Array<[{ body: unknown }]>)[0]![0].body).toEqual({ customerId: null });
  });

  it('adds a one-off charge with its description and amount', async () => {
    const post = vi.fn(() => ok({ receivableId: 'r1', profileId: LINKED, amount: '300.00', currency: 'ILS', label: 'Annual report', date: '2026-12-12' }, 201));
    const { user } = desk(`/client-books?view=fees&fee=${LINKED}`, { [`POST /v1/clients/${LINKED}/charges`]: post });
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByTestId('charge-label'), 'Annual report');
    await user.type(within(dialog).getByTestId('charge-amount'), '300');
    await user.click(within(dialog).getByTestId('charge-add'));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect((post.mock.calls as unknown as Array<[{ body: unknown }]>)[0]![0].body).toEqual({ label: 'Annual report', amount: '300.00', currency: 'ILS' });
  });
});

describe('the office customer page', () => {
  it('shows Client book › when the customer is a client book', async () => {
    desk(`/p/${ORG_A}/clients/${CUST_1}`, {
      [`GET /v1/customers/${CUST_1}`]: () => ok({ ...CUSTOMER(CUST_1, 'Zeitoun Restaurant'), clientBook: { profileId: LINKED } }),
    });
    const link = await screen.findByTestId('client-book-link');
    expect(link).toHaveAttribute('href', `/client-books/${LINKED}`);
  });

  it('has no Client book link for an ordinary customer', async () => {
    desk(`/p/${ORG_A}/clients/${CUST_2}`, { [`GET /v1/customers/${CUST_2}`]: () => ok(CUSTOMER(CUST_2, 'Amal')) });
    await screen.findByRole('heading', { name: 'Amal' });
    expect(screen.queryByTestId('client-book-link')).not.toBeInTheDocument();
  });
});
