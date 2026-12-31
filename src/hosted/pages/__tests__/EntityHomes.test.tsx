import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { useSavedFlashStore } from '../../../lib/savedFlashStore';
import type { PaymentAccount } from '../../api/client';
import { page } from './fixtures';
import { firmProfile } from './billFixtures';
import { monthTotals, yearTotals } from '../../data/entityHomes';

/** MUT-2251 (vendor page, A) and MUT-2252 (payment accounts in profile settings, A): entity homes. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

beforeEach(() => {
  trackPortal.mockClear();
  act(() => useSavedFlashStore.getState().clear());
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const VISA = '11111111-1111-4111-8111-111111111111';
const OLD = '22222222-2222-4222-8222-222222222222';
const VENDOR = '33333333-3333-4333-8333-333333333333';
const account = (over: Partial<PaymentAccount>): PaymentAccount =>
  ({ id: VISA, kind: 'CARD', label: 'Visa', tail: '4821', bankCode: null, currency: 'ILS', isDefault: true, archived: false, version: 1, createdAt: '', updatedAt: '', ...over }) as PaymentAccount;
const expense = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  occurredOn: '2026-12-03',
  amount: '389.00',
  currency: 'ILS',
  title: null,
  vendor: 'Bezeq',
  vendorId: VENDOR,
  categoryId: 'cat-1',
  customerId: null,
  projectId: null,
  notes: null,
  createdByUserId: 'u1',
  version: 1,
  createdAt: '',
  updatedAt: '',
  paidWith: 'CARD',
  paymentAccountId: VISA,
  firstReceipt: null,
  ...over,
});

function portal(path: string, routes: Record<string, Handler> = {}) {
  const profile = { ...firmProfile(), owned: true };
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile])),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [{ id: 'cat-1', name: 'Phone & internet', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

describe('Payment accounts in the profile settings (MUT-2252)', () => {
  it('lists the live accounts, keeps the removed ones behind a row, and opens an account page with its expenses', async () => {
    const { user, api } = portal(`/p/${ORG_A}/profiles/${ORG_A}/accounts`, {
      'GET /v1/payment-accounts': () => ok({ items: [account({}), account({ id: OLD, label: 'Old card', tail: '0093', isDefault: false, archived: true })] }),
      'GET /v1/expenses': () => ok(page([expense('e1', { title: 'Monthly bill' })])),
    });
    const section = await screen.findByTestId('payment-accounts-section');
    expect(within(section).getByRole('button', { name: 'Add card' })).toBeInTheDocument();
    expect(within(section).queryByText('Old card')).not.toBeInTheDocument();
    // The server lists archived accounts only when asked: the section must ask, or Removed never shows.
    expect(api.calls.some((c) => c.url.pathname === '/v1/payment-accounts' && c.url.searchParams.get('includeArchived') === 'true')).toBe(true);
    await user.click(within(section).getByRole('button', { name: 'Removed (1)' }));
    expect(within(section).getByText('Old card')).toBeInTheDocument();
    await user.click(within(section).getByRole('link', { name: /Visa/ }));
    const accountPage = await screen.findByTestId('payment-account-page');
    expect(await within(accountPage).findByText('Bezeq')).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname === '/v1/expenses' && c.url.searchParams.get('paymentAccountId') === VISA)).toBe(true);
    expect(trackPortal).toHaveBeenCalledWith('entity_home_opened', { entity: 'payment_account', kind: 'card' });
  });

  it('sums this month per currency', () => {
    const rows = [expense('a', { occurredOn: '2026-12-01', amount: '10.50' }), expense('b', { occurredOn: '2026-12-09', amount: '4.50' }), expense('c', { occurredOn: '2026-11-30', amount: '99.00' })];
    expect(monthTotals(rows as never, '2026-12-18')).toEqual([{ currency: 'ILS', total: '15.00' }]);
  });
});

describe('Vendor page (MUT-2251)', () => {
  const routes = (registrationNo: string | null): Record<string, Handler> => ({
    [`GET /v1/vendors/${VENDOR}`]: () => ok({ id: VENDOR, name: 'Bezeq', registrationNo, phone: '*199', email: null, lastCategoryId: 'cat-1', version: 1 }),
    'GET /v1/expenses': () => ok(page([expense('e1', { title: 'Monthly bill' }), expense('e2', { title: 'Router', firstReceipt: { id: 'att-1' } })])),
  });

  it('opens on its ledger, with only the expenses that carry a document under Documents', async () => {
    const { user, api } = portal(`/p/${ORG_A}/vendors/${VENDOR}`, routes('520031931'));
    expect(await screen.findByRole('heading', { name: 'Bezeq' })).toBeInTheDocument();
    const ledger = await screen.findByTestId('vendor-expenses');
    expect(within(ledger).getByText('Monthly bill')).toBeInTheDocument();
    expect(within(ledger).getByText('Router')).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname === '/v1/expenses' && c.url.searchParams.get('vendorId') === VENDOR)).toBe(true);
    await user.click(screen.getByRole('tab', { name: 'Documents' }));
    const documents = await screen.findByTestId('vendor-expenses');
    expect(within(documents).queryByText('Monthly bill')).not.toBeInTheDocument();
    expect(within(documents).getByText('Router')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('entity_home_opened', { entity: 'vendor' });
  });

  it('Details names its tax ID, contact and default category, or says No tax ID', async () => {
    const { user } = portal(`/p/${ORG_A}/vendors/${VENDOR}?tab=details`, routes(null));
    const details = await screen.findByTestId('vendor-details');
    expect(within(details).getByTestId('vendor-no-tax-id')).toHaveTextContent('No tax ID');
    expect(within(details).getByText('*199')).toBeInTheDocument();
    expect(await within(details).findByText('Phone & internet')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Ledger' }));
    expect(await screen.findByTestId('vendor-expenses')).toBeInTheDocument();
  });

  it('sums this year per currency', () => {
    const rows = [expense('a', { occurredOn: '2026-01-02', amount: '1.00' }), expense('b', { occurredOn: '2025-12-31', amount: '5.00' }), expense('c', { currency: 'USD', amount: '2.00' })];
    expect(yearTotals(rows as never, '2026-12-18')).toEqual([
      { currency: 'ILS', total: '1.00' },
      { currency: 'USD', total: '2.00' },
    ]);
  });
});

describe('the printed bank account on its page (MUT-2809)', () => {
  const PRINTED = account({ kind: 'BANK', label: 'Main', tail: '4417', bankCode: '12', isDefault: false, onDocuments: true, branchCode: '532', accountNumber: '284417', holderName: 'Safa Garage' } as Partial<PaymentAccount>);

  it('shows its number and mark, and Undo after Archive brings the account, the mark and the switch back', async () => {
    const shop = { ...firmProfile(), owned: true, type: 'BUSINESS' as const, customersPayByTransfer: true };
    const sent: Array<{ path: string; body: unknown }> = [];
    let current: PaymentAccount = PRINTED;
    const { user } = portal(`/p/${ORG_A}/profiles/${ORG_A}/accounts?account=${VISA}`, {
      'GET /v1/me': () => ok(me([shop])),
      'GET /v1/payment-accounts': () => ok({ items: [current] }),
      'GET /v1/expenses': () => ok(page([])),
      [`PATCH /v1/payment-accounts/${VISA}`]: (request) => {
        sent.push({ path: 'account', body: request.body });
        current = { ...current, ...(request.body as object), version: current.version + 1 } as PaymentAccount;
        return ok(current);
      },
      [`PATCH /v1/profiles/${ORG_A}`]: (request) => {
        sent.push({ path: 'profile', body: request.body });
        return ok({ profile: shop });
      },
    });
    expect(await screen.findByText('532 · 284417')).toBeInTheDocument();
    expect(screen.getByText('Prints on invoices')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[1]).toEqual({ path: 'account', body: { archived: false, onDocuments: true, bankName: null, branchCode: '532', accountNumber: '284417', holderName: 'Safa Garage', iban: null } });
    expect(sent[2]).toEqual({ path: 'profile', body: { customersPayByTransfer: true } });
  });
});
