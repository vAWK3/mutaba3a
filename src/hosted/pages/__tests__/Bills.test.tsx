import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { typedDay } from '../../../lib/dateGrid';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { page } from './fixtures';
import { B1, B2, B3, BP1, TODAY, bill, billDetail, billPayment, day, firmProfile, partlyPaid, paymentOnBill, payables } from './billFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
const { uploadExpenseReceipt } = vi.hoisted(() => ({ uploadExpenseReceipt: vi.fn(async () => ({})) }));
vi.mock('../../data/receiptUpload', async (original) => ({ ...(await original<typeof import('../../data/receiptUpload')>()), uploadExpenseReceipt }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-309: Spent › Bills and the bill drawer (design brief §3, S1–S6). */

const BILLS = `/p/${ORG_A}/expenses/bills`;
const CATEGORIES = { items: [{ id: 'cat-1', name: 'Office supplies', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] };

beforeEach(() => {
  trackPortal.mockClear();
  uploadExpenseReceipt.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, routes: Record<string, Handler> = {}, account = me([firmProfile()])) {
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok(CATEGORIES),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/bills': () => ok(page([])),
    'GET /v1/summaries/payables': () => ok(payables([])),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const lastCall = (api: ReturnType<typeof stubApi>, key: string) => [...api.calls].reverse().find((c) => `${c.method} ${c.url.pathname}` === key);

describe('the Bills tab (S1, D2)', () => {
  it('is the last tab under Spent on a firm profile that may read bills', async () => {
    portal(BILLS);
    const tabs = await screen.findByRole('navigation', { name: 'Expenses pages' });
    expect(within(tabs).getByRole('link', { name: 'Bills' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows on a business profile that is not a firm (MUT-1423)', async () => {
    portal(BILLS, {}, me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write', bills: 'read-write' } })]));
    const tabs = await screen.findByRole('navigation', { name: 'Expenses pages' });
    expect(within(tabs).getByRole('link', { name: 'Bills' })).toBeInTheDocument();
  });

  it('is absent where the server publishes no bills (a personal profile), and its path asks for nothing', async () => {
    const { api } = portal(BILLS, {}, me([profile()]));
    const tabs = await screen.findByRole('navigation', { name: 'Expenses pages' });
    expect(within(tabs).queryByRole('link', { name: 'Bills' })).not.toBeInTheDocument();
    expect(api.count('GET /v1/bills')).toBe(0);
    expect(api.count('GET /v1/summaries/payables')).toBe(0);
  });

  it('is absent where the role may not read bills (MUT-305 SUBMITTER)', async () => {
    portal(`/p/${ORG_A}/expenses`, { 'GET /v1/expenses': () => ok(page([])) }, me([firmProfile('none')]));
    const tabs = await screen.findByRole('navigation', { name: 'Expenses pages' });
    expect(within(tabs).queryByRole('link', { name: 'Bills' })).not.toBeInTheDocument();
  });
});

describe('the Bills list (S1)', () => {
  it('lists open bills with vendor, title, status, amount and what is left', async () => {
    portal(BILLS, { 'GET /v1/bills': () => ok(page([bill({ id: B2, vendor: 'Jerusalem Power Co.', title: 'Electricity', dueDate: day(-10), amount: '860.00', outstanding: '860.00', overdue: true, daysOverdue: 10 })])) });
    const table = await screen.findByRole('table', { name: 'Bills' });
    const row = within(table).getAllByRole('row')[1]!;
    expect(row).toHaveTextContent('Jerusalem Power Co.');
    expect(row).toHaveTextContent('Electricity');
    expect(row).toHaveTextContent('10 days late');
    expect(row).toHaveTextContent('₪860.00');
  });

  it('marks a bill due within seven days, and a partly paid one due later', async () => {
    portal(BILLS, { 'GET /v1/bills': () => ok(page([bill({ dueDate: day(3) }), partlyPaid({ id: B2, dueDate: day(40) })])) });
    const table = await screen.findByRole('table', { name: 'Bills' });
    const [, soon, partial] = within(table).getAllByRole('row');
    expect(soon).toHaveTextContent('Due in 3 days');
    expect(partial).toHaveTextContent('Partly paid');
    expect(partial).toHaveTextContent('₪670.00');
  });

  it('shows We owe, Overdue and the four aging buckets for one currency, never summed', async () => {
    portal(BILLS, {
      'GET /v1/summaries/payables': () =>
        ok(payables([
          { currency: 'ILS', outstanding: '3930.00', overdue: '3260.00', aging: { notDue: '670.00', days1To30: '860.00', days60Plus: '2400.00' } },
          { currency: 'USD', outstanding: '240.00', overdue: '0.00', aging: { notDue: '240.00' } },
        ])),
    });
    const strip = await screen.findByRole('group', { name: 'We owe · ILS' });
    expect(strip).toHaveTextContent('₪3,930.00');
    expect(strip).toHaveTextContent('₪3,260.00');
    const aging = screen.getByRole('group', { name: 'Aging · ILS' });
    for (const label of ['Not due', '1–30 days', '31–60 days', 'Over 60 days']) expect(aging).toHaveTextContent(label);
    expect(aging).toHaveTextContent('₪2,400.00');
    expect(screen.queryByText('$240.00')).not.toBeInTheDocument();
  });

  it('switches currency with the switch, which only shows with two currencies, and the list follows', async () => {
    const { user, router, api } = portal(BILLS, {
      'GET /v1/summaries/payables': () => ok(payables([{ currency: 'ILS', outstanding: '100.00', overdue: '0.00' }, { currency: 'USD', outstanding: '240.00', overdue: '0.00' }])),
    });
    await screen.findByRole('group', { name: 'We owe · ILS' });
    await user.click(screen.getByRole('tab', { name: 'USD' }));
    expect(await screen.findByRole('group', { name: 'We owe · USD' })).toHaveTextContent('$240.00');
    expect(locationOf(router)).toContain('currency=USD');
    await waitFor(() => expect(lastCall(api, 'GET /v1/bills')?.url.searchParams.get('currency')).toBe('USD'));
  });

  it('filters by Overdue and Paid', async () => {
    const { user, api } = portal(BILLS);
    await screen.findByText('No bills yet');
    await user.click(screen.getByRole('tab', { name: 'Overdue' }));
    await waitFor(() => expect(lastCall(api, 'GET /v1/bills')?.url.searchParams.get('overdue')).toBe('true'));
    await user.click(screen.getByRole('tab', { name: 'Paid' }));
    await waitFor(() => expect(lastCall(api, 'GET /v1/bills')?.url.searchParams.get('status')).toBe('SETTLED'));
  });

  it('says "No bills yet" with Add bill when there are none', async () => {
    portal(BILLS);
    expect(await screen.findByText('No bills yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add bill' }).length).toBeGreaterThan(0);
  });

  it('offers nothing to add on a profile that may only read bills', async () => {
    portal(BILLS, { 'GET /v1/bills': () => ok(page([bill()])) }, me([firmProfile('read')]));
    await screen.findByRole('table', { name: 'Bills' });
    expect(screen.queryByRole('button', { name: 'Add bill' })).not.toBeInTheDocument();
  });
});

const billSupplier = () => document.getElementById('hosted-bill-vendor') as HTMLElement;

describe('New bill (S2)', () => {
  it('opens from Add bill with the due date 30 days after the bill date (D5), saves, and opens the new bill', async () => {
    const created = bill({ id: B3, vendor: 'Nablus Print House', amount: '2400.00', outstanding: '2400.00', vat: null, title: null, reference: null });
    const { user, router, api } = portal(BILLS, {
      'POST /v1/bills': () => ok(created, 201),
      [`GET /v1/bills/${B3}`]: () => ok(billDetail(created)),
    });
    await screen.findByText('No bills yet');
    await user.click(screen.getAllByRole('button', { name: 'Add bill' })[0]!);
    expect(await screen.findByText('New bill', { selector: '.drawer-title' })).toBeInTheDocument();
    expect(locationOf(router)).toContain('newBill=true');
    expect(screen.getByLabelText(/^Bill date/)).toHaveValue(typedDay(TODAY));
    expect(screen.getByLabelText(/^Due date/)).toHaveValue(typedDay(day(30)));

    await user.type(billSupplier(), 'Nablus Print House');
    await user.type(screen.getByLabelText(/^Amount\b/), '2400');
    await user.click(screen.getByRole('button', { name: 'Save bill' }));

    await waitFor(() => expect(api.count('POST /v1/bills')).toBe(1));
    const call = lastCall(api, 'POST /v1/bills')!;
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
    expect(call.body).toMatchObject({ vendor: 'Nablus Print House', amount: '2400.00', currency: 'ILS', issueDate: TODAY, dueDate: day(30) });
    expect(call.body).not.toHaveProperty('title');
    expect(call.body).not.toHaveProperty('vat');
    await waitFor(() => expect(locationOf(router)).toContain(`bill=${B3}`));
    expect(locationOf(router)).not.toContain('newBill');
  });

  it('sets the due date from the 60-day chip', async () => {
    const { user } = portal(`${BILLS}?newBill=1`);
    await screen.findByText('New bill', { selector: '.drawer-title' });
    await user.click(screen.getByRole('button', { name: '60 days' }));
    expect(screen.getByLabelText(/^Due date/)).toHaveValue(typedDay(day(60)));
  });

  it('refuses a due date before the bill date at the field, without asking the server', async () => {
    const { user, api } = portal(`${BILLS}?newBill=1`);
    await screen.findByText('New bill', { selector: '.drawer-title' });
    await user.type(billSupplier(), 'Supplier');
    await user.type(screen.getByLabelText(/^Amount\b/), '10');
    const due = screen.getByLabelText(/^Due date/);
    await user.clear(due);
    await user.type(due, day(-1));
    await user.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByText('Before the bill date')).toBeInTheDocument();
    expect(api.count('POST /v1/bills')).toBe(0);
  });

  it('needs a vendor and an amount', async () => {
    const { user, api } = portal(`${BILLS}?newBill=1`);
    await screen.findByText('New bill', { selector: '.drawer-title' });
    await user.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByText('Enter the supplier')).toBeInTheDocument();
    expect(screen.getByText('Enter the amount')).toBeInTheDocument();
    expect(api.count('POST /v1/bills')).toBe(0);
  });

  it('opens nothing from a ?newBill link on a profile that may only read bills', async () => {
    portal(`${BILLS}?newBill=1`, {}, me([firmProfile('read')]));
    await screen.findByText('No bills yet');
    expect(screen.queryByText('New bill', { selector: '.drawer-title' })).not.toBeInTheDocument();
  });
});

describe('the profile’s due days (MUT-1420)', () => {
  it('a new bill is due after the profile’s days, with chips On the bill date · N · 60', async () => {
    portal(`${BILLS}?newBill=1`, {}, me([{ ...firmProfile(), billTermDays: 45 }]));
    const drawer = await screen.findByRole('dialog', { name: 'New bill' });
    expect(within(drawer).getByLabelText(/^Due date/)).toHaveValue(typedDay(day(45)));
    const chips = within(drawer).getByRole('group', { name: 'Due' });
    expect(within(chips).getAllByRole('button').map((b) => b.textContent)).toEqual(['On the bill date', '45 days', '60 days']);
    expect(within(chips).getByRole('button', { name: '45 days' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('the bill drawer (S3)', () => {
  it('shows a partly paid bill: Total, Paid, Left, its payments, no Delete', async () => {
    const shown = partlyPaid();
    portal(`${BILLS}?bill=${B1}`, { [`GET /v1/bills/${B1}`]: () => ok(billDetail(shown, [paymentOnBill()])) });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    const sums = within(drawer).getByRole('group', { name: 'Amounts' });
    expect(sums).toHaveTextContent('Total');
    expect(sums).toHaveTextContent('₪1,170.00');
    expect(sums).toHaveTextContent('₪500.00');
    expect(sums).toHaveTextContent('₪670.00');
    const payments = within(drawer).getByRole('list', { name: 'Payments' });
    expect(payments).toHaveTextContent('BILLPAY-2026-0007');
    expect(payments).toHaveTextContent('Bank transfer');
    expect(within(drawer).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
  });

  it('deletes an unpaid bill after an in-place confirm naming it', async () => {
    const shown = bill();
    const { user, router, api } = portal(`${BILLS}?bill=${B1}`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(shown)),
      [`DELETE /v1/bills/${B1}`]: () => new Response(null, { status: 204 }),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    await user.click(within(drawer).getByRole('button', { name: 'Delete' }));
    expect(within(drawer).getByText('Delete the bill from Al-Quds Office Supplies for ₪1,170.00?')).toBeInTheDocument();
    await user.click(within(drawer).getAllByRole('button', { name: 'Delete' }).at(-1)!);
    await waitFor(() => expect(api.count(`DELETE /v1/bills/${B1}`)).toBe(1));
    await waitFor(() => expect(locationOf(router)).not.toContain('bill='));
    // MUT-2415: once, with no properties.
    expect(trackPortal.mock.calls.filter((call) => (call as unknown[])[0] === 'bill_deleted')).toEqual([['bill_deleted', {}]]);
  });

  it('counts no deletion the server refuses (MUT-2415)', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(bill())),
      [`DELETE /v1/bills/${B1}`]: () => fail(409, 'CONFLICT', { reason: 'BILL_HAS_PAYMENTS' }),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    await user.click(within(drawer).getByRole('button', { name: 'Delete' }));
    await user.click(within(drawer).getAllByRole('button', { name: 'Delete' }).at(-1)!);
    await waitFor(() => expect(api.count(`DELETE /v1/bills/${B1}`)).toBe(1));
    expect(trackPortal).not.toHaveBeenCalledWith('bill_deleted', expect.anything());
  });

  it('offers no change on a profile that may only read bills', async () => {
    portal(`${BILLS}?bill=${B1}`, { [`GET /v1/bills/${B1}`]: () => ok(billDetail(partlyPaid(), [paymentOnBill()])) }, me([firmProfile('read')]));
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(within(drawer).queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Reverse payment' })).not.toBeInTheDocument();
  });
});

describe('Supplier and Date filters (MUT-1423)', () => {
  const two = [bill(), bill({ id: B2, vendor: 'Bezeq', dueDate: day(40) })];
  const open = (q: string) => portal(`${BILLS}${q}`, { 'GET /v1/bills': () => ok(page(two)), 'GET /v1/summaries/payables': () => ok(payables([])) });

  it('lists the suppliers the page names and narrows to one, in the URL', async () => {
    const { user, router } = open('');
    await screen.findByText('Bezeq', { selector: 'span' });
    await user.selectOptions(screen.getByLabelText('Supplier'), 'Bezeq');
    expect(locationOf(router)).toContain('supplier=Bezeq');
    expect(trackPortal).toHaveBeenCalledWith('expense_view_opened', { view: 'bills', filter: 'supplier' });
    await waitFor(() => expect(screen.queryByText('Al-Quds Office Supplies', { selector: 'span' })).not.toBeInTheDocument());
    expect(screen.getByText('Bezeq', { selector: 'span' })).toBeInTheDocument();
  });

  it('reads supplier and date from the URL, and clears them', async () => {
    const { user, router } = open(`?supplier=Bezeq&from=${day(30)}`);
    expect(await screen.findByText('Bezeq', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toHaveValue(typedDay(day(30)));
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(locationOf(router)).not.toContain('supplier'));
    expect(await screen.findByText('Al-Quds Office Supplies', { selector: 'span' })).toBeInTheDocument();
  });
});

describe('Record payment (S4)', () => {
  it('defaults to what is left and today, pays this bill, and says what is left', async () => {
    let state = partlyPaid();
    const { user, router, api } = portal(`${BILLS}?bill=${B1}`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(state, [paymentOnBill()])),
      'POST /v1/bill-payments': ({ body }) => {
        state = partlyPaid({ paid: '1170.00', outstanding: '0.00', status: 'SETTLED', paymentState: 'SETTLED', version: 3 });
        return ok(billPayment({ amount: (body as { amount: string }).amount }), 201);
      },
    });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    await user.click(within(drawer).getByRole('button', { name: 'Record payment' }));
    expect(locationOf(router)).toContain('billPane=pay');
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    expect(within(pane).getByLabelText(/^Amount\b/)).toHaveValue('670.00');
    expect(within(pane).getByLabelText(/^Date/)).toHaveValue(typedDay(TODAY));
    expect(within(pane).getByText('Left after this').parentElement).toHaveTextContent('₪0.00');

    await user.clear(within(pane).getByLabelText(/^Amount\b/));
    await user.type(within(pane).getByLabelText(/^Amount\b/), '500');
    expect(within(pane).getByText('Left after this').parentElement).toHaveTextContent('₪170.00');
    await user.click(within(pane).getByRole('radio', { name: 'Cash' }));
    await user.click(within(pane).getAllByRole('button', { name: 'Record payment' }).at(-1)!);

    await waitFor(() => expect(api.count('POST /v1/bill-payments')).toBe(1));
    const call = lastCall(api, 'POST /v1/bill-payments')!;
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
    expect(call.body).toEqual({ currency: 'ILS', amount: '500.00', paidOn: TODAY, method: 'CASH', allocations: [{ billId: B1, amount: '500.00' }] });
    await waitFor(() => expect(locationOf(router)).not.toContain('billPane'));
    expect(await screen.findByText('Payment recorded · ₪170.00 left')).toBeInTheDocument();
  });

  const EXP1 = 'a1111111-1111-4111-8111-111111111111';
  const payRoutes = (expenseIds: string[]) => ({
    [`GET /v1/bills/${B1}`]: () => ok(billDetail(partlyPaid(), [paymentOnBill()])),
    'POST /v1/bill-payments': () => ok({ ...billPayment({ method: 'CARD' }), receiptAsk: { expenseIds } }, 201),
  });

  it('offers Bank transfer, Cash, Card and Cheque, and sends the chosen method (MUT-1423)', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}&billPane=pay`, payRoutes([]));
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    expect(within(pane).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['BANK', 'CASH', 'CARD', 'CHEQUE']);
    await user.click(within(pane).getByRole('radio', { name: 'Cheque' }));
    await user.click(within(pane).getAllByRole('button', { name: 'Record payment' }).at(-1)!);
    await waitFor(() => expect(api.count('POST /v1/bill-payments')).toBe(1));
    expect(lastCall(api, 'POST /v1/bill-payments')!.body).toMatchObject({ method: 'CHEQUE' });
  });

  it('files the chosen receipt onto the expense the payment posted (pick A)', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}&billPane=pay`, payRoutes([EXP1]));
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    await user.click(within(pane).getByRole('radio', { name: 'Card' }));
    const file = new File(['%PDF'], 'slip.pdf', { type: 'application/pdf' });
    await user.upload(within(pane).getByTestId('bill-receipt-input'), file);
    expect(within(pane).getByText('slip.pdf')).toBeInTheDocument();
    await user.click(within(pane).getAllByRole('button', { name: 'Record payment' }).at(-1)!);
    await waitFor(() => expect(uploadExpenseReceipt).toHaveBeenCalledWith(ORG_A, EXP1, file));
    expect(lastCall(api, 'POST /v1/bill-payments')!.body).toMatchObject({ method: 'CARD' });
    expect(trackPortal).toHaveBeenCalledWith('bill_receipt_asked', {});
    expect(trackPortal).toHaveBeenCalledWith('bill_receipt_added', { how: 'upload' });
  });

  it('leaves the posted expense on Needs receipt when no file is chosen', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}&billPane=pay`, payRoutes([EXP1]));
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    await user.click(within(pane).getAllByRole('button', { name: 'Record payment' }).at(-1)!);
    await waitFor(() => expect(api.count('POST /v1/bill-payments')).toBe(1));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('bill_receipt_later', {}));
    expect(uploadExpenseReceipt).not.toHaveBeenCalled();
  });

  it('refuses a receipt file of the wrong type at the slot', async () => {
    portal(`${BILLS}?bill=${B1}&billPane=pay`, payRoutes([EXP1]));
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    fireEvent.change(within(pane).getByTestId('bill-receipt-input'), { target: { files: [new File(['x'], 'note.txt', { type: 'text/plain' })] } });
    expect(await within(pane).findByRole('alert')).toHaveTextContent('note.txt');
    expect(within(pane).queryByText('Remove')).not.toBeInTheDocument();
  });

  it('refuses more than what is left at the field', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}&billPane=pay`, { [`GET /v1/bills/${B1}`]: () => ok(billDetail(partlyPaid(), [paymentOnBill()])) });
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    await user.clear(within(pane).getByLabelText(/^Amount\b/));
    await user.type(within(pane).getByLabelText(/^Amount\b/), '900');
    await user.click(within(pane).getAllByRole('button', { name: 'Record payment' }).at(-1)!);
    expect(await within(pane).findByText("More than what's left (₪670.00)")).toBeInTheDocument();
    expect(api.count('POST /v1/bill-payments')).toBe(0);
  });

  it("shows the server's ALLOCATION_EXCEEDS_OUTSTANDING at the amount too (a payment landed elsewhere)", async () => {
    const { user } = portal(`${BILLS}?bill=${B1}&billPane=pay`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(partlyPaid(), [paymentOnBill()])),
      'POST /v1/bill-payments': () => fail(422, 'VALIDATION_FAILED', { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', billId: B1, outstanding: '170.00' }),
    });
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    await user.click(within(pane).getAllByRole('button', { name: 'Record payment' }).at(-1)!);
    expect(await within(pane).findByText("More than what's left (₪170.00)")).toBeInTheDocument();
  });
});

describe('Reverse payment (S6)', () => {
  it('confirms in place, needs a reason, and sends it', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(partlyPaid(), [paymentOnBill()])),
      [`POST /v1/bill-payments/${BP1}/reverse`]: () => ok(billPayment({ status: 'REVERSED', reversalReason: 'Wrong bill' })),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    await user.click(within(drawer).getByRole('button', { name: 'Reverse payment' }));
    const confirm = within(drawer).getByRole('group', { name: 'Reverse BILLPAY-2026-0007? ₪500.00 goes back to what we owe.' });
    await user.click(within(confirm).getByRole('button', { name: 'Reverse payment' }));
    expect(await within(confirm).findByText('Give a reason')).toBeInTheDocument();
    expect(api.count(`POST /v1/bill-payments/${BP1}/reverse`)).toBe(0);

    await user.type(within(confirm).getByLabelText('Reason'), 'Wrong bill');
    await user.click(within(confirm).getByRole('button', { name: 'Reverse payment' }));
    await waitFor(() => expect(api.count(`POST /v1/bill-payments/${BP1}/reverse`)).toBe(1));
    const call = lastCall(api, `POST /v1/bill-payments/${BP1}/reverse`)!;
    expect(call.body).toEqual({ reason: 'Wrong bill' });
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('shows a reversed payment as reversed, with no action', async () => {
    portal(`${BILLS}?bill=${B1}`, { [`GET /v1/bills/${B1}`]: () => ok(billDetail(bill(), [paymentOnBill({ status: 'REVERSED' })])) });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    const payments = within(drawer).getByRole('list', { name: 'Payments' });
    expect(payments).toHaveTextContent('Reversed');
    expect(within(payments).queryByRole('button', { name: 'Reverse payment' })).not.toBeInTheDocument();
  });
});

describe('Edit (S5)', () => {
  it('locks money and the bill date once paid in part, and sends only what changed with If-Match', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}&billPane=edit`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(partlyPaid(), [paymentOnBill()])),
      [`PATCH /v1/bills/${B1}`]: () => ok(partlyPaid({ title: 'Toner', version: 3 })),
    });
    const pane = await screen.findByRole('dialog', { name: 'Edit bill' });
    expect(within(pane).getByText("Paid in part, so the amount and bill date can't change.")).toBeInTheDocument();
    expect(within(pane).getByLabelText(/^Amount\b/)).toBeDisabled();
    expect(within(pane).getByLabelText(/^Bill date/)).toBeDisabled();
    expect(within(pane).getByLabelText(/^Supplier(?!['’])/)).toBeDisabled();
    expect(within(pane).getByLabelText(/^Due date/)).toBeEnabled();

    const title = within(pane).getByLabelText(/^Title/);
    await user.clear(title);
    await user.type(title, 'Toner');
    await user.click(within(pane).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.count(`PATCH /v1/bills/${B1}`)).toBe(1));
    const call = lastCall(api, `PATCH /v1/bills/${B1}`)!;
    expect(call.body).toEqual({ title: 'Toner' });
    expect(call.headers.get('If-Match')).toBe('2');
    // MUT-2415: whether something was already paid, nothing else.
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('bill_edited', { partly_paid: true }));
  });

  it('counts an edit of an unpaid bill as not partly paid, and nothing when nothing changed (MUT-2415)', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}&billPane=edit`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(bill())),
      [`PATCH /v1/bills/${B1}`]: () => ok(bill({ title: 'Toner', version: 3 })),
    });
    const pane = await screen.findByRole('dialog', { name: 'Edit bill' });
    const title = within(pane).getByLabelText(/^Title/);
    await user.clear(title);
    await user.type(title, 'Toner');
    await user.click(within(pane).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('bill_edited', { partly_paid: false }));
    expect(api.count(`PATCH /v1/bills/${B1}`)).toBe(1);
  });

  it('sends no request and no event for a save that changed nothing (MUT-2415)', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}&billPane=edit`, { [`GET /v1/bills/${B1}`]: () => ok(billDetail(bill())) });
    const pane = await screen.findByRole('dialog', { name: 'Edit bill' });
    await user.click(within(pane).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit bill' })).not.toBeInTheDocument());
    expect(api.count(`PATCH /v1/bills/${B1}`)).toBe(0);
    expect(trackPortal).not.toHaveBeenCalledWith('bill_edited', expect.anything());
  });

  it('counts no edit the server refuses (MUT-2415)', async () => {
    const { user, api } = portal(`${BILLS}?bill=${B1}&billPane=edit`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(bill())),
      [`PATCH /v1/bills/${B1}`]: () => fail(409, 'CONFLICT', { reason: 'BILL_HAS_PAYMENTS' }),
    });
    const pane = await screen.findByRole('dialog', { name: 'Edit bill' });
    const title = within(pane).getByLabelText(/^Title/);
    await user.clear(title);
    await user.type(title, 'Toner');
    await user.click(within(pane).getByRole('button', { name: 'Save' }));
    await within(pane).findByRole('alert');
    expect(api.count(`PATCH /v1/bills/${B1}`)).toBe(1);
    expect(trackPortal).not.toHaveBeenCalledWith('bill_edited', expect.anything());
  });

  it('says why when the server refuses a money change on a bill that was paid meanwhile', async () => {
    const { user } = portal(`${BILLS}?bill=${B1}&billPane=edit`, {
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(bill())),
      [`PATCH /v1/bills/${B1}`]: () => fail(409, 'CONFLICT', { reason: 'BILL_HAS_PAYMENTS' }),
    });
    const pane = await screen.findByRole('dialog', { name: 'Edit bill' });
    const amount = within(pane).getByLabelText(/^Amount\b/);
    await user.clear(amount);
    await user.type(amount, '1200');
    await user.click(within(pane).getByRole('button', { name: 'Save' }));
    expect(await within(pane).findByRole('alert')).toHaveTextContent("Paid in part, so the amount can't change.");
  });
});

describe('MUT-309 art and motion (Claude Design, 2026-11-29)', () => {
  /** A bill with 670.00 left; paying it all settles it on the next read. */
  function settling(routes: Record<string, Handler> = {}) {
    let state = partlyPaid();
    let payments = [paymentOnBill()];
    return portal(`${BILLS}?bill=${B1}`, {
      'GET /v1/bills': () => ok(page([state])),
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(state, payments)),
      'POST /v1/bill-payments': ({ body }) => {
        const amount = (body as { amount: string }).amount;
        const left = amount === '670.00' ? '0.00' : '170.00';
        state = partlyPaid({ paid: amount === '670.00' ? '1170.00' : '1000.00', outstanding: left, status: left === '0.00' ? 'SETTLED' : 'OPEN', paymentState: left === '0.00' ? 'SETTLED' : 'PARTIAL', version: 3 });
        payments = [...payments, paymentOnBill({ billPaymentId: 'f2222222-2222-4222-8222-222222222222', number: 'BILLPAY-2026-0008', amount })];
        return ok(billPayment({ amount }), 201);
      },
      ...routes,
    });
  }

  async function payFromDrawer(user: ReturnType<typeof renderPortal>['user'], amount?: string) {
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    await user.click(within(drawer).getByRole('button', { name: 'Record payment' }));
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    if (amount) {
      await user.clear(within(pane).getByLabelText(/^Amount\b/));
      await user.type(within(pane).getByLabelText(/^Amount\b/), amount);
    }
    await user.click(within(pane).getAllByRole('button', { name: 'Record payment' }).at(-1)!);
  }

  it('the empty Bills list shows the bills-empty scene, its nuqta dropping in', async () => {
    portal(BILLS);
    await screen.findByText('No bills yet');
    const scene = document.querySelector('.hp-bills-empty [data-scene="bills-empty"]');
    expect(scene).not.toBeNull();
    expect(scene).toHaveAttribute('data-scene-art', 'bills-empty');
    expect(scene).not.toHaveAttribute('data-placeholder');
    expect(scene).toHaveClass('hp-scene--drop-in');
    expect(scene?.querySelector('[data-part="nuqta"]')).not.toBeNull();
  });

  it('shows the -rtl drawing in Arabic', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(BILLS);
    await waitFor(() => expect(document.querySelector('[data-scene="bills-empty"]')).toHaveAttribute('data-scene-art', 'bills-empty-rtl'));
  });

  it('a filter with nothing in it has no art', async () => {
    const { user } = portal(BILLS);
    await screen.findByText('No bills yet');
    await user.click(screen.getByRole('tab', { name: 'Overdue' }));
    await waitFor(() => expect(screen.queryByText('No bills yet')).not.toBeInTheDocument());
    expect(document.querySelector('[data-scene="bills-empty"]')).toBeNull();
  });

  it('"Left after this" keeps the final figure for screen readers while the digits move, and announces nothing', async () => {
    const { user } = portal(`${BILLS}?bill=${B1}&billPane=pay`, { [`GET /v1/bills/${B1}`]: () => ok(billDetail(partlyPaid(), [paymentOnBill()])) });
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    const row = within(pane).getByText('Left after this').parentElement!;
    expect(row.querySelector('[aria-live]')).toBeNull();
    expect(row.querySelector('.hp-counting[aria-hidden="true"]')).not.toBeNull();
    await user.clear(within(pane).getByLabelText(/^Amount\b/));
    await user.type(within(pane).getByLabelText(/^Amount\b/), '500');
    expect(row.querySelector('.sr-only')).toHaveTextContent('₪170.00');
    await waitFor(() => expect(row.querySelector('.hp-counting')).toHaveTextContent('₪170.00'), { timeout: 3000 });
  });

  it('over what is left, the figure is a dash', async () => {
    const { user } = portal(`${BILLS}?bill=${B1}&billPane=pay`, { [`GET /v1/bills/${B1}`]: () => ok(billDetail(partlyPaid(), [paymentOnBill()])) });
    const pane = await screen.findByRole('dialog', { name: 'Record payment · Al-Quds Office Supplies' });
    await user.clear(within(pane).getByLabelText(/^Amount\b/));
    await user.type(within(pane).getByLabelText(/^Amount\b/), '900');
    const row = within(pane).getByText('Left after this').parentElement!;
    expect(row.querySelector('.hp-counting')).toHaveTextContent('—');
  });

  it('the last payment: the pill turns to Paid, the bill-paid spot shows, the live region says so and focus goes to the drawer title', async () => {
    const { user } = settling();
    await payFromDrawer(user);
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(await within(drawer).findByText('Payment recorded · ₪0.00 left')).toBeInTheDocument();
    await waitFor(() => expect(drawer.querySelector('.hp-bill-pill')).toHaveTextContent('Paid'));
    const spot = drawer.querySelector('[data-scene="bill-paid"]');
    expect(spot).not.toBeNull();
    expect(spot).toHaveClass('hp-scene--bill-paid');
    for (const part of ['paper', 'stamp', 'check']) expect(spot?.querySelector(`[data-part="${part}"]`)).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(drawer.querySelector('.drawer-title')));
  });

  it('the spot shows once: not after Edit and back, and not when the drawer is reopened', async () => {
    const { user } = settling();
    await payFromDrawer(user);
    let drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    await waitFor(() => expect(drawer.querySelector('[data-scene="bill-paid"]')).not.toBeNull());

    await user.click(within(drawer).getByRole('button', { name: 'Edit' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit bill' });
    await user.click(within(edit).getByRole('button', { name: 'Cancel' }));
    drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(drawer.querySelector('[data-scene="bill-paid"]')).toBeNull();

    await user.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(within(await screen.findByRole('table', { name: 'Bills' })).getByText('Al-Quds Office Supplies'));
    drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(drawer.querySelector('.hp-bill-pill')).toHaveTextContent('Paid');
    expect(drawer.querySelector('[data-scene="bill-paid"]')).toBeNull();
  });

  it('a payment that leaves something owed shows no spot', async () => {
    const { user } = settling();
    await payFromDrawer(user, '500');
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(await within(drawer).findByText('Payment recorded · ₪170.00 left')).toBeInTheDocument();
    expect(drawer.querySelector('[data-scene="bill-paid"]')).toBeNull();
  });

  it('counts bill_payment_recorded once the server confirms: currency, paid in full, which payment, where; no amount or vendor', async () => {
    const { user, api } = settling();
    await payFromDrawer(user);
    await waitFor(() => expect(api.count('POST /v1/bill-payments')).toBe(1));
    await waitFor(() => expect(trackPortal.mock.calls.filter(([event]) => event === 'bill_payment_recorded')).toEqual([['bill_payment_recorded', { currency: 'ILS', paid_in_full: true, part_number: 2, place: 'drawer' }]]));
  });

  it('counts a part payment as not in full', async () => {
    const { user } = settling();
    await payFromDrawer(user, '500');
    await waitFor(() => expect(trackPortal.mock.calls.filter(([event]) => event === 'bill_payment_recorded')).toEqual([['bill_payment_recorded', { currency: 'ILS', paid_in_full: false, part_number: 2, place: 'drawer' }]]));
  });

  it('counts nothing when the server refuses the payment', async () => {
    const { user, api } = settling({ 'POST /v1/bill-payments': () => fail(422, 'VALIDATION_FAILED', { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', billId: B1, outstanding: '170.00' }) });
    await payFromDrawer(user);
    await waitFor(() => expect(api.count('POST /v1/bill-payments')).toBe(1));
    await screen.findByText("More than what's left (₪170.00)");
    expect(trackPortal).not.toHaveBeenCalledWith('bill_payment_recorded', expect.anything());
  });
});
