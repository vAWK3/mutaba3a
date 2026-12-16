import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { todayInZone } from '../../../format/dates';

vi.mock('../../../components/PdfPages', () => ({ PdfPages: () => <div data-testid="pdf-pages" /> }));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2030 (layout C, flag business_terms): Income is a list of the documents that stand for an amount, a state word each. */
const BUSINESS = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', business: true, isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } } as never);
const account = (features: string[], p = BUSINESS) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', ...features] } }))(me([p]));

const doc = (n: number, o: Record<string, unknown> = {}) => ({
  id: `9c000000-0000-4000-8000-${String(n).padStart(12, '0')}`, docType: 'TAX_INVOICE', number: n, displayNumber: `014${n}`, documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'ILS',
  customer: { name: `Client ${n}` }, lines: [], gross: '1170.00', subtotal: '1000.00', vat: '170.00', net: '1000.00', discount: '0.00', receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true,
  settled: '0.00', settlement: 'OPEN', outstanding: '1170.00', dueDate: '2099-01-01', overdue: false, delivery: { state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null }, paidBy: [], ...o,
});

function setup(features: string[], list: Handler, path = `/p/${ORG_A}/owed`, p = BUSINESS, extra: Record<string, Handler> = {}) {
  const stub = stubApi({
    'GET /v1/me': () => ok(account(features, p)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [], canIssue: true }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', version: 1 }),
    'GET /v1/issued-documents': list,
    'GET /v1/documents-due': () => ok({ view: 'to-issue', groups: [], counts: { total: 0, byKind: {} } }),
    'GET /v1/income/without-document': () => ok({ currencies: [], items: [], nextCursor: null }),
    ...extra,
  });
  return { stub, ...renderPortal(path) };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('Income on layout C (MUT-2030)', () => {
  it('opens on To collect from the old Owed address, asking the server for billing documents that are not paid', async () => {
    const { stub } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }));
    const rows = await screen.findAllByTestId('income-document-row');
    expect(rows).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'To collect' })).toHaveAttribute('aria-selected', 'true');
    const call = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!;
    expect(call.url.searchParams.get('billing')).toBe('true');
    expect(call.url.searchParams.get('state')).toBe('unpaid');
    expect(within(rows[0]!).getByTestId('income-document-state')).toHaveTextContent('To collect');
    expect(rows[0]).toHaveTextContent('Tax invoice 0141');
    expect(screen.queryByRole('tab', { name: 'Received' })).toBeNull();
  });

  it('opens the old Received address on Collected, and a bare Documents on All with no state asked', async () => {
    const received = setup(['business_terms'], () => ok({ items: [doc(1, { settlement: 'PAID', outstanding: '0.00', paidBy: [{ id: 'r1', docType: 'RECEIPT', number: 93, displayNumber: '0093' }] })], nextCursor: null }), `/p/${ORG_A}/owed?view=received`);
    const row = (await screen.findAllByTestId('income-document-row'))[0]!;
    expect(within(row).getByTestId('income-document-state')).toHaveTextContent('Collected');
    expect(within(row).getByTestId('income-document-paidby')).toHaveTextContent('Receipt 0093');
    expect(received.stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!.url.searchParams.get('state')).toBe('paid');
  });

  it('shows All without a state filter', async () => {
    const { stub } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed?view=documents`);
    await screen.findAllByTestId('income-document-row');
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect(stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!.url.searchParams.get('state')).toBeNull();
  });

  it('shows the Overdue chip instead of the word, and Due on the due date, never both', async () => {
    // the page's today is the profile's (Asia/Jerusalem), not UTC: the two differ around midnight
    const today = todayInZone(BUSINESS.timezone);
    setup(['business_terms'], () => ok({ items: [doc(1, { overdue: true, dueDate: '2020-01-01' }), doc(2, { dueDate: today })], nextCursor: null }));
    const rows = await screen.findAllByTestId('income-document-row');
    expect(within(rows[0]!).getByTestId('income-document-overdue')).toHaveTextContent('Overdue');
    expect(within(rows[0]!).queryByTestId('income-document-state')).toBeNull();
    expect(within(rows[1]!).getByTestId('income-document-due')).toHaveTextContent('Due');
    expect(within(rows[1]!).queryByTestId('income-document-state')).toBeNull();
  });

  it('shows what is left of a partly collected document', async () => {
    setup(['business_terms'], () => ok({ items: [doc(1, { settlement: 'PARTLY_PAID', outstanding: '500.00', settled: '670.00' })], nextCursor: null }));
    const row = (await screen.findAllByTestId('income-document-row'))[0]!;
    expect(within(row).getByTestId('income-document-state')).toHaveTextContent('Partly collected');
    expect(row).toHaveTextContent(/500\.00.*left · of.*1,170\.00/);
  });

  it('changes the segment in the URL and sends money_list_viewed with the closed state', async () => {
    const { router, user } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }));
    await screen.findAllByTestId('income-document-row');
    expect(trackPortal).toHaveBeenCalledWith('money_list_viewed', { page: 'income', state: 'to_collect' });
    await user.click(screen.getByRole('tab', { name: 'Collected' }));
    await waitFor(() => expect(locationOf(router)).toContain('state=collected'));
    expect(trackPortal).toHaveBeenCalledWith('money_list_viewed', { page: 'income', state: 'collected' });
  });

  it('shows the To issue and Without document bucket rows on All only, and sends money_bucket_opened', async () => {
    const dueItem = { kind: 'owed', entry: { kind: 'owed', id: 'o1', number: 'CHG-1' }, customerId: null, amount: '300.00', currency: 'ILS', date: '2026-11-01', issuable: true, action: 'ISSUE', reason: 'NONE', appliesToDocumentId: null, shareOf: null };
    const { user, router } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed?view=documents`, BUSINESS, {
      'GET /v1/documents-due': () => ok({ view: 'to-issue', groups: [{ customerId: null, items: [dueItem] }], counts: { total: 1, byKind: {} } }),
    });
    const bucket = await screen.findByTestId('bucket-row-income');
    expect(bucket).toHaveTextContent('To issue');
    await user.click(bucket);
    expect(trackPortal).toHaveBeenCalledWith('money_bucket_opened', { page: 'income', bucket: 'to_issue' });
    await waitFor(() => expect(locationOf(router)).toContain('view=to-issue'));
  });

  it('has no bucket rows on To collect', async () => {
    const dueItem = { kind: 'owed', entry: { kind: 'owed', id: 'o1', number: 'CHG-1' }, customerId: null, amount: '300.00', currency: 'ILS', date: '2026-11-01', issuable: true, action: 'ISSUE', reason: 'NONE', appliesToDocumentId: null, shareOf: null };
    setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed?view=documents&state=to-collect`, BUSINESS, {
      'GET /v1/documents-due': () => ok({ view: 'to-issue', groups: [{ customerId: null, items: [dueItem] }], counts: { total: 1, byKind: {} } }),
    });
    await screen.findAllByTestId('income-document-row');
    expect(screen.queryByTestId('bucket-row-income')).toBeNull();
  });

  it('shows the empty words', async () => {
    setup(['business_terms'], () => ok({ items: [], nextCursor: null }));
    expect(await screen.findByText('Nothing to collect')).toBeInTheDocument();
  });

  it('leaves a personal profile and a profile without the flag on today\'s Income', async () => {
    const off = setup([], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed?view=documents`);
    expect(await screen.findByTestId('issued-chip-unpaid')).toBeInTheDocument();
    expect(screen.queryByTestId('income-document-row')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Owed' })).toBeInTheDocument();
    void off;
  });

  it('lists the client\'s income as documents with a state word on the client page, the client fixed', async () => {
    const C1 = 'c1111111-1111-4111-8111-111111111111';
    const { stub } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/clients/${C1}?tab=documents`, BUSINESS, {
      [`GET /v1/customers/${C1}`]: () => ok({ id: C1, name: 'Al-Quds Bakery', kind: 'PERSON', email: null, phone: null, notes: null, version: 1, clientBook: null, createdBy: null, updatedAt: '2026-12-01T00:00:00Z' }),
      'GET /v1/documents': () => ok({ items: [], nextCursor: null }),
    });
    const rows = await screen.findAllByTestId('income-document-row');
    expect(within(rows[0]!).getByTestId('income-document-state')).toHaveTextContent('To collect');
    const call = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!;
    expect(call.url.searchParams.get('customerId')).toBe(C1);
    expect(call.url.searchParams.get('billing')).toBe('true');
    expect(screen.queryByTestId('bucket-row-income')).toBeNull();
  });
});
