import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { C1, CUSTOMERS, page } from './fixtures';

/** MUT-44: the expenses list and the drawer it opens. */

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const CATEGORIES = { items: [{ id: 'cat-1', name: 'Software', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] };

function expense(overrides: Record<string, unknown> = {}) {
  return {
    id: 'e1',
    occurredOn: '2026-10-01',
    amount: '45.50',
    currency: 'ILS',
    title: 'Office supplies',
    vendor: null,
    categoryId: 'cat-1',
    customerId: C1,
    projectId: null,
    notes: null,
    createdByUserId: 'u1',
    version: 1,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile()])),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/expense-categories': () => ok(CATEGORIES),
    'GET /v1/expenses': () => ok(page([])),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

describe('ExpensesList', () => {
  it('lists expenses with date, title, category, client and amount', async () => {
    portal(`/p/${ORG_A}/expenses`, { 'GET /v1/expenses': () => ok(page([expense()])) });
    const table = await screen.findByRole('table', { name: 'Expenses' });
    const row = within(table).getAllByRole('row')[1];
    expect(row).toHaveTextContent('Office supplies');
    expect(row).toHaveTextContent('Software');
    expect(row).toHaveTextContent('Al-Quds Bakery');
    expect(row).toHaveTextContent('₪45.50');
  });

  it('MUT-557: an expense the server flags shows "No allocation number" beside its title; the rest do not', async () => {
    portal(`/p/${ORG_A}/expenses`, {
      'GET /v1/expenses': () => ok(page([expense({ allocationNumberMissing: true }), expense({ id: 'e2', title: 'Coffee', allocationNumberMissing: false })])),
    });
    const table = await screen.findByRole('table', { name: 'Expenses' });
    const [, flagged, plain] = within(table).getAllByRole('row');
    expect(within(flagged!).getByTestId('expense-allocation-missing')).toHaveTextContent('No allocation number');
    expect(within(plain!).queryByTestId('expense-allocation-missing')).not.toBeInTheDocument();
  });

  it('MUT-574: a kept check that differs or could not run shows one warning badge beside the title; a checked one and none show nothing', async () => {
    const check = (status: string, fields: string[] = [], reason: string | null = null) => ({ status, reason, fields, checkedAt: '2026-12-15T09:00:00.000Z' });
    portal(`/p/${ORG_A}/expenses`, {
      'GET /v1/expenses': () =>
        ok(
          page([
            expense({ id: 'e1', title: 'Hosting', allocationCheck: check('mismatch', ['amount']) }),
            expense({ id: 'e2', title: 'Cloud', allocationCheck: check('couldnt_check', [], 'unknown') }),
            expense({ id: 'e3', title: 'Domain', allocationCheck: check('checked') }),
            expense({ id: 'e4', title: 'Coffee', allocationCheck: null }),
          ]),
        ),
    });
    const table = await screen.findByRole('table', { name: 'Expenses' });
    const rows = within(table).getAllByRole('row').slice(1);
    const badge = (row: HTMLElement) => within(row).queryByTestId('expense-allocation-check');
    const byTitle = (title: string) => rows.find((r) => r.textContent?.includes(title))!;
    expect(badge(byTitle('Hosting'))).toHaveTextContent("Doesn't match: Amount");
    expect(badge(byTitle('Cloud'))).toHaveTextContent("Couldn't check");
    expect(badge(byTitle('Domain'))).not.toBeInTheDocument();
    expect(badge(byTitle('Coffee'))).not.toBeInTheDocument();
  });

  it('shows an empty state with a "Record expense" action when there are none', async () => {
    portal(`/p/${ORG_A}/expenses`);
    expect(await screen.findByText('No expenses recorded on this profile yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Record expense' }).length).toBeGreaterThan(0);
  });

  it('opens the drawer in create mode via the header button and sets ?newExpense=1', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    await screen.findByText('No expenses recorded on this profile yet');
    await user.click(screen.getAllByRole('button', { name: 'Record expense' })[0]);
    expect(await screen.findByText('Record expense', { selector: '.drawer-title' })).toBeInTheDocument();
    expect(locationOf(router)).toContain('newExpense=true');
  });

  it('does not refetch the list when the drawer opens or closes (cache key excludes drawer state)', async () => {
    const { user, api } = portal(`/p/${ORG_A}/expenses`, { 'GET /v1/expenses': () => ok(page([expense()])) });
    await screen.findByText('Office supplies');
    const before = api.count('GET /v1/expenses');
    expect(before).toBeGreaterThan(0);

    await user.click(screen.getAllByRole('button', { name: 'Record expense' })[0]);
    await screen.findByText('Record expense', { selector: '.drawer-title' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('Record expense', { selector: '.drawer-title' })).not.toBeInTheDocument());

    expect(api.count('GET /v1/expenses')).toBe(before);
  });

  it('opens the drawer in edit mode by clicking a row, with ?expense=<id>', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`, { 'GET /v1/expenses': () => ok(page([expense()])), 'GET /v1/expenses/e1': () => ok(expense({ receipts: [] })) });
    const table = await screen.findByRole('table', { name: 'Expenses' });
    await user.click(within(table).getAllByRole('row')[1]);
    expect(await screen.findByText('Edit expense', { selector: '.drawer-title' })).toBeInTheDocument();
    expect(locationOf(router)).toContain(`expense=e1`);
  });

  it('clears the drawer search params on close', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    await screen.findByText('No expenses recorded on this profile yet');
    await user.click(screen.getAllByRole('button', { name: 'Record expense' })[0]);
    await screen.findByText('Record expense', { selector: '.drawer-title' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(locationOf(router)).not.toContain('newExpense'));
  });

  it('is the Expenses destination in the pill, at the same URL (MUT-424)', async () => {
    portal(`/p/${ORG_A}`);
    const nav = await screen.findByRole('navigation', { name: 'Sections' });
    expect(within(nav).getByRole('link', { name: 'Expenses' })).toHaveAttribute('href', `/p/${ORG_A}/expenses`);
  });
});

describe('ExpensesList: document-first (MUT-1652, MUT-1650 D1/D5/D7/D8)', () => {
  const BUSINESS = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } });
  const PERSONAL = profile({ writerOfRecord: null, owned: true, type: 'PERSONAL', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } });
  const W1 = 'f0000000-0000-4000-8000-000000000001';
  const bucket = {
    currencies: [
      { currency: 'ILS', totalMinor: '18000', total: '180.00', count: 1, categories: [{ categoryId: 'cat-1', totalMinor: '18000', count: 1, share: 100 }] },
      { currency: 'USD', totalMinor: '1599', total: '15.99', count: 1, categories: [{ categoryId: null, totalMinor: '1599', count: 1, share: 100 }] },
    ],
    items: [expense({ id: W1, title: 'Paz', amount: '180.00', occurredOn: '2026-12-02' })],
    nextCursor: null,
  };

  it('a business profile lists only expenses with their document, and the Without receipt row comes last', async () => {
    const { api } = portal(`/p/${ORG_A}/expenses?view=receipts`, {
      'GET /v1/me': () => ok(me([BUSINESS])),
      'GET /v1/expenses': () => ok(page([expense()])),
      'GET /v1/expenses/without-receipt': () => ok(bucket),
    });
    const row = await screen.findByTestId('bucket-row-expense');
    expect(row).toHaveTextContent('Without receipt');
    expect(row).toHaveTextContent('2 expenses');
    expect(row).toHaveTextContent('₪180.00');
    expect(row).toHaveTextContent('$15.99');
    const list = api.calls.find((c) => c.url.pathname === '/v1/expenses');
    expect(list?.url.searchParams.get('receipt')).toBe('with');
  });

  it('a personal profile keeps the plain list: no receipt filter, no bucket (D5)', async () => {
    const { api } = portal(`/p/${ORG_A}/expenses?view=receipts`, { 'GET /v1/me': () => ok(me([PERSONAL])), 'GET /v1/expenses': () => ok(page([expense()])) });
    await screen.findByRole('table', { name: 'Expenses' });
    expect(api.calls.find((c) => c.url.pathname === '/v1/expenses')?.url.searchParams.get('receipt')).toBeNull();
    expect(api.calls.some((c) => c.url.pathname === '/v1/expenses/without-receipt')).toBe(false);
    expect(screen.queryByTestId('bucket-row-expense')).toBeNull();
  });

  it('a firm submitter keeps the plain list of their own expenses: no receipt filter, no bucket or Needs receipt read (MUT-1862)', async () => {
    const SUBMITTER = profile({ role: 'SUBMITTER', firm: true, owned: false, type: 'BUSINESS', access: { expenses: 'read-write', customers: 'read', payments: 'none', capture: 'none', summaries: 'none' } });
    const { api } = portal(`/p/${ORG_A}/expenses?view=receipts`, { 'GET /v1/me': () => ok(me([SUBMITTER])), 'GET /v1/expenses': () => ok(page([expense({ title: 'Associate filing stamp' })])) });
    await screen.findByText('Associate filing stamp');
    expect(api.calls.find((c) => c.url.pathname === '/v1/expenses')?.url.searchParams.get('receipt')).toBeNull();
    expect(api.calls.some((c) => c.url.pathname === '/v1/expenses/without-receipt' || c.url.pathname === '/v1/expenses/needs-receipt')).toBe(false);
  });

  it('the row opens the drawer from the URL: a currency switch, categories with %, and Needs a receipt takes the mark off', async () => {
    const unwaived: unknown[] = [];
    const { router } = portal(`/p/${ORG_A}/expenses?view=receipts`, {
      'GET /v1/me': () => ok(me([BUSINESS])),
      'GET /v1/expenses': () => ok(page([expense()])),
      'GET /v1/expenses/without-receipt': () => ok(bucket),
      'POST /v1/expenses/needs-receipt/unwaive': ({ body }) => {
        unwaived.push(body);
        return ok({ ids: [W1] });
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByTestId('bucket-row-expense'));
    await waitFor(() => expect(locationOf(router)).toContain('withoutReceipt'));
    const drawer = await screen.findByTestId('bucket-drawer');
    expect(within(drawer).getByRole('tab', { name: 'USD' })).toBeTruthy();
    expect(drawer).toHaveTextContent('Software');
    expect(drawer).toHaveTextContent('100%');
    await user.click(within(screen.getByTestId(`bucket-expense-${W1}`)).getByRole('button', { name: 'Needs a receipt' }));
    await waitFor(() => expect(unwaived).toEqual([{ ids: [W1] }]));
  });

  it('the row hides itself when the bucket is empty', async () => {
    portal(`/p/${ORG_A}/expenses?view=receipts`, {
      'GET /v1/me': () => ok(me([BUSINESS])),
      'GET /v1/expenses': () => ok(page([expense()])),
      'GET /v1/expenses/without-receipt': () => ok({ currencies: [], items: [], nextCursor: null }),
    });
    await screen.findByRole('table', { name: 'Expenses' });
    expect(screen.queryByTestId('bucket-row-expense')).toBeNull();
  });
});

describe('ExpensesList: receipts on a new expense (MUT-491)', () => {
  const R = (id: string, filename: string, status = 'READY') => ({ id, expenseId: 'e1', filename, mimeType: 'application/pdf', sizeBytes: 4, status, uploadedByUserId: 'u1', createdAt: '', completedAt: '' });

  it('a failed receipt leaves the new expense open at ?expense=<id>, the others in, created once', async () => {
    const landed: ReturnType<typeof R>[] = [];
    let n = 0;
    const names = new Map<string, string>();
    const { user, router, api } = portal(`/p/${ORG_A}/expenses?newExpense=true`, {
      'POST /v1/expenses': () => ok(expense({ id: 'e1', title: null, customerId: null }), 201),
      'GET /v1/expenses/e1': () => ok({ ...expense({ id: 'e1', title: null, customerId: null }), receipts: landed }),
      'POST /v1/expenses/e1/receipts': ({ body }) => {
        const id = `r${++n}`;
        names.set(id, (body as { filename: string }).filename);
        return ok({ receipt: R(id, names.get(id)!, 'PENDING_UPLOAD'), upload: { url: `https://storage.googleapis.com/b/${id}`, method: 'PUT', headers: {}, expiresAt: '' } }, 201);
      },
      'PUT /b/r1': () => new Response(null, { status: 200 }),
      'PUT /b/r2': () => new Response(null, { status: 403 }),
      'DELETE /v1/expenses/e1/receipts/r2': () => new Response(null, { status: 204 }),
      'POST /v1/expenses/e1/receipts/r1/complete': () => {
        landed.push(R('r1', names.get('r1')!));
        return ok(landed[0]);
      },
    });
    await user.type(await screen.findByPlaceholderText('0.00'), '12.50');
    await user.selectOptions(await screen.findByDisplayValue('Choose a category'), 'cat-1');
    const input = document.querySelector('.drawer input[type="file"]') as HTMLInputElement;
    await user.upload(input, [new File(['%PDF'], 'taxi.pdf', { type: 'application/pdf' }), new File(['%PDF'], 'hotel.pdf', { type: 'application/pdf' })]);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByTestId('save-moment-confirm'));

    expect(await screen.findByText("Couldn't upload the receipt. Try again.")).toBeInTheDocument();
    await waitFor(() => expect(locationOf(router)).toContain('expense=e1'));
    expect(locationOf(router)).not.toContain('newExpense');
    expect(screen.getByText('Edit expense', { selector: '.drawer-title' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument());
    expect(api.count('POST /v1/expenses')).toBe(1);
  });
});

