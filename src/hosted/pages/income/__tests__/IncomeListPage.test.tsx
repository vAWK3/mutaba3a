import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { CUSTOMERS, C1, PROJECTS, P1, page } from '../../__tests__/fixtures';

vi.mock('../../../components/PdfPages', () => ({ PdfPages: () => <div data-testid="pdf-pages" /> }));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2539: Income of the new navigation (`portal_nav` on layout C). The server filters and adds up; the page shows what it answered. */
type P = ReturnType<typeof profile>;
const BUSINESS = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', business: true, isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } } as never);
const ON = ['business_terms', 'portal_nav', 'invoicing', 'write_off', 'document_send'];
const id = (n: number) => `9c000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const doc = (n: number, o: Record<string, unknown> = {}) => ({
  id: id(n), docType: 'TAX_INVOICE', number: n, displayNumber: `014${n}`, documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'ILS', customerId: C1,
  customer: { name: `Client ${n}` }, lines: [], gross: '1170.00', subtotal: '1000.00', vat: '170.00', net: '1000.00', discount: '0.00', receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true,
  settled: '0.00', settlement: 'OPEN', outstanding: '1170.00', dueDate: '2099-01-01', overdue: false, delivery: { state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null }, paidBy: [], ...o,
});
const document = (n: number, o: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ source: 'document', document: doc(n, o), ...extra });
const owed = (o: Record<string, unknown> = {}) => ({
  source: 'owed', id: '7a000000-0000-4000-8000-000000000001', number: 'CHG-43', title: 'Logo design', customerId: C1, client: 'Layla', date: '2026-11-04', dueDate: '2099-01-01', overdue: false,
  amount: '1200.00', left: '1200.00', currency: 'ILS', state: 'TO_COLLECT', mark: 'WITHOUT_DOCUMENT', ...o,
});
const TOTALS = [{ currency: 'ILS', amount: '2370.00' }, { currency: 'USD', amount: '50.00' }];

function setup(items: unknown[] | Handler = [document(1)], { path = '/owed', features = ON, p = BUSINESS, routes = {} }: { path?: string; features?: string[]; p?: P; routes?: Record<string, Handler> } = {}) {
  const m = me([p]);
  m.user.features = features;
  const rows: Handler = typeof items === 'function' ? items : () => ok({ items, nextCursor: null, rowTotals: TOTALS });
  const stub = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(m),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [], canIssue: true }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', version: 1 }),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/projects': () => ok(page(PROJECTS)),
    'GET /v1/issued-documents': () => ok({ items: [doc(1)], nextCursor: null }),
    'GET /v1/documents-due': () => ok({ view: 'to-issue', groups: [], counts: { total: 0, byKind: {} } }),
    'GET /v1/income/without-document': () => ok({ currencies: [], items: [], nextCursor: null }),
    'GET /v1/income/amounts': rows,
    ...routes,
  });
  const lists = () => stub.calls.filter((c) => c.url.pathname === '/v1/income/amounts');
  return { stub, asked: () => Object.fromEntries(lists().at(-1)!.url.searchParams), ...renderPortal(`/p/${ORG_A}${path}`) };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('Income of the new navigation (MUT-2539)', () => {
  it('has its states, asks the server for each and keeps it in the address', async () => {
    const { user, router, asked } = setup();
    await screen.findAllByTestId('income-row');
    expect(within(screen.getByRole('tablist', { name: 'Income' })).getAllByRole('tab').map((x) => x.textContent)).toEqual(['All', 'To collect', 'Collected', 'To issue', 'Written off', 'Reversed']);
    expect(asked()).toMatchObject({ list: 'full' });
    for (const [tab, state, server] of [['To collect', 'to-collect', 'unpaid'], ['Collected', 'collected', 'paid'], ['To issue', 'to-issue', 'to-issue'], ['Written off', 'written-off', 'written-off']] as const) {
      await user.click(screen.getByRole('tab', { name: tab }));
      await waitFor(() => expect(locationOf(router)).toContain(`state=${state}`));
      await waitFor(() => expect(asked().state).toBe(server));
    }
    expect(trackPortal).toHaveBeenCalledWith('money_list_viewed', { page: 'income', state: 'written_off' });
  });

  it('has the total as the first row under the headings, one amount per currency, read as Total, and no line above the list (MUT-2616)', async () => {
    const { asked } = setup();
    const row = await screen.findByTestId('income-totals');
    expect(asked()).toMatchObject({ rowTotals: 'true' });
    expect(row.parentElement!.firstElementChild).toBe(row);
    const total = within(row).getByRole('group', { name: 'Total' });
    expect(total).toHaveTextContent(/2,370\.00.*50\.00/);
    expect([...total.querySelectorAll('[data-total]')].map((x) => x.getAttribute('data-total'))).toEqual(['ILS', 'USD']);
    expect(window.document.querySelector('.hp-money-totals')).toBeNull();
    expect(screen.queryByText(/collected in/)).toBeNull();
  });

  it('follows the filters: the total is the one that came with the rows shown', async () => {
    const { user } = setup((r) => ok({ items: [document(1)], nextCursor: null, rowTotals: [{ currency: 'ILS', amount: r.url.searchParams.get('state') === 'unpaid' ? '999.00' : '2370.00' }] }));
    expect(await screen.findByTestId('income-totals')).toHaveTextContent('2,370.00');
    await user.click(screen.getByRole('tab', { name: 'To collect' }));
    await waitFor(() => expect(screen.getByTestId('income-totals')).toHaveTextContent('999.00'));
  });

  it('has no total with no rows', async () => {
    setup(() => ok({ items: [], nextCursor: null, rowTotals: [] }));
    await screen.findByText('No income yet.');
    expect(screen.queryByTestId('income-totals')).toBeNull();
  });

  it('searches and filters on the server, shows what is on and clears it', async () => {
    const { user, router, asked } = setup((r) => ok({ items: r.url.searchParams.get('q') === 'nobody' ? [] : [document(1)], nextCursor: null }));
    await screen.findAllByTestId('income-row');
    await user.type(screen.getByPlaceholderText('Search income'), 'nobody');
    await waitFor(() => expect(asked().q).toBe('nobody'));
    expect(locationOf(router)).toContain('q=nobody');
    await waitFor(() => expect(screen.queryAllByTestId('income-row')).toHaveLength(0));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('list_filtered', expect.objectContaining({ page: 'income', search: true, results: 'zero' })), { timeout: 2000 });
    await user.click(screen.getByRole('button', { name: /clear filters/i }));
    await screen.findAllByTestId('income-row');
    await user.click(screen.getByTestId('income-filter-external'));
    await waitFor(() => expect(asked().source).toBe('external'));
    expect(locationOf(router)).toContain('external=');
  });

  it.each([
    ['Home’s Customers overdue', '/owed?view=owed&late=true', { state: 'overdue' }],
    ['a project’s See owed', `/receivables?projectId=${P1}`, { state: 'unpaid', projectId: P1 }],
    ['the old settled entries', '/receivables?status=SETTLED', { state: 'paid' }],
    ['Books check’s written off', '/owed?writtenOff=true', { state: 'written-off' }],
    ['Home’s Income figure', '/owed?view=received&receivedFrom=2026-12-01&receivedTo=2026-12-31', { state: 'paid', from: '2026-12-01', to: '2026-12-31' }],
  ])('opens %s on its list', async (_name, path, want) => {
    const { asked } = setup(undefined, { path });
    await screen.findAllByTestId('income-row');
    expect(asked()).toMatchObject(want);
  });

  it('offers the currencies when the book has more than one, and leaves the choice out when it has one', async () => {
    const { user, asked } = setup();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Currency' }), 'USD');
    await waitFor(() => expect(asked()).toMatchObject({ currency: 'USD' }));
  });

  it('has no currency to choose in a one-currency book', async () => {
    setup(() => ok({ items: [document(1)], nextCursor: null, rowTotals: [TOTALS[0]] }));
    await screen.findByTestId('income-totals');
    expect(screen.queryByRole('combobox', { name: 'Currency' })).toBeNull();
  });

  it('ends with Without document, opened from the address, and leaves it out of To collect', async () => {
    const bucket = { currencies: [{ currency: 'ILS', totalMinor: '50000', total: '500.00', count: 1, categories: [] }], items: [], nextCursor: null };
    const { user, router } = setup(undefined, { routes: { 'GET /v1/income/without-document': () => ok(bucket) } });
    await user.click(await screen.findByTestId('bucket-row-income'));
    expect(await screen.findByRole('dialog', { name: 'Without document' })).toBeInTheDocument();
    expect(locationOf(router)).toContain('withoutDocument');
    await user.click(screen.getByRole('tab', { name: 'To collect', hidden: true }));
    await waitFor(() => expect(screen.queryByTestId('bucket-row-income')).toBeNull());
  });

  it('shows a credit note under its invoice with a minus, not as a row', async () => {
    const { user, router } = setup([document(1, {}, { creditNotes: [{ id: id(9), number: 9, displayNumber: '0009', documentDate: '2026-11-06', amount: '170.00' }] })]);
    const rows = await screen.findAllByTestId('income-row');
    expect(rows).toHaveLength(1);
    const credit = within(rows[0]!).getByTestId('income-credit-note');
    expect(credit).toHaveTextContent(/Credit note 0009.*170\.00/);
    await user.click(credit);
    await waitFor(() => expect(locationOf(router)).toContain(`doc=${id(9)}`));
  });

  it('marks another program’s invoice', async () => {
    setup([owed({ mark: 'ISSUED_ELSEWHERE', external: { number: 'EXT-5', documentDate: '2026-11-04', docType: 'TAX_INVOICE' } })]);
    const row = (await screen.findAllByTestId('income-row'))[0]!;
    expect(row).toHaveTextContent('Tax invoice EXT-5');
    expect(row).toHaveTextContent('From another program');
  });

  it('opens an attached invoice of another program from its entry, and takes it off', async () => {
    const RID = '7a000000-0000-4000-8000-000000000001';
    const receivable = { id: '7a000000-0000-4000-8000-000000000001', number: 'CHG-2026-0043', customerId: 'c1111111-1111-4111-8111-111111111111', projectId: null, title: 'Logo design', currency: 'ILS', gross: '1200.00', paid: '0.00', credited: '0.00', outstanding: '1200.00', status: 'OPEN', origin: 'ADJUSTMENT', postingDate: '2026-11-04', dueDate: '2099-01-01', version: 1, capturedByUserId: null, createdBy: null, backing: null, };
    const attached = { id: id(8), entryKind: 'OWED', entryId: RID, number: 'EXT-5', documentDate: '2026-11-04', documentTotal: '1200.00', part: null, filename: 'ext-5.pdf' };
    const { user, stub } = setup([owed({ mark: 'ISSUED_ELSEWHERE', external: { number: 'EXT-5', documentDate: '2026-11-04', docType: 'TAX_INVOICE' } })], {
      path: `/owed?income=${RID}`,
      routes: {
        [`GET /v1/receivables/${RID}`]: () => ok(receivable),
        'GET /v1/issuing/external-invoices': () => ok({ items: [attached] }),
        [`DELETE /v1/issuing/external-invoices/${id(8)}`]: () => new Response(null, { status: 204 }),
      },
    });
    const open = await screen.findByTestId('entry-attached-invoice');
    expect(open).toHaveTextContent('Invoice EXT-5');
    expect(screen.queryByTestId('entry-attach-invoice')).toBeNull();
    await user.click(open);
    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(stub.count(`DELETE /v1/issuing/external-invoices/${id(8)}`)).toBe(1));
  });

  it('makes the invoice of a delivery note and tells the server which note it bills', async () => {
    const note = doc(3, { docType: 'DELIVERY_NOTE', customer: { name: 'Al-Quds Bakery' }, gross: '0.00', settlement: null, lines: [{ description: 'Flour', kind: 'GOODS', quantity: '3', unitPrice: '0.00', unit: 'bag', discount: '0.00' }] });
    const { user, stub } = setup([{ source: 'document', document: note, toInvoice: true }], {
      path: '/owed?view=documents&state=to-issue',
      routes: { [`GET /v1/issued-documents/${id(3)}`]: () => ok(note), [`GET /v1/customers/${C1}`]: () => ok(CUSTOMERS[0]), 'POST /v1/issued-documents': (r) => ok({ id: 'doc-1', ...(r.body as object), allocationSource: null }, 201) },
    });
    const row = (await screen.findAllByTestId('income-row'))[0]!;
    expect(row).toHaveTextContent('not invoiced yet');
    await user.click(within(row).getByTestId('income-make-invoice'));
    const form = await screen.findByRole('dialog', { name: 'Issue a document' });
    expect(await within(form).findByDisplayValue('Flour (bag)')).toBeInTheDocument();
    await user.type(within(form).getByRole('textbox', { name: /price/i }), '25');
    await user.click(within(form).getByTestId('issue-submit'));
    await waitFor(() => expect(stub.count('POST /v1/issued-documents')).toBe(1));
    expect(stub.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')!.body).toMatchObject({ docType: 'TAX_INVOICE', customerId: C1, fromDeliveryNote: id(3) });
  });

  it('MUT-2568: marks a delivery note not for invoice, with Undo', async () => {
    let marked = false;
    const note = doc(3, { docType: 'DELIVERY_NOTE', gross: '0.00', settlement: null });
    const sent: unknown[] = [];
    const { user } = setup(() => ok({ items: marked ? [] : [{ source: 'document', document: note, toInvoice: true }], nextCursor: null }), {
      path: '/owed?view=documents&state=to-issue',
      routes: {
        [`PUT /v1/issued-documents/${id(3)}/not-for-invoice`]: (r) => {
          sent.push(r.body);
          marked = (r.body as { value: boolean }).value;
          return ok({ ...note, deliveryNote: { pricesShown: false, status: 'ISSUED', cancellation: null, notForInvoice: marked } });
        },
      },
    });
    await user.click(await screen.findByTestId('income-not-for-invoice'));
    await waitFor(() => expect(screen.queryAllByTestId('income-row')).toHaveLength(0));
    expect(trackPortal).toHaveBeenCalledWith('delivery_note_mark_changed', { action: 'marked', source: 'to_issue' });
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await screen.findByTestId('income-not-for-invoice');
    expect(sent).toEqual([{ value: true }, { value: false }]);
  });

  it('MUT-2568: a marked note listed by its type says Not for invoice', async () => {
    setup([{ source: 'document', document: doc(3, { docType: 'DELIVERY_NOTE', gross: '0.00', settlement: null }), toInvoice: false, notForInvoice: true }]);
    expect(await screen.findByTestId('income-row-state')).toHaveTextContent('Not for invoice');
    expect(screen.queryByTestId('income-not-for-invoice')).toBeNull();
  });

  describe('an owed item marked Not for invoice (MUT-2760)', () => {
    const OWED = '7a000000-0000-4000-8000-000000000001';
    const marked = () => ok({ view: 'not-for-invoice', groups: [{ customerId: C1, items: [{ kind: null, entry: { kind: 'owed', id: OWED, number: 'CHG-43' }, customerId: C1, amount: '1200.00', currency: 'ILS', date: '2026-11-04', issuable: false, linkOnly: false }] }], counts: { total: 1, byKind: {} } });
    const routes = { 'GET /v1/documents-due': (r: Parameters<Handler>[0]) => (r.url.searchParams.get('view') === 'not-for-invoice' ? marked() : ok({ view: 'to-issue', groups: [], counts: { total: 0, byKind: {} } })), 'POST /v1/documents-due/not-for-invoice': () => ok({ changed: 1 }) };

    it('offers Needs a document, which takes the mark off, with Undo', async () => {
      const { user, stub } = setup([owed()], { routes });
      await user.click(await screen.findByRole('button', { name: 'Needs a document' }));
      const marks = () => stub.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/documents-due/not-for-invoice').map((c) => c.body);
      await waitFor(() => expect(marks()).toEqual([{ items: [{ kind: 'owed', id: OWED }], value: false }]));
      await user.click(await screen.findByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(marks().at(-1)).toEqual({ items: [{ kind: 'owed', id: OWED }], value: true }));
    });

    it('is not offered for an entry without the mark', async () => {
      const { stub } = setup([owed({ id: '7a000000-0000-4000-8000-000000000002' })], { routes });
      await waitFor(() => expect(stub.calls.some((c) => c.url.searchParams.get('view') === 'not-for-invoice')).toBe(true));
      expect(screen.queryByRole('button', { name: 'Needs a document' })).toBeNull();
    });

    it('is not offered to who may not issue', async () => {
      const reader = { ...BUSINESS, owned: false, role: 'ACCOUNTANT', access: { payments: 'read', expenses: 'read', capture: 'read' } } as never;
      setup([owed()], { p: reader, routes });
      await waitFor(() => expect(screen.queryAllByTestId('income-row').length + screen.queryAllByTestId('income-document-row').length).toBeGreaterThan(0));
      expect(screen.queryByRole('button', { name: 'Needs a document' })).toBeNull();
    });

    it('is disabled offline', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      try {
        setup([owed()], { routes });
        expect(await screen.findByRole('button', { name: 'Needs a document' })).toBeDisabled();
      } finally {
        vi.restoreAllMocks();
      }
    });
  });

  it('takes a write-off back with Undo', async () => {
    const receivable = '7a000000-0000-4000-8000-000000000001';
    const { user, stub } = setup([owed({ state: 'WRITTEN_OFF', left: '0.00', writtenOff: { receivableId: receivable, amount: '1200.00', on: '2026-12-01', reason: null } })], {
      path: '/owed?view=documents&state=written-off',
      routes: { [`POST /v1/receivables/${receivable}/undo-write-off`]: () => ok({}) },
    });
    const row = (await screen.findAllByTestId('income-row'))[0]!;
    expect(within(row).getByTestId('income-row-state')).toHaveTextContent('Written off');
    await user.click(within(row).getByTestId('income-undo-write-off'));
    await waitFor(() => expect(stub.count(`POST /v1/receivables/${receivable}/undo-write-off`)).toBe(1));
  });

  it('picks documents and offers to send and to download them', async () => {
    const { user } = setup([document(1), document(2), owed()]);
    await screen.findAllByTestId('income-row');
    expect(screen.getAllByTestId('income-pick')).toHaveLength(2);
    await user.click(screen.getByTestId('income-pick-all'));
    expect(await screen.findByRole('button', { name: /^send/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /download/i })).toBeInTheDocument();
  });

  it('says there is no income yet, and shows a failed read', async () => {
    const empty = setup([]);
    expect(await screen.findByText('No income yet.')).toBeInTheDocument();
    empty.unmount();
    setup(() => fail(500, 'INTERNAL'));
    expect(await screen.findByRole('button', { name: /try again|retry/i }, { timeout: 12_000 })).toBeInTheDocument();
  }, 20_000);

  it('MUT-2595: draws the empty-documents drawing on an empty list, not on an empty state tab', async () => {
    const { user } = setup([]);
    const title = await screen.findByText('No income yet.');
    expect(title.parentElement!.querySelector('[data-scene="documents-empty"]')).not.toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Collected' }));
    await screen.findByText('Nothing here.');
    expect(window.document.querySelector('[data-scene="documents-empty"]')).toBeNull();
  });

  it('gives a read-only person the list and no actions', async () => {
    const reader = { ...BUSINESS, owned: false, role: 'ACCOUNTANT', access: { payments: 'read', expenses: 'read', capture: 'read' } } as never;
    setup([{ source: 'document', document: doc(3, { docType: 'DELIVERY_NOTE' }), toInvoice: true }, owed({ state: 'WRITTEN_OFF', writtenOff: { receivableId: 'r', amount: '1.00', on: null, reason: null } })], { p: reader });
    await waitFor(() => expect(screen.queryAllByTestId('income-row').length + screen.queryAllByTestId('income-document-row').length).toBeGreaterThan(0));
    for (const at of ['income-make-invoice', 'income-not-for-invoice', 'income-undo-write-off', 'issue-open']) expect(screen.queryByTestId(at)).toBeNull();
    expect(screen.queryByRole('button', { name: /add income|record/i })).toBeNull();
  });

  it('gives a business run in Malafat no way to issue or record', async () => {
    const malafat = { ...BUSINESS, writerOfRecord: 'MALAFAT', managedInMalafat: true, access: { payments: 'read', expenses: 'read-write', capture: 'read' }, income: { received: false, owed: false, customer: 'linked-or-none' } } as never;
    setup([document(1)], { p: malafat, routes: { 'GET /v1/issuing/setup': () => fail(404, 'NOT_FOUND') } });
    await screen.findByRole('heading', { name: 'Income' });
    await waitFor(() => expect(screen.queryByTestId('income-make-invoice')).toBeNull());
    expect(screen.queryByTestId('issue-open')).toBeNull();
    expect(screen.queryByRole('button', { name: /add income|record/i })).toBeNull();
  });

  it('is today’s Income with the switch off', async () => {
    const { stub } = setup(undefined, { features: ON.filter((f) => f !== 'portal_nav') });
    await screen.findAllByTestId('income-document-row');
    expect(screen.queryByTestId('income-totals')).toBeNull();
    expect(stub.calls.some((c) => c.url.pathname === '/v1/income/amounts')).toBe(false);
  });
});

describe('Reversed payments, from Income (MUT-2761)', () => {
  const pay = (n: number, o: Record<string, unknown> = {}) => ({
    id: id(900 + n), number: `PAY-${n}`, customerId: C1, projectId: P1, receivedOn: '2026-11-02', method: 'BANK', currency: 'ILS', amount: '500.00', unallocated: '500.00', status: 'REVERSED', allocations: [],
    reversedAt: '2026-11-03T10:00:00Z', reversalReason: 'Wrong job', reversalReasonCode: null, replacedByPaymentId: null, origin: 'capture', capturedBy: { userId: 'u', name: 'N' }, captureSource: null, madeIn: null, notForInvoice: false, version: 2, createdAt: '2026-11-02T10:00:00Z', walkIn: false, reference: null, ...o,
  });
  const reversedRoutes = (items: unknown[]) => ({ 'GET /v1/payments': () => ok({ items, nextCursor: null }) });
  const paymentCalls = (stub: ReturnType<typeof setup>['stub']) => stub.calls.filter((c) => c.url.pathname === '/v1/payments');

  it('lists the reversed payments, not one the person only undid, with no total and no export', async () => {
    const { user, router, stub } = setup(undefined, { routes: reversedRoutes([pay(1), pay(2, { reversalReason: 'capture_undo' })]) });
    await screen.findAllByTestId('income-row');
    expect(paymentCalls(stub)).toHaveLength(0);
    await user.click(screen.getByRole('tab', { name: 'Reversed' }));
    await waitFor(() => expect(locationOf(router)).toContain('state=reversed'));
    expect(await screen.findByText('PAY-1')).toBeInTheDocument();
    expect(screen.queryByText('PAY-2')).toBeNull();
    expect(Object.fromEntries(paymentCalls(stub).at(-1)!.url.searchParams)).toMatchObject({ status: 'REVERSED' });
    expect(screen.queryByTestId('income-totals')).toBeNull();
    expect(screen.queryAllByTestId('income-row')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull();
    // The only tabs are Income's own: the old list's All / Posted / Reversed chips are not drawn under them.
    expect(screen.queryByRole('tab', { name: 'Posted' })).toBeNull();
  });

  it('opens from the address, narrowed by the customer, and says so when there is none', async () => {
    const { stub } = setup(undefined, { path: `/owed?view=documents&state=reversed&customerId=${C1}`, routes: reversedRoutes([]) });
    await screen.findByRole('button', { name: /clear filters/i });
    expect(Object.fromEntries(paymentCalls(stub).at(-1)!.url.searchParams)).toMatchObject({ status: 'REVERSED', customerId: C1 });
  });

  it('with none at all, says nothing is here', async () => {
    setup(undefined, { path: '/owed?view=documents&state=reversed', routes: reversedRoutes([]) });
    expect(await screen.findByText('Nothing here.')).toBeInTheDocument();
  });
});
