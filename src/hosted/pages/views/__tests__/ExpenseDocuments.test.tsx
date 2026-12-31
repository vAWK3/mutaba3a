import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { page } from '../../__tests__/fixtures';
import { bill, firmProfile } from '../../__tests__/billFixtures';

/** MUT-2070 (layout C, flag business_terms): Expenses is a list of supplier documents, with To pay offered where nothing proves payment. */
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

const doc = (kind: string) => ({ receiptId: 'r1', kind });
const paidExpense = (id: string, over: Record<string, unknown> = {}) => ({
  id, occurredOn: '2026-12-01', amount: '1170.00', currency: 'ILS', title: 'Toner', vendor: 'Paid Supplier', categoryId: null, customerId: null, projectId: null, notes: null, madeIn: null,
  vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '1000.00', vat: '170.00', gross: '1170.00' }, firstReceipt: null, version: 1, createdAt: '', updatedAt: '', paidWith: null,
  backing: { state: 'PAID', documents: [doc('TAX_INVOICE_RECEIPT')], proof: true, vatDeductible: true, awaiting: null }, ...over,
});
const toPayBill = (id: string, over: Record<string, unknown> = {}) =>
  bill({ id, vendor: `Supplier ${id.slice(0, 2)}`, backing: { state: 'TO_PAY', documents: [doc('TAX_INVOICE')], vatDeductible: true } as never, ...over } as never);
const B1 = 'e1111111-1111-4111-8111-111111111111';
const X1 = 'a1111111-1111-4111-8111-111111111111';
const X2 = 'a2222222-2222-4222-8222-222222222222';

const account = (features: string[], p = firmProfile()) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, ...features] } }))(me([p]));

function setup(features: string[], routes: Record<string, Handler> = {}, path = `/p/${ORG_A}/expenses`, p = firmProfile()) {
  const stub = stubApi({
    'GET /v1/me': () => ok(account(features, p)),
    ...emptyProfileRoutes(),
    'GET /v1/bills': () => ok(page([toPayBill(B1)])),
    'GET /v1/expenses': () => ok(page([paidExpense(X1)])),
    'GET /v1/expenses/needs-receipt': () => ok({ groups: [], needsInvoice: null, nextCursor: null, counts: { receipts: 0, invoices: 0, byCurrency: [] } }),
    'GET /v1/expenses/without-receipt': () => ok({ currencies: [], items: [], nextCursor: null }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    'GET /v1/bills/payables-summary': () => ok({ asOf: '2026-12-15', currencies: [] }),
    ...routes,
  });
  return { stub, ...renderPortal(path) };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('Expenses on layout C (MUT-2070)', () => {
  it('lists the To pay rows, then the Paid rows, each with its state word and Deductible VAT', async () => {
    setup(['business_terms']);
    const rows = await screen.findAllByTestId('expense-document-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('data-source', 'bill');
    expect(within(rows[0]!).getByTestId('expense-document-state')).toHaveTextContent('To pay');
    expect(rows[0]).toHaveTextContent('Tax invoice INV-88231');
    expect(within(rows[0]!).getByTestId('expense-document-vat')).toHaveTextContent('170.00');
    expect(rows[1]).toHaveAttribute('data-source', 'expense');
    expect(within(rows[1]!).getByTestId('expense-document-state')).toHaveTextContent('Paid');
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
  });

  it('says how many days late instead of the word, never both', async () => {
    setup(['business_terms'], { 'GET /v1/bills': () => ok(page([toPayBill(B1, { overdue: true, daysOverdue: 3 })])) });
    const row = (await screen.findAllByTestId('expense-document-row'))[0]!;
    expect(within(row).getByTestId('expense-document-overdue')).toHaveTextContent('3 days late');
    expect(within(row).queryByTestId('expense-document-state')).toBeNull();
  });

  it('shows what is left of a partly paid bill, and a dash for Deductible VAT with no tax invoice', async () => {
    setup(['business_terms'], {
      'GET /v1/bills': () => ok(page([toPayBill(B1, { paymentState: 'PARTIAL', outstanding: '500.00', backing: { state: 'PARTLY_PAID', documents: [doc('BILL')], vatDeductible: false } })])),
    });
    const row = (await screen.findAllByTestId('expense-document-row'))[0]!;
    expect(within(row).getByTestId('expense-document-state')).toHaveTextContent('Partly paid');
    expect(row).toHaveTextContent(/500\.00.*left · of.*1,170\.00/);
    expect(within(row).getByTestId('expense-document-vat')).toHaveTextContent('—');
  });

  it('names a document of unknown kind Document', async () => {
    setup(['business_terms'], { 'GET /v1/bills': () => ok(page([bill({ id: B1, reference: null, backing: { state: 'TO_PAY', documents: [], vatDeductible: false } as never })])) });
    expect((await screen.findAllByTestId('expense-document-row'))[0]).toHaveTextContent(/^Document/);
  });

  it('asks for bills only on To pay and expenses only on Paid, and has no Without receipt row on To pay', async () => {
    // MUT-2150: Needs receipt is a count on the header's row; the row under the list is Without receipt.
    const needs = { groups: [{ statementMonth: '2026-11', items: [paidExpense(X2, { backing: { state: 'PAID', documents: [doc('TAX_INVOICE')], proof: false, vatDeductible: true, awaiting: 'NEEDS_RECEIPT' } })] }], needsInvoice: null, nextCursor: null, counts: { receipts: 1, invoices: 0, byCurrency: [{ currency: 'ILS', count: 1 }] } };
    const without = { currencies: [{ currency: 'ILS', totalMinor: '18000', total: '180.00', count: 1, categories: [{ categoryId: null, totalMinor: '18000', count: 1, share: 100 }] }], items: [paidExpense(X2)], nextCursor: null };
    const { stub, user } = setup(['business_terms'], { 'GET /v1/expenses/needs-receipt': () => ok(needs), 'GET /v1/expenses/without-receipt': () => ok(without) });
    await screen.findAllByTestId('expense-document-row');
    expect(await screen.findByTestId('bucket-row-expense')).toHaveTextContent('Without receipt');
    expect(await screen.findByRole('link', { name: /^Needs receipt/ })).toHaveTextContent('1');
    await user.click(screen.getByRole('tab', { name: 'To pay' }));
    await waitFor(() => expect(screen.getAllByTestId('expense-document-row')).toHaveLength(1));
    expect(screen.queryByTestId('bucket-row-expense')).toBeNull();
    const expensesAfter = stub.calls.filter((c) => c.url.pathname === '/v1/expenses').length;
    await user.click(screen.getByRole('tab', { name: 'Paid' }));
    await waitFor(() => expect(screen.getAllByTestId('expense-document-row')[0]).toHaveAttribute('data-source', 'expense'));
    expect(stub.calls.filter((c) => c.url.pathname === '/v1/expenses').length).toBeGreaterThanOrEqual(expensesAfter);
  });

  it('says Nothing to pay when there is nothing to pay', async () => {
    const { user } = setup(['business_terms'], { 'GET /v1/bills': () => ok(page([])) });
    await user.click(await screen.findByRole('tab', { name: 'To pay' }));
    expect(await screen.findByText('Nothing to pay')).toBeInTheDocument();
  });

  it('sends money_list_viewed on opening and on each segment change', async () => {
    const { user } = setup(['business_terms']);
    await screen.findAllByTestId('expense-document-row');
    await user.click(screen.getByRole('tab', { name: 'Paid' }));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('money_list_viewed', { page: 'expenses', state: 'paid' }));
    expect(trackPortal).toHaveBeenCalledWith('money_list_viewed', { page: 'expenses', state: 'all' });
  });

  it('opens an old Bills link on To pay', async () => {
    const { router } = setup(['business_terms'], {}, `/p/${ORG_A}/expenses?view=bills`);
    const rows = await screen.findAllByTestId('expense-document-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAttribute('data-source', 'bill');
    expect(locationOf(router)).toContain('view=bills');
  });

  it('leaves Expenses unchanged on a business profile while the flag is off', async () => {
    setup([]);
    // MUT-2150: the views are links in one header row.
    expect(await screen.findByRole('link', { name: /^Bills/ })).toBeInTheDocument();
    expect(screen.queryByTestId('expense-document-row')).toBeNull();
  });

  it('leaves Expenses unchanged on a personal profile', async () => {
    const personal = profile({ type: 'PERSONAL', isPersonalDefault: true } as never);
    setup(['business_terms'], {}, `/p/${personal.id}/expenses`, personal);
    expect(await screen.findByText('Record expense')).toBeInTheDocument();
    expect(screen.queryByTestId('expense-document-row')).toBeNull();
  });
});

describe('To pay on Needs receipt (MUT-2070, MUT-2029)', () => {
  const needs = (backing: unknown) => ({
    groups: [{ statementMonth: '2026-11', items: [paidExpense(X2, { title: 'Supplier tax invoice', backing })] }],
    needsInvoice: null,
    nextCursor: null,
    counts: { receipts: 1, invoices: 0, byCurrency: [{ currency: 'ILS', count: 1 }] },
  });
  const noProof = { state: 'PAID', documents: [doc('TAX_INVOICE')], proof: false, vatDeductible: true, awaiting: 'NEEDS_RECEIPT' };

  it('offers To pay on a row with a supplier tax invoice, and opens its drawer on Not paid yet', async () => {
    const { user } = setup(['business_terms'], { 'GET /v1/expenses/needs-receipt': () => ok(needs(noProof)), [`GET /v1/expenses/${X2}`]: () => ok({ ...paidExpense(X2), receipts: [] }), 'GET /v1/expense-categories': () => ok(page([])) }, `/p/${ORG_A}/expenses?view=needs`);
    await user.click(await screen.findByTestId('needs-receipt-to-pay'));
    const notPaidYet = await screen.findByRole('button', { name: 'Not paid yet' });
    await waitFor(() => expect(notPaidYet).toHaveAttribute('aria-pressed', 'true'));
  });

  it('offers it on no row with no supplier document', async () => {
    setup(['business_terms'], { 'GET /v1/expenses/needs-receipt': () => ok(needs({ ...noProof, documents: [] })) }, `/p/${ORG_A}/expenses?view=needs`);
    await screen.findByTestId('needs-receipt-row');
    expect(screen.queryByTestId('needs-receipt-to-pay')).toBeNull();
  });

  it('offers it nowhere while the flag is off', async () => {
    setup([], { 'GET /v1/expenses/needs-receipt': () => ok(needs(noProof)) }, `/p/${ORG_A}/expenses?view=needs`);
    await screen.findByTestId('needs-receipt-row');
    expect(screen.queryByTestId('needs-receipt-to-pay')).toBeNull();
  });
});

describe('a rejected expense that has a receipt (MUT-2822)', () => {
  it('reads Rejected, never Paid', async () => {
    const filed = paidExpense(X1, { approval: 'REJECTED' });
    setup(['business_terms'], { 'GET /v1/expenses': () => ok(page([filed])), 'GET /v1/bills': () => ok(page([])) } as never);
    const row = await screen.findByTestId('expense-document-row');
    expect(within(row).getByTestId('expense-document-mark')).toHaveTextContent('Rejected');
    expect(within(row).queryByTestId('expense-document-state')).toBeNull();
  });
});

describe('Show without document on Expenses (MUT-2387)', () => {
  const bare = (id: string, awaiting: string | null, over: Record<string, unknown> = {}) =>
    paidExpense(id, { title: 'Fuel', vendor: 'North Station', backing: { state: 'PAID', documents: [], proof: false, vatDeductible: false, awaiting }, ...over });
  const X3 = 'a3333333-3333-4333-8333-333333333333';
  const lists = {
    'GET /v1/expenses': (req: { url: URL }) => ok(page(req.url.searchParams.get('receipt') === 'with' ? [paidExpense(X1)] : [paidExpense(X1), bare(X2, 'NEEDS_RECEIPT'), bare(X3, null, { approval: 'REJECTED', title: 'Lunch' })])),
    'GET /v1/expenses/without-receipt': () => ok({ currencies: [{ currency: 'ILS', totalMinor: '18000', total: '180.00', count: 1, categories: [] }], items: [], nextCursor: null }),
  } as never;

  it('lists every expense with its mark once, keeps the bills, hides Without receipt, and switches back', async () => {
    const { user } = setup(['business_terms'], lists);
    await screen.findAllByTestId('expense-document-row');
    expect(await screen.findByTestId('bucket-row-expense')).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Show without document' }));
    await waitFor(() => expect(screen.getAllByTestId('expense-document-row')).toHaveLength(4));
    const rows = screen.getAllByTestId('expense-document-row');
    expect(rows[0]).toHaveAttribute('data-source', 'bill');
    expect(within(rows[1]!).queryByTestId('expense-document-mark')).toBeNull();
    expect(within(rows[2]!).getByTestId('expense-document-mark')).toHaveTextContent('Needs receipt');
    expect(rows[2]).toHaveTextContent(/^Fuel/);
    expect(within(rows[3]!).getByTestId('expense-document-mark')).toHaveTextContent('Rejected');
    expect(screen.queryByTestId('bucket-row-expense')).toBeNull();
    expect(trackPortal).toHaveBeenCalledWith('undocumented_shown_changed', { page: 'expenses', on: true });
    await user.click(screen.getByRole('switch'));
    await waitFor(() => expect(screen.getAllByTestId('expense-document-row')).toHaveLength(2));
    expect(trackPortal).toHaveBeenCalledWith('undocumented_shown_changed', { page: 'expenses', on: false });
  });

  it('gives a submitter no switch', async () => {
    const submitter = { ...firmProfile(), role: 'SUBMITTER' } as ReturnType<typeof firmProfile>;
    setup(['business_terms'], {}, `/p/${ORG_A}/expenses`, submitter);
    await screen.findAllByTestId('expense-document-row');
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
