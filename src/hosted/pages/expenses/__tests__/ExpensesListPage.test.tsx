import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { PROJECTS, P1, page } from '../../__tests__/fixtures';
import { bill, firmProfile } from '../../__tests__/billFixtures';

/** MUT-2539: Expenses of the new navigation (`portal_nav` on layout C). */
const B1 = 'e1111111-1111-4111-8111-111111111111';
const X1 = 'a1111111-1111-4111-8111-111111111111';
const V1 = 'd1111111-1111-4111-8111-111111111111';
const CAT = 'd2222222-2222-4222-8222-222222222222';
const expense = {
  id: X1, occurredOn: '2026-12-01', amount: '1170.00', currency: 'ILS', title: 'Toner', vendor: 'Paid Supplier', categoryId: null, customerId: null, projectId: null, notes: null, madeIn: null,
  vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '1000.00', vat: '170.00', gross: '1170.00' }, firstReceipt: null, version: 1, createdAt: '', updatedAt: '', paidWith: null,
  backing: { state: 'PAID', documents: [{ receiptId: 'r1', kind: 'TAX_INVOICE_RECEIPT' }], proof: true, vatDeductible: true, awaiting: null },
};
const toPay = bill({ id: B1, vendor: 'Gulf Feed', backing: { state: 'TO_PAY', documents: [], vatDeductible: true } as never } as never);
const ON = ['business_terms', 'portal_nav'];

function setup({ path = '/expenses', features = ON, p = firmProfile(), others = [] as ReturnType<typeof profile>[], routes = {} as Record<string, Handler> } = {}) {
  const m = me([p, ...others]);
  m.user.features = features;
  const stub = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(m),
    'GET /v1/bills': () => ok(page([toPay])),
    'GET /v1/expenses': () => ok(page([expense])),
    'GET /v1/expenses/needs-receipt': () => ok({ groups: [], needsInvoice: null, nextCursor: null, counts: { receipts: 0, invoices: 0, byCurrency: [] } }),
    'GET /v1/expenses/without-receipt': () => ok({ currencies: [], items: [], nextCursor: null }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    'GET /v1/projects': () => ok(page(PROJECTS)),
    'GET /v1/expense-categories': () => ok({ items: [{ id: CAT, name: 'Fuel', presetKey: null, otherNames: [], color: null, archived: false, group: null }] }),
    'GET /v1/suppliers/overview': () => ok({ items: [{ vendorId: V1, name: 'Gulf Feed', categoryId: null, expenseCount: 1, spentThisYear: [], toPay: [] }], nextCursor: null, total: 1 }),
    'GET /v1/summaries/payables': () => ok({ asOf: '2026-12-15', currencies: [{ currency: 'ILS', outstanding: '900.00', overdue: '0.00', openBills: 1, overdueBills: 0, aging: {} }] }),
    'GET /v1/summaries/expenses': () => ok({ from: '2026-12-01', to: '2026-12-31', currencies: [{ currency: 'ILS', total: '1170.00', count: 1, byCategory: [], byCustomer: [] }] }),
    ...routes,
  });
  const last = (pathname: string) => { const c = stub.calls.filter((x) => x.method === 'GET' && x.url.pathname === pathname).at(-1); return c ? Object.fromEntries(c.url.searchParams) : null; };
  return { stub, last, ...renderPortal(`/p/${ORG_A}${path}`) };
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('Expenses of the new navigation (MUT-2539)', () => {
  it('has All, To pay and Paid, and the totals of the whole book', async () => {
    const { user, router } = setup();
    expect(await screen.findAllByTestId('expense-document-row')).toHaveLength(2);
    const totals = await screen.findByTestId('expenses-totals');
    expect(totals).toHaveTextContent(/900\.00.*to pay.*1,170\.00.*spent in/);
    await user.click(screen.getByRole('tab', { name: 'To pay' }));
    await waitFor(() => expect(screen.getAllByTestId('expense-document-row')).toHaveLength(1));
    expect(screen.getByTestId('expense-document-row')).toHaveAttribute('data-source', 'bill');
    expect(locationOf(router)).toContain('state=to-pay');
    await user.click(screen.getByRole('tab', { name: 'Paid' }));
    await waitFor(() => expect(screen.getByTestId('expense-document-row')).toHaveAttribute('data-source', 'expense'));
  });

  it('sends the words, the supplier and the category to both lists and to the totals', async () => {
    const { last } = setup({ path: `/expenses?view=documents&q=feed&vendorId=${V1}&categoryId=${CAT}` });
    await screen.findAllByTestId('expense-document-row');
    for (const list of ['/v1/bills', '/v1/expenses']) expect(last(list)).toMatchObject({ q: 'feed', vendorId: V1, categoryId: CAT });
    await waitFor(() => expect(last('/v1/summaries/payables')).toEqual({ vendorId: V1, categoryId: CAT }));
    expect(last('/v1/summaries/expenses')).toEqual({ vendorId: V1, categoryId: CAT });
    expect(screen.getByDisplayValue('feed')).toBeInTheDocument();
  });

  it('opens a budget line on what was spent on it, with its currency to clear', async () => {
    const { last, stub } = setup({ path: `/expenses?view=receipts&categoryId=${CAT}&currency=ILS&from=2026-12-01&to=2026-12-31` });
    await screen.findAllByTestId('expense-document-row');
    expect(last('/v1/expenses')).toMatchObject({ categoryId: CAT, currency: 'ILS', from: '2026-12-01', to: '2026-12-31' });
    expect(screen.getByRole('tab', { name: 'Paid' })).toHaveAttribute('aria-selected', 'true');
    expect(stub.calls.some((c) => c.url.pathname === '/v1/bills' && c.url.searchParams.has('categoryId'))).toBe(false);
  });

  it('ends All and Paid with Without receipt, whose drawer puts an expense back to Needs receipt', async () => {
    const bucket = { currencies: [{ currency: 'ILS', totalMinor: '117000', total: '1170.00', count: 1, categories: [{ categoryId: null, totalMinor: '117000', count: 1, share: 100 }] }], items: [expense], nextCursor: null };
    const { user, router, stub } = setup({ routes: { 'GET /v1/expenses/without-receipt': () => ok(bucket), 'POST /v1/expenses/needs-receipt/unwaive': () => ok({ unwaived: [X1] }) } });
    await user.click(await screen.findByTestId('bucket-row-expense'));
    expect(locationOf(router)).toContain('withoutReceipt');
    await user.click(await within(await screen.findByRole('dialog', { name: 'Without receipt' })).findByRole('button', { name: /Needs (a )?receipt/ }));
    await waitFor(() => expect(stub.calls.some((c) => c.url.pathname === '/v1/expenses/needs-receipt/unwaive')).toBe(true));
  });

  it('leaves Without receipt out of To pay and of a list narrowed to a supplier', async () => {
    const routes = { 'GET /v1/expenses/without-receipt': () => ok({ currencies: [{ currency: 'ILS', totalMinor: '117000', total: '1170.00', count: 1, categories: [] }], items: [], nextCursor: null }) };
    const { user } = setup({ routes });
    expect(await screen.findByTestId('bucket-row-expense')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'To pay' }));
    await waitFor(() => expect(screen.queryByTestId('bucket-row-expense')).toBeNull());
    const { last } = setup({ path: `/expenses?view=documents&vendorId=${V1}`, routes });
    await waitFor(() => expect(last('/v1/expenses')).toMatchObject({ vendorId: V1 }));
    expect(screen.queryByTestId('bucket-row-expense')).toBeNull();
  });

  it('shows a project’s expenses without the bills, which have no project', async () => {
    const { last } = setup({ path: `/expenses?view=documents&projectId=${P1}` });
    const rows = await screen.findAllByTestId('expense-document-row');
    expect(rows).toHaveLength(1);
    expect(last('/v1/expenses')).toMatchObject({ projectId: P1 });
    expect(await screen.findByTestId('expenses-totals')).not.toHaveTextContent('to pay');
  });

  describe('what the old list showed (MUT-2595)', () => {
    const full = { ...expense, categoryId: CAT, madeIn: 'MALAFAT', postedBy: { billId: B1 }, createdBy: { name: 'Levy' }, createdByUserId: 'someone-else', firstReceipt: { id: 'r1', kind: 'TAX_INVOICE_RECEIPT' } };

    it('has Category and Client, the thumbnail and the marks of a row', async () => {
      setup({ p: { ...firmProfile(), closedThroughMonth: '2026-12' }, routes: { 'GET /v1/bills': () => ok(page([])), 'GET /v1/expenses': () => ok(page([full])) } });
      const row = await screen.findByTestId('expense-document-row');
      await waitFor(() => expect(within(row).getByTestId('expense-document-category')).toHaveTextContent('Fuel'));
      expect(within(row).getByTestId('expense-document-client')).toHaveTextContent('—');
      for (const id of ['expense-thumb', 'office-wrote-mark', 'made-in-malafat', 'expense-from-bill', 'expense-month-closed']) expect(within(row).getByTestId(id)).toBeInTheDocument();
    });

    it('offers the ways to log on an empty list', async () => {
      const { user, router } = setup({ routes: { 'GET /v1/bills': () => ok(page([])), 'GET /v1/expenses': () => ok(page([])) } });
      await user.click(await screen.findByRole('button', { name: /Type it/ }));
      await waitFor(() => expect(locationOf(router)).toContain('newExpense'));
    });

    it('starts the list at the saved expense, on Paid, and shows the newest again', async () => {
      const { user, router, last } = setup({ path: `/expenses?view=documents&state=paid&anchor=${X1}` });
      await screen.findByTestId('expense-document-row');
      expect(last('/v1/expenses')).toMatchObject({ anchor: X1 });
      await user.click(screen.getByRole('button', { name: /latest/i }));
      await waitFor(() => expect(locationOf(router)).not.toContain('anchor'));
    });
  });

  describe('the allocation number warnings (MUT-557, MUT-574)', () => {
    const check = (status: string, fields: string[] = []) => ({ status, reason: null, fields, checkedAt: '2026-12-15T09:00:00.000Z' });
    const list = (...rows: Record<string, unknown>[]) => ({ 'GET /v1/bills': () => ok(page([])), 'GET /v1/expenses': () => ok(page(rows.map((over, i) => ({ ...expense, id: X1.replace(/^a1/, `a${i + 1}`), ...over })))) });
    const rowOf = async (supplier: string) => (await screen.findAllByTestId('expense-document-row')).find((r) => r.textContent?.includes(supplier))!;
    const both = { vendor: 'Both', allocationNumberMissing: true, allocationCheck: check('mismatch', ['amount', 'vat']) };
    const at = (country: string, capabilities: string[]) => ({ ...firmProfile(), jurisdiction: { country, confirmed: true, capabilities } }) as unknown as ReturnType<typeof firmProfile>;

    it('marks a flagged expense and a kept check with a problem beside the state, never instead of it', async () => {
      setup({ routes: list(both, { vendor: 'Unread', allocationCheck: check('couldnt_check') }, { vendor: 'Fine', allocationNumberMissing: false, allocationCheck: check('checked') }, { vendor: 'Never', allocationCheck: null }) });
      const row = await rowOf('Both');
      const missing = within(row).getByTestId('expense-allocation-missing');
      expect(missing).toHaveTextContent('No allocation number');
      expect(missing).toHaveAttribute('title', 'No allocation number. You may not be able to claim back the VAT without it.');
      expect(within(row).getByTestId('expense-allocation-check')).toHaveTextContent("Doesn't match: Amount, VAT");
      expect(missing.closest('.hp-xdoc-statecell')).toHaveTextContent(/^Paid.*No allocation number.*Doesn't match/);
      expect(within(await rowOf('Unread')).getByTestId('expense-allocation-check')).toHaveTextContent("Couldn't check");
      for (const supplier of ['Fine', 'Never']) {
        expect(within(await rowOf(supplier)).queryByTestId('expense-allocation-missing')).toBeNull();
        expect(within(await rowOf(supplier)).queryByTestId('expense-allocation-check')).toBeNull();
      }
    });

    it('says them in Arabic', async () => {
      localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
      setup({ routes: list(both) });
      const row = await rowOf('Both');
      expect(within(row).getByTestId('expense-allocation-missing')).toHaveTextContent('بلا رقم تخصيص');
      expect(within(row).getByTestId('expense-allocation-check')).toHaveTextContent(/لا يطابق: .+، /);
    });

    it('shows them to a business in Israel and never to one whose country has no allocation numbers', async () => {
      const israel = setup({ p: at('IL', ['CLEARANCE']), routes: list(both) });
      expect(within(await rowOf('Both')).getByTestId('expense-allocation-check')).toBeInTheDocument();
      israel.unmount();
      setup({ p: at('JO', []), routes: list(both) });
      const row = await rowOf('Both');
      expect(within(row).queryByTestId('expense-allocation-missing')).toBeNull();
      expect(within(row).queryByTestId('expense-allocation-check')).toBeNull();
    });
  });

  it('opens the allocation number check from the + menu’s address', async () => {
    setup({ path: '/expenses?allocationCheck=true' });
    expect(await screen.findByRole('dialog', { name: /allocation number/i })).toBeInTheDocument();
  });

  it('opens a project’s Record expense with the project chosen', async () => {
    setup({ path: `/expenses?newExpense=true&forProject=${P1}` });
    const form = await screen.findByRole('dialog');
    expect(await within(form).findByDisplayValue('Lease dispute')).toBeInTheDocument();
  });

  it('offers to move an expense only where there is another business to take it', async () => {
    const path = `/expenses?view=documents&expense=${X1}`;
    const routes = { [`GET /v1/expenses/${X1}`]: () => ok({ ...expense, receipts: [] }) };
    const alone = setup({ path, routes });
    await screen.findByRole('dialog');
    await screen.findByDisplayValue('Paid Supplier');
    expect(screen.queryByRole('button', { name: /move/i })).toBeNull();
    alone.unmount();
    const owner = { ...firmProfile(), owned: true, writerOfRecord: null };
    setup({ path, routes, p: owner, others: [profile({ id: ORG_B, name: 'Second', owned: true, type: 'BUSINESS' })] });
    expect(await screen.findByRole('button', { name: /move/i })).toBeInTheDocument();
  });

  it('is empty with a way to add, and shows a failed read', async () => {
    const none = { 'GET /v1/bills': () => ok(page([])), 'GET /v1/expenses': () => ok(page([])) };
    const empty = setup({ routes: none });
    expect(await screen.findByText('No expenses yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Type it/ })).toBeInTheDocument();
    empty.unmount();
    setup({ routes: { 'GET /v1/expenses': () => fail(500, 'INTERNAL') } });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it('has nothing to add for a reader', async () => {
    setup({ p: { ...firmProfile('read'), access: { payments: 'read', expenses: 'read', capture: 'read', bills: 'read' } } });
    await screen.findAllByTestId('expense-document-row');
    expect(screen.queryByTestId('expense-add')).toBeNull();
  });

  it('is today’s Expenses with the switch off, and for a submitter', async () => {
    const off = setup({ features: ['business_terms'] });
    await screen.findAllByTestId('expense-document-row');
    expect(screen.queryByPlaceholderText('Search expenses')).toBeNull();
    expect(off.stub.calls.some((c) => c.url.pathname === '/v1/summaries/payables')).toBe(false);
    off.unmount();
    setup({ p: { ...firmProfile('none'), role: 'SUBMITTER' } });
    await screen.findByRole('heading', { name: 'Expenses' });
    expect(screen.queryByPlaceholderText('Search expenses')).toBeNull();
  });
  describe('late bills (MUT-2595)', () => {
    const late = bill({ id: B1, vendor: 'Gulf Feed', overdue: true, daysOverdue: 10 } as never);
    const payables = (overdue: string) => ({ 'GET /v1/summaries/payables': () => ok({ asOf: '2026-12-15', currencies: [{ currency: 'ILS', outstanding: '900.00', overdue, openBills: 1, overdueBills: 1, aging: {} }] }) });

    it('says how late a bill is', async () => {
      setup({ routes: { 'GET /v1/bills': () => ok(page([late])) } });
      expect((await screen.findAllByTestId('expense-document-overdue'))[0]).toHaveTextContent('10 days late');
    });

    it('keeps only late bills, asks the server, and the totals follow', async () => {
      const { user, router, last, stub } = setup({ routes: { 'GET /v1/bills': () => ok(page([late])), ...payables('250.00') } });
      await screen.findAllByTestId('expense-document-row');
      const before = stub.calls.filter((c) => c.url.pathname === '/v1/expenses').length;
      await user.click(screen.getByTestId('expenses-filter-late'));
      await waitFor(() => expect(locationOf(router)).toContain('late='));
      await waitFor(() => expect(last('/v1/bills')).toMatchObject({ status: 'OPEN', overdue: 'true' }));
      await waitFor(() => expect(screen.getAllByTestId('expense-document-row')).toHaveLength(1));
      await waitFor(() => expect(screen.getByTestId('expenses-totals')).toHaveTextContent(/250\.00.*to pay/));
      expect(screen.getByTestId('expenses-totals')).not.toHaveTextContent('spent');
      expect(stub.calls.filter((c) => c.url.pathname === '/v1/expenses').length).toBe(before);
      await user.click(screen.getByRole('tab', { name: 'Paid' }));
      await waitFor(() => expect(locationOf(router)).not.toContain('late='));
      expect(screen.queryByTestId('expenses-filter-late')).toBeNull();
    });

    it('says Nothing late when there is none', async () => {
      setup({ path: '/expenses?view=documents&late=true', routes: { 'GET /v1/bills': () => ok(page([])), ...payables('0.00') } });
      expect(await screen.findByText('Nothing late')).toBeInTheDocument();
      expect(screen.queryByTestId('expenses-totals')).toBeNull();
      expect(screen.getByTestId('expenses-filter-late')).toHaveAttribute('aria-pressed', 'true');
    });

    it('opens an old late-bills link on the late ones', async () => {
      const { last } = setup({ path: '/expenses?view=bills&status=overdue' });
      await screen.findAllByTestId('expense-document-row');
      expect(last('/v1/bills')).toMatchObject({ overdue: 'true' });
    });
  });

});
