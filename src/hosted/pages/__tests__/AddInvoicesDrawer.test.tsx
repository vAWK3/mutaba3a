import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { invoiceItem } from '../../data/__tests__/invoiceInbox.fixtures';
import { stubXhrViaFetch } from '../../__tests__/xhr';
import { resetQuickEntry, startQuickEntry } from '../../analytics/quickEntryAnalytics';
import { C1, CUSTOMERS, page, receivable } from './fixtures';

/** MUT-1941: ✦ › Invoice. The Add invoices drawer (`?addInvoices=1`) hosts the upload list, then hands the batch to the review. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<object>()), trackPortal }));

const OPEN = `/p/${ORG_A}/expenses?addInvoices=1`;
const read = (id: string, filename: string) => invoiceItem({ id, filename, reading: 'done' });
const READ = [read('up-1', '3381.pdf'), read('up-2', '3382.pdf')];

const approved = (id: string) => ({ id, status: 'approved', reason: null, outcome: { action: 'add', receivableId: `rcv-${id}` }, entry: { kind: 'OWED', id: `rcv-${id}` }, differenceMinor: null, outstandingMinor: null });

function world(features: string[] = ['invoice_inbox'], approve: Handler = ({ body }) => ok({ results: (body as { items: { id: string }[] }).items.map((i) => approved(i.id)), approved: 1 })) {
  let completed = false;
  const person = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } })]);
  person.user.features = features;
  return stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
    'GET /v1/income-invoices/counts': () => ok({ toReview: completed ? 2 : 0, reading: 0 }),
    'GET /v1/income-invoices': () => ok({ items: completed ? READ : [], nextCursor: null, dailyGroups: [] }),
    'POST /v1/income-invoices/uploads': () =>
      ok(
        {
          items: READ.map((item) => ({
            invoice: { ...item, status: 'PENDING_UPLOAD', reading: null },
            upload: { url: `https://storage.googleapis.com/qa-bucket/u/${item.id}`, method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2099-01-01T00:00:00Z' },
          })),
        },
        201,
      ),
    ...Object.fromEntries(READ.map((item) => [`PUT /qa-bucket/u/${item.id}`, () => new Response(null, { status: 200 })])),
    'POST /v1/income-invoices/uploads/complete': () => {
      completed = true;
      return ok({ results: READ.map((item) => ({ id: item.id, status: 'ready', reason: null, duplicateOf: null, invoice: { ...item, reading: 'pending' } })) });
    },
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    ...Object.fromEntries(READ.map((item) => [`GET /v1/income-invoices/${item.id}`, () => ok(item)])),
    ...Object.fromEntries(READ.map((item) => [`GET /v1/income-invoices/${item.id}/file`, () => ok({ url: `https://storage.googleapis.com/qa-bucket/${item.id}`, expiresAt: '2099-01-01T00:00:00Z' })])),
    'GET /v1/receivables/rcv-1': () => ok(receivable('rcv-1', C1, 'p', '1180.00', 'OPEN')),
    'POST /v1/income-invoices/approve': approve,
  });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
  resetQuickEntry();
});
afterEach(() => vi.unstubAllGlobals());

/** What `quick_entry_completed` sent (the page sends other events too). */
const completed = () => trackPortal.mock.calls.filter((call) => (call as unknown[])[0] === 'quick_entry_completed').map((call) => (call as unknown[])[1]);

const files = () => [new File(['%PDF'], '3381.pdf', { type: 'application/pdf' }), new File(['%PDF'], '3382.pdf', { type: 'application/pdf' })];

describe('the Add invoices drawer (MUT-1941)', () => {
  it('opens over the page it was opened on, with the Invoices page\'s drop strip', async () => {
    world();
    const { router } = renderPortal(OPEN);
    const drawer = await screen.findByRole('dialog', { name: 'Invoice' });
    expect(within(drawer).getByTestId('invoice-drop')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Review' })).toBeDisabled();
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/expenses`);
  });

  it('opens nothing where the invoice inbox is off for the person', async () => {
    world([]);
    renderPortal(OPEN);
    await screen.findByRole('heading', { name: 'Expenses' });
    expect(screen.queryByRole('dialog', { name: 'Invoice' })).toBeNull();
  });

  it('drops two files, Review walks them one at a time, and Approve and next records both, then closes', async () => {
    stubXhrViaFetch();
    const api = world();
    startQuickEntry('invoice');
    const { user, router } = renderPortal(OPEN);
    const drawer = await screen.findByRole('dialog', { name: 'Invoice' });
    await user.upload(within(drawer).getByTestId('invoice-input'), files());
    const review = within(drawer).getByRole('button', { name: 'Review' });
    await waitFor(() => expect(review).toBeEnabled());
    await user.click(review);

    const first = await screen.findByRole('dialog', { name: 'Invoice issued elsewhere' });
    expect(within(first).getByText('1 of 2')).toBeInTheDocument();
    await user.click(await within(first).findByRole('button', { name: 'Approve and next' }));
    await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Invoice issued elsewhere' })).getByText('2 of 2')).toBeInTheDocument());
    await user.click(await within(screen.getByRole('dialog', { name: 'Invoice issued elsewhere' })).findByRole('button', { name: 'Approve and next' }));

    await waitFor(() => expect(screen.queryByRole('dialog'), screen.queryAllByRole('dialog').map((d) => d.getAttribute('aria-label') ?? d.textContent?.slice(0, 80)).join(' | ')).toBeNull());
    expect(api.calls.filter((c) => c.url.pathname === '/v1/income-invoices/approve')).toHaveLength(2);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses`));
    await waitFor(() => expect(completed()).toEqual([{ item: 'invoice', outcome: 'saved' }]));
  });

  it('closing the review leaves the rest in To review, and the entry ends cancelled when nothing was approved', async () => {
    stubXhrViaFetch();
    const api = world();
    startQuickEntry('invoice');
    const { user } = renderPortal(OPEN);
    const drawer = await screen.findByRole('dialog', { name: 'Invoice' });
    await user.upload(within(drawer).getByTestId('invoice-input'), files());
    await waitFor(() => expect(within(drawer).getByRole('button', { name: 'Review' })).toBeEnabled());
    await user.click(within(drawer).getByRole('button', { name: 'Review' }));
    const review = await screen.findByRole('dialog', { name: 'Invoice issued elsewhere' });
    await user.click(within(review).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.count('POST /v1/income-invoices/approve')).toBe(0);
    await waitFor(() => expect(completed()).toEqual([{ item: 'invoice', outcome: 'cancelled' }]));
  });
});
