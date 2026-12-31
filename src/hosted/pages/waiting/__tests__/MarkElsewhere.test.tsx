import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ORG_A, ok, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { HOME, portal } from '../../__tests__/businessHomeHarness';
import { clearOpened } from '../nextOffer';
import { group, item, waiting } from './waitingFixture';

/** MUT-2767: what is marked in Waiting for you, as Home, Expenses and Income then show it. One server keeps the marks. */
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const papers = [1, 2, 3].map((n) => item('needs_receipt', ID(n), { action: 'ATTACH', opens: { kind: 'EXPENSE', id: ID(n) }, party: `Shop ${n}`, amountMinor: '1000', currency: 'ILS', at: '2026-12-01T00:00:00.000Z' }));
const payments = [4, 5, 6].map((n) => item('to_issue', ID(n), { action: 'INVOICE', opens: { kind: 'DUE_ENTRY', id: ID(n), params: { entry: 'received' } }, party: `Client ${n}`, amountMinor: '50000', currency: 'ILS', at: '2026-12-01T00:00:00.000Z' }));
const expense = (id: string) => ({
  id, occurredOn: '2026-12-01', amount: '10.00', currency: 'ILS', title: `Shop ${Number(id.slice(-4))}`, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, madeIn: null,
  vat: null, firstReceipt: null, version: 1, createdAt: '', updatedAt: '', paidWith: null, receiptWaived: true,
});
const payment = (id: string) => ({ id, number: `PAY-${Number(id.slice(-4))}`, date: '2026-12-01', amount: '500.00', currency: 'ILS', customerId: null });

beforeEach(() => {
  clearOpened();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

function world() {
  const marked = new Set<string>();
  const set = (ids: string[], on: boolean) => ids.forEach((id) => (on ? marked.add(id) : marked.delete(id)));
  const live = (rows: typeof papers) => rows.filter((row) => !marked.has(row.opens.id));
  const section = (source: string, rows: typeof papers) => () => ok({ source, count: live(rows).length, items: live(rows), older: { before: '2025-12-24', count: 0, items: [] }, notForInvoiceAllowed: source === 'to_issue' ? true : null });
  const bucket = (rows: unknown[], minor: number) => ok({ currencies: rows.length ? [{ currency: 'ILS', totalMinor: String(minor * rows.length), total: ((minor * rows.length) / 100).toFixed(2), count: rows.length, categories: [] }] : [], items: rows, nextCursor: null });
  const idsOf = (request: Parameters<Handler>[0]) => request.body as { ids: string[]; items: Array<{ id: string }>; value: boolean };
  return portal({
    features: ['business_home', 'issue_first', 'review_inbox', 'portal_nav', 'business_terms'],
    routes: {
      'GET /v1/waiting': () => ok(waiting([group('to_issue', 'DOCUMENTS', live(payments)), group('needs_receipt', 'DOCUMENTS', live(papers))].filter((g) => g.items.length > 0))),
      'GET /v1/waiting/needs_receipt': section('needs_receipt', papers),
      'GET /v1/waiting/to_issue': section('to_issue', payments),
      'GET /v1/bank-statements/reads': () => ok({ items: [] }),
      'GET /v1/expenses/needs-receipt': () => ok({ groups: [], needsInvoice: null, nextCursor: null, counts: { receipts: live(papers).length, invoices: 0, byCurrency: [{ currency: 'ILS', count: live(papers).length }] } }),
      'GET /v1/documents-due/count': () => ok({ total: live(payments).length }),
      'GET /v1/income/amounts': () => ok({ items: [], nextCursor: null, rowTotals: [] }),
      'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
      'GET /v1/expenses/without-receipt': () => bucket(papers.filter((row) => marked.has(row.opens.id)).map((row) => expense(row.opens.id)), 1000),
      'GET /v1/income/without-document': () => bucket(payments.filter((row) => marked.has(row.opens.id)).map((row) => payment(row.opens.id)), 50000),
      'POST /v1/expenses/needs-receipt/waive': (r) => (set(idsOf(r).ids, true), ok({ ids: idsOf(r).ids })),
      'POST /v1/expenses/needs-receipt/unwaive': (r) => (set(idsOf(r).ids, false), ok({ ids: idsOf(r).ids })),
      'POST /v1/documents-due/not-for-invoice': (r) => (set(idsOf(r).items.map((i) => i.id), idsOf(r).value), ok({ changed: idsOf(r).items.length })),
    },
  });
}
type World = ReturnType<typeof world>;
const go = (w: World, path: string) => act(async () => void w.history.push(path));
const homeLine = async (name: RegExp) => within(await screen.findByRole('region', { name: 'Needs you' })).findByRole('link', { name });
const tick = async (w: World, source: string, names: string[]) => {
  await go(w, `/p/${ORG_A}/waiting?section=${source}`);
  for (const name of names) await w.user.click(await screen.findByRole('checkbox', { name: `Select ${name}` }));
};

it('Home’s numbers follow both marks and their Undo', async () => {
  const w = world();
  expect(await homeLine(/Needs receipt/)).toHaveTextContent('3');
  expect(await homeLine(/To issue/)).toHaveTextContent('3');

  await tick(w, 'needs_receipt', ['Shop 1', 'Shop 2']);
  await w.user.click(screen.getByRole('button', { name: 'Without receipt' }));
  await waitFor(() => expect(screen.queryByText('Shop 1')).toBeNull());
  await go(w, HOME);
  await waitFor(async () => expect(await homeLine(/Needs receipt/)).toHaveTextContent('1'));

  await tick(w, 'to_issue', ['Client 4']);
  await w.user.click(screen.getByRole('button', { name: 'Not for invoice' }));
  await w.user.click(await screen.findByRole('button', { name: 'Mark 1' }));
  await waitFor(() => expect(screen.queryByText('Client 4')).toBeNull());
  await w.user.click(screen.getAllByRole('button', { name: 'Undo' }).at(-1)!);
  await screen.findByText('Client 4');
  await go(w, HOME);
  await waitFor(async () => expect(await homeLine(/To issue/)).toHaveTextContent('3'));
}, 20_000);

it('an expense marked here is in Expenses’ Without receipt, and is put back from there', async () => {
  const w = world();
  await tick(w, 'needs_receipt', ['Shop 1', 'Shop 2']);
  await w.user.click(screen.getByRole('button', { name: 'Without receipt' }));
  await waitFor(() => expect(screen.queryByText('Shop 1')).toBeNull());
  await go(w, `/p/${ORG_A}/expenses`);
  await w.user.click(await screen.findByTestId('bucket-row-expense'));
  const drawer = await screen.findByRole('dialog', { name: 'Without receipt' });
  expect(within(drawer).getByText(/Shop 1/)).toBeInTheDocument();
  await w.user.click(within(drawer).getAllByRole('button', { name: /Needs (a )?receipt/ })[0]!);
  await waitFor(() => expect(w.api.count('POST /v1/expenses/needs-receipt/unwaive')).toBe(1));
  await go(w, `/p/${ORG_A}/waiting?section=needs_receipt`);
  expect(await screen.findByText('Shop 1')).toBeInTheDocument();
  expect(screen.queryByText('Shop 2')).toBeNull();
}, 20_000);

it('a payment marked here is in Income’s Without document, and is put back from there', async () => {
  const w = world();
  await tick(w, 'to_issue', ['Client 4']);
  await w.user.click(screen.getByRole('button', { name: 'Not for invoice' }));
  await w.user.click(await screen.findByRole('button', { name: 'Mark 1' }));
  await waitFor(() => expect(screen.queryByText('Client 4')).toBeNull());
  await go(w, `/p/${ORG_A}/owed`);
  await w.user.click(await screen.findByTestId('bucket-row-income'));
  const row = await screen.findByTestId(`bucket-income-${ID(4)}`);
  await w.user.click(within(row).getByTestId('bucket-needs-document'));
  await waitFor(() => expect(w.api.count('POST /v1/documents-due/not-for-invoice')).toBe(2));
  await go(w, `/p/${ORG_A}/waiting?section=to_issue`);
  expect(await screen.findByText('Client 4')).toBeInTheDocument();
}, 20_000);
