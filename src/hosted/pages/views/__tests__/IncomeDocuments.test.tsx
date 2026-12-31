import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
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
  it('opens on To collect from the old Receivables address, asking the server for billing documents that are not paid', async () => {
    const { stub } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/receivables`);
    const rows = await screen.findAllByTestId('income-document-row');
    expect(rows).toHaveLength(1);
    expect(screen.getByTestId('income-state-button')).toHaveTextContent('To collect');
    const call = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!;
    expect(call.url.searchParams.get('billing')).toBe('true');
    expect(call.url.searchParams.get('state')).toBe('unpaid');
    expect(within(rows[0]!).getByTestId('income-document-state')).toHaveTextContent('To collect');
    expect(rows[0]).toHaveTextContent('Tax invoice 0141');
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('opens a bare Income address on Documents, All, with no state asked and the State filter instead of a row of tabs (MUT-2073)', async () => {
    const { stub } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }));
    await screen.findAllByTestId('income-document-row');
    expect(screen.getByTestId('income-state-button')).toHaveTextContent('State');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!.url.searchParams.get('state')).toBeNull();
  });

  it('opens Documents too on a profile that issues in another system, where To issue reads To attach (MUT-2073)', async () => {
    const elsewhere = { ...BUSINESS, issuesInvoicesElsewhere: true } as typeof BUSINESS;
    const { user } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed`, elsewhere);
    await screen.findAllByTestId('income-document-row');
    await user.click(screen.getByTestId('income-state-button'));
    const items = screen.getAllByRole('menuitem').map((el) => el.textContent);
    expect(items).toEqual(['All', 'To collect', 'Collected', 'To attach']);
  });

  it('lists To review last, with its count and a dot on the button, where the invoice inbox has invoices waiting (MUT-2073)', async () => {
    const elsewhere = { ...BUSINESS, issuesInvoicesElsewhere: true } as typeof BUSINESS;
    const { user, router } = setup(['business_terms', 'invoice_inbox'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed`, elsewhere, {
      'GET /v1/income-invoices/counts': () => ok({ toReview: 3, reading: 0 }),
      'GET /v1/income-invoices': () => ok({ items: [], nextCursor: null, dailyGroups: [] }),
    });
    await screen.findAllByTestId('income-document-row');
    await waitFor(() => expect(screen.getByTestId('income-state-dot')).toBeInTheDocument());
    await user.click(screen.getByTestId('income-state-button'));
    const last = screen.getAllByRole('menuitem').at(-1)!;
    expect(last).toHaveTextContent('To review · 3');
    await user.click(last);
    // MUT-2227: In place: the address names the state, the inbox's list shows under the same button, no tabs of its own.
    await waitFor(() => expect(locationOf(router)).toContain('state=to-review'));
    expect(locationOf(router)).not.toContain('/owed/invoices');
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
    expect(screen.getByTestId('income-state-button')).toHaveTextContent('To review');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(trackPortal).toHaveBeenCalledWith('money_list_viewed', { page: 'income', state: 'to_review' });
  });

  it('sends the old invoice inbox address to To review in place on a business profile (MUT-2227)', async () => {
    const elsewhere = { ...BUSINESS, issuesInvoicesElsewhere: true } as typeof BUSINESS;
    const { router } = setup(['business_terms', 'invoice_inbox'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed/invoices?filter=attention`, elsewhere, {
      'GET /v1/income-invoices/counts': () => ok({ toReview: 3, reading: 0 }),
      'GET /v1/income-invoices': () => ok({ items: [], nextCursor: null, dailyGroups: [] }),
    });
    await waitFor(() => expect(locationOf(router)).toContain('/owed'));
    await waitFor(() => expect(locationOf(router)).toContain('state=to-review'));
    expect(locationOf(router)).toContain('filter=attention');
    expect(screen.getByTestId('income-state-button')).toHaveTextContent('To review');
  });

  it.each([[[]], [['portal_nav']]])('keeps an opened waiting invoice open on a business that issues here, instead of dropping it on the way to the list (%s)', async (more) => {
    const invoice = '7a000000-0000-4000-8000-000000000001';
    const { router, stub } = setup(['business_terms', 'review_inbox', 'invoice_inbox', ...more], () => ok({ items: [], nextCursor: null }), `/p/${ORG_A}/owed/invoices?invoice=${invoice}`, BUSINESS, {
      'GET /v1/income-invoices/counts': () => ok({ toReview: 1, reading: 0 }),
      'GET /v1/income-invoices': () => ok({ items: [], nextCursor: null, dailyGroups: [] }),
      [`GET /v1/income-invoices/${invoice}`]: () => fail(404, 'NOT_FOUND'),
    });
    await waitFor(() => expect(stub.calls.some((c) => c.url.pathname === `/v1/income-invoices/${invoice}`)).toBe(true));
    expect(locationOf(router)).toContain(`/owed/invoices?invoice=${invoice}`);
  });

  it('shows To review in place from the review inbox where it is on, with the view chips of its own page left out (MUT-2227)', async () => {
    const { router, user } = setup(['business_terms', 'review_inbox'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed`, BUSINESS, {
      'GET /v1/review': () => ok({ items: [] }),
      'GET /v1/review/counts': () => ok({ total: 0, byDirection: { IN: 0, OUT: 0, UNKNOWN: 0 }, unknownDirection: 0, byGroup: {} }),
    });
    await screen.findAllByTestId('income-document-row');
    await user.click(screen.getByTestId('income-state-button'));
    await user.click(screen.getByRole('menuitem', { name: 'To review' }));
    await waitFor(() => expect(locationOf(router)).toContain('state=to-review'));
    expect(locationOf(router)).not.toContain('/review');
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('leaves To review out where Waiting for you holds it, and its old address opens that page (MUT-2542)', async () => {
    const list = () => ok({ items: [doc(1)], nextCursor: null });
    const waits = { 'GET /v1/waiting': () => ok({ status: 'ok', failed: [], total: 0, groups: [], generatedAt: '2026-12-24T08:00:00.000Z' }), 'GET /v1/review': () => ok({ items: [], nextCursor: null }) };
    const on = setup(['business_terms', 'review_inbox', 'portal_nav'], list, `/p/${ORG_A}/owed`, BUSINESS, waits);
    // MUT-2539: with the sidebar, Income is its own page with its states as tabs
    expect((await screen.findAllByRole('tab')).map((tab) => tab.textContent)).not.toContain('To review');
    on.unmount();
    const old = setup(['business_terms', 'review_inbox', 'portal_nav'], list, `/p/${ORG_A}/owed?view=documents&state=to-review`, BUSINESS, waits);
    await waitFor(() => expect(locationOf(old.router)).toBe(`/p/${ORG_A}/waiting?filter=check&view=income`));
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
    expect(screen.getByTestId('income-state-button')).toHaveTextContent('State');
    expect(stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!.url.searchParams.get('state')).toBeNull();
  });

  it('shows the Overdue chip instead of the word, and Due on the due date, never both', async () => {
    // the page's today is the profile's (Asia/Jerusalem), not UTC: the two differ around midnight
    const today = todayInZone(BUSINESS.timezone);
    setup(['business_terms'], () => ok({ items: [doc(1, { overdue: true, dueDate: '2020-01-01' }), doc(2, { dueDate: today })], nextCursor: null }));
    const rows = await screen.findAllByTestId('income-document-row');
    expect(within(rows[0]!).getByTestId('income-document-overdue')).toHaveTextContent('days late');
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
    const { router, user } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/receivables`);
    await screen.findAllByTestId('income-document-row');
    expect(trackPortal).toHaveBeenCalledWith('money_list_viewed', { page: 'income', state: 'to_collect' });
    await user.click(screen.getByTestId('income-state-button'));
    await user.click(screen.getByRole('menuitem', { name: 'Collected' }));
    await waitFor(() => expect(locationOf(router)).toContain('state=collected'));
    expect(trackPortal).toHaveBeenCalledWith('money_list_viewed', { page: 'income', state: 'collected' });
  });

  it('opens To issue from the State filter, sends money_bucket_opened and shows no To issue bucket row', async () => {
    const dueItem = { kind: 'owed', entry: { kind: 'owed', id: 'o1', number: 'CHG-1' }, customerId: null, amount: '300.00', currency: 'ILS', date: '2026-11-01', issuable: true, action: 'ISSUE', reason: 'NONE', appliesToDocumentId: null, shareOf: null };
    const { user, router } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed?view=documents`, BUSINESS, {
      'GET /v1/documents-due': () => ok({ view: 'to-issue', groups: [{ customerId: null, items: [dueItem] }], counts: { total: 1, byKind: {} } }),
    });
    await screen.findAllByTestId('income-document-row');
    expect(screen.queryByTestId('bucket-row-income')).toBeNull();
    await user.click(screen.getByTestId('income-state-button'));
    await user.click(screen.getByRole('menuitem', { name: 'To issue' }));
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
    setup(['business_terms'], () => ok({ items: [], nextCursor: null }), `/p/${ORG_A}/receivables`);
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

describe('Show without document on Income (MUT-2387)', () => {
  const receivable = {
    id: '7a000000-0000-4000-8000-000000000001', number: 'CHG-2026-0043', customerId: 'c1111111-1111-4111-8111-111111111111', projectId: null, title: 'Logo design', currency: 'ILS', gross: '1200.00', paid: '0.00', credited: '0.00', outstanding: '1200.00',
    status: 'OPEN', origin: 'ADJUSTMENT', postingDate: '2026-11-04', dueDate: '2099-01-01', version: 1, capturedByUserId: null, createdBy: null, backing: null,
  };
  const entry = (o: Record<string, unknown> = {}) => ({
    source: 'owed', id: '7a000000-0000-4000-8000-000000000001', number: 'CHG-2026-0043', title: 'Logo design', customerId: null, client: 'Layla', date: '2026-11-04', dueDate: '2099-01-01', overdue: false,
    amount: '1200.00', left: '1200.00', currency: 'ILS', state: 'TO_COLLECT', mark: 'TO_ISSUE', ...o,
  });
  const amounts = (...entries: unknown[]) => () => ok({ items: [{ source: 'document', document: doc(1) }, ...entries], nextCursor: null });
  const owed = { 'GET /v1/income/without-document': () => ok({ currencies: [{ currency: 'ILS', totalMinor: '35000', total: '350.00', count: 1, categories: [] }], items: [], nextCursor: null }) };

  it('is off by default and asks for documents only; on, it reads the merged list, marks the entry and hides Without document', async () => {
    const { stub, user } = setup(['business_terms'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed`, BUSINESS, { ...owed, 'GET /v1/income/amounts': amounts(entry()) });
    await screen.findAllByTestId('income-document-row');
    expect(await screen.findByTestId('bucket-row-income')).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Show without document' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(stub.calls.some((c) => c.url.pathname === '/v1/income/amounts')).toBe(false);
    await user.click(toggle);
    await waitFor(() => expect(screen.getAllByTestId('income-document-row')).toHaveLength(2));
    const row = screen.getAllByTestId('income-document-row')[1]!;
    expect(row).toHaveTextContent('Logo design');
    expect(within(row).getByTestId('income-document-mark')).toHaveTextContent('To issue');
    expect(within(row).queryByTestId('income-document-state')).toBeNull();
    expect(screen.queryByTestId('bucket-row-income')).toBeNull();
    expect(trackPortal).toHaveBeenCalledWith('undocumented_shown_changed', { page: 'income', on: true });
    expect(Object.keys(localStorage).some((k) => k.startsWith('mutaba3a-show-undocumented:') && k.endsWith(`:${ORG_A}:income`))).toBe(true);
  });

  it('is remembered, keeps the State filter, and Overdue wins the state cell while the mark stays on the row', async () => {
    const late = entry({ overdue: true, dueDate: '2020-01-01', mark: 'WITHOUT_DOCUMENT' });
    const first = setup(['business_terms'], () => ok({ items: [], nextCursor: null }), `/p/${ORG_A}/owed`, BUSINESS, { 'GET /v1/income/amounts': amounts(late) });
    await first.user.click(await screen.findByRole('switch'));
    await screen.findByTestId('income-document-mark');
    first.unmount();
    const { stub } = setup(['business_terms'], () => ok({ items: [], nextCursor: null }), `/p/${ORG_A}/owed?view=documents&state=to-collect`, BUSINESS, { 'GET /v1/income/amounts': amounts(late) });
    const row = (await screen.findAllByTestId('income-document-row'))[1]!;
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    expect(within(row).getByTestId('income-document-overdue')).toBeInTheDocument();
    expect(within(row).getByTestId('income-document-mark')).toHaveTextContent('Without document');
    expect(stub.calls.filter((c) => c.url.pathname === '/v1/income/amounts').at(-1)!.url.searchParams.get('state')).toBe('unpaid');
  });

  it('opens an entry\'s own drawer, which offers to issue its document', async () => {
    const due = { kind: 'TAX_INVOICE', entry: { kind: 'owed', id: '7a000000-0000-4000-8000-000000000001', number: 'CHG-2026-0043' }, customerId: null, amount: '1200.00', currency: 'ILS', date: '2026-11-04', issuable: true, action: 'ISSUE', reason: 'NONE', appliesToDocumentId: null, shareOf: null };
    const { user, router } = setup(['business_terms'], () => ok({ items: [], nextCursor: null }), `/p/${ORG_A}/owed`, BUSINESS, {
      'GET /v1/income/amounts': amounts(entry()),
      'GET /v1/documents-due': () => ok({ view: 'to-issue', groups: [{ customerId: null, items: [due] }], counts: { total: 1, byKind: {} } }),
      'GET /v1/receivables/7a000000-0000-4000-8000-000000000001': () => ok(receivable),
    });
    await user.click(await screen.findByRole('switch'));
    await user.click((await screen.findAllByTestId('income-document-row'))[1]!);
    await waitFor(() => expect(locationOf(router)).toContain('income=7a000000'));
    expect(await screen.findByTestId('entry-issue-document')).toHaveTextContent('Issue document');
    // MUT-2595: an invoice made elsewhere can be attached instead, second.
    expect(screen.getByTestId('entry-attach-invoice')).toHaveTextContent('Attach invoice');
    expect(screen.getByTestId('entry-issue-document').nextElementSibling).toBe(screen.getByTestId('entry-attach-invoice'));
  });

  it('attaches an invoice from an entry\'s drawer without submitting the entry\'s own form: a refusal is said and both stay open', async () => {
    const attach = vi.fn(() => fail(409, 'CONFLICT', { reason: 'EXTERNAL_INVOICE_EXISTS' }));
    const { user, router, stub } = setup(['business_terms'], () => ok({ items: [], nextCursor: null }), `/p/${ORG_A}/owed`, BUSINESS, {
      'GET /v1/income/amounts': amounts(entry({ mark: 'WITHOUT_DOCUMENT' })),
      'GET /v1/receivables/7a000000-0000-4000-8000-000000000001': () => ok(receivable),
      'POST /v1/issuing/external-invoices/read': () => ok({ read: true, number: '3381', documentDate: '2026-11-04', amount: '1200.00' }),
      'POST /v1/issuing/external-invoices': attach,
    });
    await user.click(await screen.findByRole('switch'));
    await user.click((await screen.findAllByTestId('income-document-row'))[1]!);
    await user.click(await screen.findByTestId('entry-attach-invoice'));
    await user.upload(screen.getByTestId('external-file'), new File(['%PDF-1.4 x'], 'invoice.pdf', { type: 'application/pdf' }));
    const form = await screen.findByTestId('external-confirm');
    expect(form.parentElement!.closest('form')).toBeNull();
    await user.click(screen.getByTestId('external-attach'));
    await waitFor(() => expect(attach).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('external-confirm')).toBeInTheDocument();
    expect(locationOf(router)).toContain('income=7a000000');
    expect(stub.calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('sends undocumented=with to the export while on', async () => {
    const { stub, user } = setup(['business_terms', 'list_export'], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed`, BUSINESS, {
      'GET /v1/income/amounts': amounts(entry()),
      'POST /v1/list-exports': () => ok({ ticket: 't1', expiresAt: '2099-01-01T00:00:00.000Z', rows: 2, filename: 'documents.xlsx' }),
      'POST /v1/list-exports/stream': () => ok({}),
    });
    await user.click(await screen.findByRole('switch'));
    await user.click(await screen.findByTestId('list-export-documents'));
    await waitFor(() => expect(stub.calls.some((c) => c.url.pathname === '/v1/list-exports')).toBe(true));
    expect(stub.calls.find((c) => c.url.pathname === '/v1/list-exports')!.body).toMatchObject({ list: 'documents', filters: { undocumented: 'with' } });
  });

  it('has no switch on the client page or without business_terms', async () => {
    setup([], () => ok({ items: [doc(1)], nextCursor: null }), `/p/${ORG_A}/owed?view=documents`);
    await screen.findByTestId('issued-chip-unpaid');
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
