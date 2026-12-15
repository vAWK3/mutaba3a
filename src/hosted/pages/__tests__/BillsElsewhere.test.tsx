import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { typedDay } from '../../../lib/dateGrid';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { ExpenseReceipt } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { organizationSummary, page } from './fixtures';
import { B1, B2, B3, RX1, bill, billDetail, day, firmProfile, payables } from './billFixtures';

/** MUT-309: bills where they meet the rest of the portal: Review receipt (S7), Owed (S8), Home (S9), posted expenses (S10). */

const CATEGORIES = { items: [{ id: 'cat-1', name: 'Office supplies', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] };

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

beforeEach(() => {
  trackPortal.mockClear();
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
    'GET /v1/receipts': () => ok(page([])),
    'GET /v1/bills': () => ok(page([])),
    'GET /v1/summaries/payables': () => ok(payables([])),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

function receipt(overrides: Partial<ExpenseReceipt> = {}): ExpenseReceipt {
  return {
    id: RX1,
    expenseId: null,
    billId: null,
    filename: 'invoice.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 1000,
    status: 'READY',
    filingStatus: 'TO_REVIEW',
    receivedOn: day(-1),
    suggested: {
      readerVersion: 'test-1',
      date: { value: day(-28), source: 'qr', confidence: 0.95 },
      totalMinor: { value: '117000', source: 'qr', confidence: 0.95 },
      currency: { value: 'ILS', source: 'qr', confidence: 0.95 },
      vendorName: { value: 'Al-Quds Office Supplies', source: 'qr', confidence: 0.9 },
    },
    approved: null,
    approvedAt: null,
    version: 1,
    uploadedByUserId: null,
    createdAt: '',
    completedAt: '',
    uploadBatchId: null,
    reading: null,
    ...overrides,
  } as unknown as ExpenseReceipt;
}

const lastCall = (api: ReturnType<typeof stubApi>, key: string) => [...api.calls].reverse().find((c) => `${c.method} ${c.url.pathname}` === key);

describe('Review receipt › Bill (S7, D1)', () => {
  const REVIEW = `/p/${ORG_A}/expenses/receipts/${RX1}`;
  const receiptRoutes = (r = receipt()): Record<string, Handler> => ({
    'GET /v1/receipts': () => ok(page([{ ...r, expense: null }])),
    'GET /v1/receipts/counts': () => ok({ toReview: 1, filed: 0 }),
    [`GET /v1/receipts/${RX1}`]: () => ok(r),
    [`GET /v1/receipts/${RX1}/download`]: () => ok({ url: 'https://storage.test/rx', expiresAt: '2099-01-01T00:00:00Z', filename: r.filename, mimeType: r.mimeType }),
  });

  it('offers Not paid yet beside the paid answers on a firm profile; it files the receipt to a new bill in one call', async () => {
    const created = bill({ id: B3, receiptIds: [RX1] });
    const { user, router, api } = portal(REVIEW, { ...receiptRoutes(), 'POST /v1/bills': () => ok(created, 201) });
    const question = await screen.findByRole('group', { name: 'How was it paid?' });
    await user.click(within(question).getByRole('button', { name: 'Not paid yet' }));
    expect(locationOf(router)).toContain('as=bill');
    // The receipt's reading fills the bill: vendor, amount, currency, and its date as the bill date.
    expect(screen.getByLabelText(/^Supplier(?!['’])/)).toHaveValue('Al-Quds Office Supplies');
    expect(screen.getByLabelText(/^Amount\b/)).toHaveValue('1170.00');
    expect(screen.getByLabelText(/^Bill date/)).toHaveValue(typedDay(day(-28)));
    expect(screen.getByLabelText(/^Due date/)).toHaveValue(typedDay(day(2)));

    await user.click(screen.getByRole('button', { name: 'Save bill' }));
    await waitFor(() => expect(api.count('POST /v1/bills')).toBe(1));
    expect(lastCall(api, 'POST /v1/bills')!.body).toMatchObject({ receiptId: RX1, vendor: 'Al-Quds Office Supplies', amount: '1170.00', currency: 'ILS', issueDate: day(-28), dueDate: day(2) });
    expect(api.count(`POST /v1/receipts/${RX1}/approve`)).toBe(0);
    expect(await screen.findByText('Saved as a bill')).toBeInTheDocument();
  });

  describe('To pay offered where nothing proves payment (MUT-2070, MUT-2029)', () => {
    const suggest = (r = receipt()) => ({ ...receiptRoutes({ ...r, suggest: 'BILL' } as never) });
    it('opens a scan suggested as a bill on Not paid yet, and saving it as a bill counts to_pay', async () => {
      const { api, user } = portal(REVIEW, { ...suggest(), 'POST /v1/bills': () => ok(bill({ id: B3, receiptIds: [RX1] }), 201) });
      const question = await screen.findByRole('group', { name: 'How was it paid?' });
      expect(within(question).getByRole('button', { name: 'Not paid yet' })).toHaveAttribute('aria-pressed', 'true');
      const save = await screen.findByRole('button', { name: 'Save bill' });
      expect(api.count('POST /v1/bills')).toBe(0);
      await user.click(save);
      await waitFor(() => expect(api.count('POST /v1/bills')).toBe(1));
      await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('bill_suggestion_acted', { action: 'to_pay', from: 'review' }));
    });
    it('switches back to the expense on a paid answer and counts keep_expense', async () => {
      const { user, router } = portal(REVIEW, suggest());
      const question = await screen.findByRole('group', { name: 'How was it paid?' });
      await user.click(within(question).getByRole('button', { name: 'Card' }));
      expect(await screen.findByRole('button', { name: 'Approve and file' })).toBeInTheDocument();
      expect(locationOf(router)).toContain('as=expense');
      expect(trackPortal).toHaveBeenCalledWith('bill_suggestion_acted', { action: 'keep_expense', from: 'review' });
    });
    it('keeps the expense form when nothing suggests a bill', async () => {
      portal(REVIEW, receiptRoutes());
      expect(await screen.findByRole('button', { name: 'Approve and file' })).toBeInTheDocument();
    });
  });

  it('keeps the expense form and no switch on a profile without bills', async () => {
    portal(REVIEW, receiptRoutes(), me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write' } })]));
    expect(await screen.findByRole('button', { name: 'Approve and file' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Not paid yet' })).not.toBeInTheDocument();
  });

  it('says a receipt filed on a bill is on that bill, and opens it', async () => {
    portal(REVIEW, receiptRoutes(receipt({ filingStatus: 'FILED', billId: B1 } as Partial<ExpenseReceipt>)), me([firmProfile()]));
    expect(await screen.findByText('Filed on this bill')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open bill' })).toHaveAttribute('href', `/p/${ORG_A}/expenses?view=bills&bill=${B1}`);
  });

  it('refuses a receipt already filed meanwhile, and offers what it is on', async () => {
    const { user } = portal(REVIEW, { ...receiptRoutes(), 'POST /v1/bills': () => fail(409, 'CONFLICT', { reason: 'RECEIPT_ALREADY_FILED' }) });
    const question = await screen.findByRole('group', { name: 'How was it paid?' });
    await user.click(within(question).getByRole('button', { name: 'Not paid yet' }));
    await user.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByText('This document is already filed.')).toBeInTheDocument();
  });
});

describe('Owed › We owe (S8, AC3)', () => {
  const OWED = `/p/${ORG_A}/owed`;

  it('shows Owed to us and We owe side by side for one currency on a firm profile', async () => {
    portal(OWED, {
      'GET /v1/summaries/organization': () => ok(organizationSummary(true)),
      'GET /v1/summaries/payables': () => ok(payables([{ currency: 'ILS', outstanding: '3930.00', overdue: '3260.00' }, { currency: 'USD', outstanding: '240.00', overdue: '0.00' }])),
    });
    const toUs = await screen.findByRole('group', { name: 'Owed to us · ILS' });
    expect(toUs).toHaveTextContent('₪12,000.00');
    const weOwe = screen.getByRole('group', { name: 'We owe · ILS' });
    expect(weOwe).toHaveTextContent('₪3,930.00');
    expect(weOwe).toHaveTextContent('₪3,260.00');
    expect(within(weOwe).getByRole('link', { name: 'Bills' })).toHaveAttribute('href', `/p/${ORG_A}/expenses?view=bills`);
  });

  it('switches both with the one currency switch, which covers both sides', async () => {
    const { user } = portal(OWED, {
      'GET /v1/summaries/organization': () => ok(organizationSummary(false)),
      'GET /v1/summaries/payables': () => ok(payables([{ currency: 'ILS', outstanding: '100.00', overdue: '0.00' }, { currency: 'USD', outstanding: '240.00', overdue: '0.00' }])),
    });
    await screen.findByRole('group', { name: 'We owe · ILS' });
    await user.click(screen.getByRole('tab', { name: 'USD' }));
    expect(await screen.findByRole('group', { name: 'We owe · USD' })).toHaveTextContent('$240.00');
    expect(screen.getByRole('group', { name: 'Owed to us · USD' })).toHaveTextContent('$0.00');
  });

  it('shows We owe even when nothing is owed to us', async () => {
    portal(OWED, {
      'GET /v1/summaries/organization': () => ok({ asOf: day(0), currencies: [] }),
      'GET /v1/summaries/payables': () => ok(payables([{ currency: 'ILS', outstanding: '860.00', overdue: '860.00' }])),
    });
    expect(await screen.findByRole('group', { name: 'We owe · ILS' })).toHaveTextContent('₪860.00');
  });

  it("leaves a profile without bills exactly as it was: no We owe, no payables read", async () => {
    const { api } = portal(OWED, { 'GET /v1/summaries/organization': () => ok(organizationSummary(false)) }, me([profile()]));
    await screen.findByText('₪12,000.00');
    expect(screen.queryByText('We owe')).not.toBeInTheDocument();
    expect(screen.queryByText('Owed to us')).not.toBeInTheDocument();
    expect(api.count('GET /v1/summaries/payables')).toBe(0);
  });
});

describe('Home › Bills due (S9, AC9)', () => {
  const HOME = `/p/${ORG_A}`;

  it('lists bills overdue, then due within seven days, by vendor and days, with no amounts', async () => {
    const { api } = portal(HOME, {
      'GET /v1/bills': () =>
        ok(page([
          bill({ id: B1, vendor: 'Al-Quds Office Supplies', dueDate: day(2) }),
          bill({ id: B2, vendor: 'Jerusalem Power Co.', dueDate: day(-10), amount: '860.00', outstanding: '860.00' }),
        ])),
    });
    const group = await screen.findByRole('region', { name: 'Bills due' });
    const items = within(group).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Jerusalem Power Co.');
    expect(items[0]).toHaveTextContent('10 days late');
    expect(items[1]).toHaveTextContent('Al-Quds Office Supplies');
    expect(items[1]).toHaveTextContent('Due in 2 days');
    expect(group).not.toHaveTextContent('₪');
    expect(within(items[0]!).getByRole('link', { name: 'Jerusalem Power Co.' })).toHaveAttribute('href', `/p/${ORG_A}/expenses?view=bills&bill=${B2}`);
    const call = lastCall(api, 'GET /v1/bills')!;
    expect(call.url.searchParams.get('status')).toBe('OPEN');
    expect(call.url.searchParams.get('dueOnOrBefore')).toBe(day(7));
  });

  it('is absent with nothing due, and never asked on a profile without bills', async () => {
    const { api } = portal(HOME, {}, me([profile()]));
    await screen.findByRole('region', { name: 'Waiting for you' });
    expect(screen.queryByRole('region', { name: 'Bills due' })).not.toBeInTheDocument();
    expect(api.count('GET /v1/bills')).toBe(0);
  });
});

describe('an expense posted by a bill payment (S10, AC8)', () => {
  const POSTED = {
    id: 'x1',
    occurredOn: day(-5),
    amount: '500.00',
    currency: 'ILS',
    title: 'Paper and toner',
    vendor: 'Al-Quds Office Supplies',
    categoryId: 'cat-1',
    customerId: null,
    projectId: null,
    notes: null,
    createdByUserId: 'u1',
    postedBy: { billId: B1, billPaymentId: 'p1' },
    receipts: [],
    version: 1,
    createdAt: '',
    updatedAt: '',
  };

  it('carries a Bill badge in the list', async () => {
    portal(`/p/${ORG_A}/expenses`, { 'GET /v1/expenses': () => ok(page([POSTED, { ...POSTED, id: 'x2', title: 'Coffee', postedBy: null }])) });
    const table = await screen.findByRole('table', { name: 'Expenses' });
    const [, posted, plain] = within(table).getAllByRole('row');
    expect(within(posted!).getByText('Bill')).toBeInTheDocument();
    expect(within(plain!).queryByText('Bill')).not.toBeInTheDocument();
  });

  it('opens read-only, says which bill it came from and links to it', async () => {
    portal(`/p/${ORG_A}/expenses?expense=x1`, {
      'GET /v1/expenses': () => ok(page([POSTED])),
      'GET /v1/expenses/x1': () => ok(POSTED),
      'GET /v1/expense-groups': () => ok({ items: [] }),
    });
    const note = await screen.findByText('From bill · Al-Quds Office Supplies');
    expect(screen.getByText('Changes only by reversing the payment.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open bill' })).toHaveAttribute('href', `/p/${ORG_A}/expenses?view=bills&bill=${B1}`);
    expect(note).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Amount\b/)).toBeDisabled();
  });

  it('still opens the bill drawer from that link', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses?expense=x1`, {
      'GET /v1/expenses': () => ok(page([POSTED])),
      'GET /v1/expenses/x1': () => ok(POSTED),
      'GET /v1/expense-groups': () => ok({ items: [] }),
      [`GET /v1/bills/${B1}`]: () => ok(billDetail(bill())),
    });
    await user.click(await screen.findByRole('link', { name: 'Open bill' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?view=bills&bill=${B1}`));
    expect(await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' })).toBeInTheDocument();
  });
});
