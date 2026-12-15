import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ToastProvider } from '../../Toast';
import { NewBillDrawer } from '../NewBillDrawer';
import { BillDrawer } from '../BillDrawer';
import type { BillDetail, HostedProfile } from '../../../api/client';

/** MUT-1196: a bill write refused with 409 PERIOD_CLOSED (MUT-800) shows the closed-month notice, with the month. */

vi.mock('../../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));

const fetchMock = vi.fn();
const PROFILE = { id: 'org-1', name: 'Firm', role: null, timezone: 'Asia/Jerusalem', defaultCurrency: 'ILS' } as unknown as HostedProfile;
const CLOSED = { month: '2026-10', closedThrough: '2026-10' };

const ok = (body: unknown, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const closed = () => ok({ error: { code: 'PERIOD_CLOSED', message: 'closed', details: CLOSED, requestId: 'r' } }, 409);

function bill(overrides: Partial<BillDetail> = {}): BillDetail {
  return {
    id: 'bill-1',
    vendorId: 'v-1',
    vendor: 'Acme',
    currency: 'ILS',
    amount: '100.00',
    vat: null,
    issueDate: '2026-10-05',
    dueDate: '2026-11-04',
    status: 'OPEN',
    paymentState: 'UNPAID',
    paid: '0.00',
    outstanding: '100.00',
    overdue: false,
    daysOverdue: 0,
    title: null,
    reference: null,
    notes: null,
    categoryId: null,
    receiptIds: [],
    createdByUserId: null,
    version: 1,
    createdAt: '',
    updatedAt: '',
    payments: [],
    receipts: [],
    ...overrides,
  } as unknown as BillDetail;
}

function route(routes: Record<string, () => Response>) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://portal.test');
    const handler = routes[`${(init.method ?? 'GET').toUpperCase()} ${url.pathname}`];
    return handler ? handler() : ok({ items: [], nextCursor: null });
  });
}

function wrap(node: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>{node}</ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

const drawer = (pane?: 'pay' | 'edit') => (
  <BillDrawer profile={PROFILE} billId="bill-1" pane={pane} canWrite readOnly={false} onPane={vi.fn()} onClose={vi.fn()} onDeleted={vi.fn()} />
);

async function expectNotice() {
  const notice = await screen.findByTestId('closed-month-notice');
  expect(notice.textContent).toContain('October 2026');
  expect(notice.textContent).toContain('is closed');
  expect(screen.queryByText(/Couldn't save/)).toBeNull();
}

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('bill drawers on 409 PERIOD_CLOSED (MUT-1196)', () => {
  it('create', async () => {
    route({ 'POST /v1/bills': closed });
    const user = userEvent.setup();
    wrap(<NewBillDrawer profile={PROFILE} onClose={vi.fn()} onCreated={vi.fn()} />);
    await user.type(await screen.findByLabelText(/^Supplier \*/), 'Acme');
    await user.type(screen.getByLabelText(/^Amount/), '100');
    await user.click(screen.getByRole('button', { name: 'Save bill' }));
    await expectNotice();
    expect((screen.getByLabelText(/^Supplier \*/) as HTMLInputElement).value).toBe('Acme');
  });

  it('edit', async () => {
    route({ 'GET /v1/bills/bill-1': () => ok(bill()), 'PATCH /v1/bills/bill-1': closed });
    const user = userEvent.setup();
    wrap(drawer('edit'));
    const vendor = await screen.findByLabelText(/^Supplier \*/);
    await user.clear(vendor);
    await user.type(vendor, 'Acme Ltd');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await expectNotice();
  });

  it('delete', async () => {
    route({ 'GET /v1/bills/bill-1': () => ok(bill()), 'DELETE /v1/bills/bill-1': closed });
    const user = userEvent.setup();
    wrap(drawer());
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await expectNotice();
  });

  it('payment', async () => {
    route({ 'GET /v1/bills/bill-1': () => ok(bill()), 'POST /v1/bill-payments': closed });
    const user = userEvent.setup();
    wrap(drawer('pay'));
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    await expectNotice();
  });

  it('reversal', async () => {
    const payment = { billPaymentId: 'pay-1', number: 'BP-1', paidOn: '2026-10-06', method: 'BANK', amount: '100.00', status: 'POSTED' };
    route({
      'GET /v1/bills/bill-1': () => ok(bill({ status: 'SETTLED', paid: '100.00', outstanding: '0.00', payments: [payment] } as Partial<BillDetail>)),
      'POST /v1/bill-payments/pay-1/reverse': closed,
    });
    const user = userEvent.setup();
    wrap(drawer());
    await user.click(await screen.findByRole('button', { name: 'Reverse payment' }));
    await user.type(await screen.findByLabelText('Reason'), 'wrong vendor');
    const buttons = screen.getAllByRole('button', { name: 'Reverse payment' });
    await user.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(screen.getByTestId('closed-month-notice')).toBeTruthy());
    await expectNotice();
  });
});
