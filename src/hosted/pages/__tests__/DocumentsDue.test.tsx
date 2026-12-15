import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { DocumentsDue, DueItem } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { CUSTOMERS, C1, C2, P1, page, payment, receivable } from './fixtures';

/**
 * MUT-660: Documents › To issue (grouped by client, Issue all, bulk not for invoice, older than) and Home's To issue
 * group. The server derives what is due; the portal reads it, issues and marks.
 */

const OWN = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });
// The owner holds the invoicing feature: To issue and the documents preference are invoicing parts (invoicingWorthAsking).
const ME = ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing'] } }))(me([OWN]));
const TO_ISSUE = `/p/${ORG_A}/documents/to-issue`;

const item = (id: string, over: Partial<DueItem> = {}): DueItem => ({
  kind: 'TAX_INVOICE_RECEIPT',
  entry: { kind: 'received', id, number: `PAY-2026-${id.slice(-4)}` },
  customerId: C1,
  amount: '700.00',
  currency: 'ILS',
  date: '2026-11-19',
  issuable: true,
  reason: null,
  appliesToDocumentId: null,
  ...over,
});

const E1 = 'e0000000-0000-4000-8000-000000000001';
const E2 = 'e0000000-0000-4000-8000-000000000002';
const E3 = 'e0000000-0000-4000-8000-000000000003';
const E4 = 'e0000000-0000-4000-8000-000000000004';

const DUE: DocumentsDue = {
  view: 'to-issue',
  groups: [
    { customerId: null, items: [item(E4, { customerId: null, amount: '450.00', date: '2026-03-12' })] },
    { customerId: C2, items: [item(E3, { customerId: C2, kind: 'PAYMENT_REQUEST', entry: { kind: 'owed', id: E3, number: 'CHG-2026-0009' }, issuable: false, reason: 'PAYMENT_REQUEST_PENDING', amount: '5000.00' })] },
    { customerId: C1, items: [item(E1, { kind: 'TAX_INVOICE', entry: { kind: 'owed', id: E1, number: 'CHG-2026-0001' }, amount: '3400.00' }), item(E2)] },
  ],
  counts: { total: 4, byKind: { TAX_INVOICE: 1, TAX_INVOICE_RECEIPT: 2, PAYMENT_REQUEST: 1 } },
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(ME),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [] }),
    'GET /v1/documents-due': () => ok(DUE),
    'GET /v1/documents-due/count': () => ok({ total: 4 }),
    ...routes,
  });
  return { ...renderPortal(path), api, user: userEvent.setup() };
}

describe('Documents › To issue (MUT-660)', () => {
  it('groups by client name with No client last; a row that can’t be issued says why and offers Attach and Not for invoice', async () => {
    portal(TO_ISSUE);
    const groups = await screen.findAllByTestId(/^due-group-/);
    expect(groups.map((g) => within(g).getByRole('heading', { level: 3 }).textContent)).toEqual(['Al-Quds Bakery', 'Nablus Trading', 'No client']);
    const nablus = screen.getByTestId(`due-group-${C2}`);
    expect(within(nablus).getByText(/Attach an invoice issued elsewhere/)).toBeInTheDocument();
    expect(within(nablus).getByRole('button', { name: 'Attach' })).toBeInTheDocument();
    expect(within(nablus).getByTestId(`due-nfi-${E3}`)).toBeInTheDocument();
    expect(within(nablus).queryByTestId(`due-issue-all-${C2}`)).toBeNull();
    expect(screen.getByRole('tab', { name: 'To issue' })).toHaveAttribute('aria-selected', 'true');
  });

  it('AC7: Issue all confirms in place with the count, then issues the client’s items in one call', async () => {
    const { api, user } = portal(TO_ISSUE, {
      'POST /v1/documents-due/issue': (req) => {
        const body = req.body as { items: unknown[] };
        return ok({ results: body.items.map((entry) => ({ entry, status: 'issued', reason: null, document: null })), issued: body.items.length });
      },
    });
    await user.click(await screen.findByTestId(`due-issue-all-${C1}`));
    expect(screen.getByText('Issue 2 documents for Al-Quds Bakery? Issuing is final.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Issue 2' }));
    expect(await screen.findByText('2 documents issued for Al-Quds Bakery.')).toBeInTheDocument();
    const post = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/documents-due/issue');
    expect(post?.body).toEqual({ customerId: C1, items: [{ kind: 'owed', id: E1 }, { kind: 'received', id: E2 }] });
    expect(post?.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('MUT-1957: Issue all with one held names how many wait in To issue (the server’s next), instead of counting held and refused', async () => {
    const waits = { state: 'WAITS', document: null, offers: [], place: 'TO_ISSUE', why: 'HELD', reason: 'ALLOCATION_HELD', canSkip: null };
    const { user } = portal(TO_ISSUE, {
      'POST /v1/documents-due/issue': (req) => {
        const [first, second] = (req.body as { items: unknown[] }).items;
        return ok({
          results: [
            { entry: first, status: 'issued', reason: null, document: null },
            { entry: second, status: 'held', reason: 'ALLOCATION_HELD', document: null, next: waits },
          ],
          issued: 1,
        });
      },
    });
    await user.click(await screen.findByTestId(`due-issue-all-${C1}`));
    await user.click(screen.getByRole('button', { name: 'Issue 2' }));
    expect(await screen.findByText('1 document issued for Al-Quds Bakery. 1 waits in To issue')).toBeInTheDocument();
    // Waiting is a next step, not a failure: the calm toast, never the alert (Basel 2026-12-14).
    expect(screen.getByTestId('toast-live')).toHaveTextContent('1 waits in To issue');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('AC8: bulk not for invoice: select all shown, one confirmation with the count, then Undo sends them back', async () => {
    const { api, user } = portal(TO_ISSUE, { 'POST /v1/documents-due/not-for-invoice': (req) => ok({ changed: (req.body as { items: unknown[] }).items.length }) });
    await user.click(await screen.findByTestId('due-select-all'));
    expect(within(screen.getByTestId('due-bulk')).getByText('4 selected')).toBeInTheDocument();
    await user.click(screen.getByTestId('due-bulk-action'));
    expect(screen.getByText('Mark 4 entries not for invoice?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark 4' }));
    expect(await screen.findByText('4 marked not for invoice')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.count('POST /v1/documents-due/not-for-invoice')).toBe(2));
    const [mark, undo] = api.calls.filter((c) => c.url.pathname === '/v1/documents-due/not-for-invoice');
    expect(mark!.body).toMatchObject({ value: true });
    expect((mark!.body as { items: unknown[] }).items).toHaveLength(4);
    expect(undo!.body).toMatchObject({ value: false });
  });

  it('AC5: a refused mark says a credit note comes first', async () => {
    const { user } = portal(TO_ISSUE, { 'POST /v1/documents-due/not-for-invoice': () => fail(409, 'CONFLICT', { reason: 'HAS_TAX_DOCUMENT' }) });
    await user.click(await screen.findByTestId(`due-nfi-${E3}`));
    expect(await screen.findByText(/Issue a credit note first/)).toBeInTheDocument();
  });

  it('AC8 (D21): older than offers 1, 3, 6 and 12 months and asks the server for that window', async () => {
    const { api, user } = portal(TO_ISSUE);
    const select = await screen.findByTestId('due-older');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Any date', '1 month', '3 months', '6 months', '12 months']);
    await user.selectOptions(select, '6');
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/documents-due' && c.url.searchParams.get('olderThanMonths') === '6')).toBe(true));
  });

  it('is hidden where invoicing is off (the setup answers 404)', async () => {
    portal(TO_ISSUE, { 'GET /v1/issuing/setup': () => fail(404, 'NOT_FOUND') });
    await waitFor(() => expect(screen.queryByTestId(/^due-group-/)).toBeNull());
    expect(screen.queryByText('Nothing to issue.')).toBeNull();
  });
});

describe('Home’s To issue group (MUT-660, AC6)', () => {
  it('shows the count of documents due, the clients with the most, and links to the list', async () => {
    portal(`/p/${ORG_A}`, { 'GET /v1/summaries/organization': () => ok({ asOf: '2026-11-22', currencies: [] }), 'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }) });
    const group = await screen.findByRole('region', { name: 'To issue' });
    expect(within(group).getByText('4 documents to issue')).toBeInTheDocument();
    expect(within(group).getByRole('link', { name: 'See all documents to issue' })).toHaveAttribute('href', TO_ISSUE);
    await waitFor(() => expect(within(group).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Al-Quds Bakery2 documents to issue', 'Nablus Trading1 document to issue', 'No client1 document to issue']));
  });

  it('is absent where invoicing is off', async () => {
    portal(`/p/${ORG_A}`, { 'GET /v1/documents-due/count': () => fail(404, 'NOT_FOUND'), 'GET /v1/summaries/organization': () => ok({ asOf: '2026-11-22', currencies: [] }), 'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }) });
    expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'To issue' })).toBeNull();
  });
});

describe('the not-for-invoice mark on a Paid row (MUT-660, wireframe screen 3)', () => {
  const PAY = 'f0000000-0000-4000-8000-000000000001';
  const paid = (notForInvoice: boolean) => ({ ...payment(PAY, 'PAY-2026-0001'), origin: 'capture', version: 3, notForInvoice });

  it('marks a row with the version it read; a tax document refuses with the credit-note message', async () => {
    let refuse = false;
    const { api, user } = portal(`/p/${ORG_A}/payments`, {
      'GET /v1/payments': () => ok(page([paid(false)])),
      'GET /v1/issuing/external-invoices': () => ok({ items: [] }),
      [`PUT /v1/payments/${PAY}/not-for-invoice`]: () => (refuse ? fail(409, 'CONFLICT', { reason: 'HAS_TAX_DOCUMENT' }) : ok({ kind: 'received', id: PAY, notForInvoice: true, version: 4 })),
    });
    await user.click(await screen.findByTestId(`nfi-mark-${PAY}`));
    expect(await screen.findByText('Marked not for invoice')).toBeInTheDocument();
    const put = api.calls.find((c) => c.method === 'PUT');
    expect(put?.headers.get('If-Match')).toBe('3');
    expect(put?.body).toEqual({ value: true });
    refuse = true;
    await user.click(screen.getByTestId(`nfi-mark-${PAY}`));
    expect(await screen.findByText(/Issue a credit note first/)).toBeInTheDocument();
  });

  it('a marked row shows the No document chip and Needs a document (MUT-1652, MUT-1650 D14)', async () => {
    portal(`/p/${ORG_A}/payments`, { 'GET /v1/payments': () => ok(page([paid(true)])), 'GET /v1/issuing/external-invoices': () => ok({ items: [] }) });
    expect(await screen.findByTestId(`nfi-back-${PAY}`)).toHaveTextContent('Needs a document');
    expect(screen.getByTestId(`no-document-${PAY}`)).toHaveTextContent('Without document');
  });
});

describe('a client’s documents preference (MUT-660, AC1, wireframe screen 4)', () => {
  const client = { ...CUSTOMERS[0]!, taxId: null, address: null, documentsPreference: null, version: 2 };

  it('shows the profile default and what is due; a change saves with If-Match and says what is due now', async () => {
    const { api, user } = portal(`/p/${ORG_A}/clients/${C1}?tab=details`, {
      [`GET /v1/customers/${C1}`]: () => ok(client),
      'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', defaultDocumentsPreference: 'ON_PAYMENT', version: 1 }),
      [`PATCH /v1/customers/${C1}`]: (req) => ok({ ...client, ...(req.body as object), version: 3 }),
    });
    const field = await screen.findByTestId('client-documents-preference');
    const select = within(field).getByRole('combobox', { name: 'Documents' });
    expect(select).toHaveValue('DEFAULT');
    expect(within(field).getByRole('option', { name: 'Profile default (On payment)' })).toBeInTheDocument();
    expect(field).toHaveTextContent('a tax invoice/receipt for each payment, partial ones included.');
    await user.selectOptions(select, 'TAX_INVOICE_FIRST');
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = api.calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toEqual({ documentsPreference: 'TAX_INVOICE_FIRST' });
    expect(patch?.headers.get('If-Match')).toBe('2');
  });

  it('is hidden where invoicing is off', async () => {
    portal(`/p/${ORG_A}/clients/${C1}`, { [`GET /v1/customers/${C1}`]: () => ok(client), 'GET /v1/issuing/setup': () => fail(404, 'NOT_FOUND') });
    expect(await screen.findByRole('heading', { name: 'Al-Quds Bakery' })).toBeInTheDocument();
    expect(screen.queryByTestId('client-documents-preference')).toBeNull();
  });
});

describe('Reports’ income split (MUT-660, AC9, wireframe screen 6)', () => {
  it('shows invoice income, not for invoice and all income per currency', async () => {
    const { render } = await import('@testing-library/react');
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { HostedLanguageProvider } = await import('../../i18n/HostedLanguageProvider');
    const { InvoiceSplitCard } = await import('../views/InvoiceSplitCard');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <HostedLanguageProvider>
          <InvoiceSplitCard rows={[{ currency: 'ILS', invoiceIncome: '14200.00', notForInvoice: '3260.00', all: '17460.00' }, { currency: 'USD', invoiceIncome: '0.00', notForInvoice: '0.00', all: '0.00' }]} />
        </HostedLanguageProvider>
      </QueryClientProvider>,
    );
    const card = screen.getByTestId('invoice-split');
    expect(within(card).getByRole('heading', { name: 'Income and invoices' })).toBeInTheDocument();
    expect(within(card).getAllByRole('definition').map((d) => d.textContent)).toEqual(['₪14,200.00', '₪3,260.00', '₪17,460.00']);
  });
});

describe('MUT-1296: the profile issues its invoices in another system', () => {
  const ELSEWHERE = { ...OWN, issuesInvoicesElsewhere: true };
  const meWith = (p: typeof OWN) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing'] } }))(me([p]));
  const HOME = { 'GET /v1/summaries/organization': () => ok({ asOf: '2026-11-22', currencies: [] }), 'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }) };
  const OWED = 'b0000000-0000-4000-8000-0000000000aa';
  const owedRow = { ...receivable(OWED, C1, P1, '1170.00', 'OPEN'), origin: 'ADJUSTMENT', notForInvoice: false };
  const READY = { issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [], canIssue: true };
  const OWED_ROUTES = {
    'GET /v1/receivables': () => ok(page([owedRow])),
    'GET /v1/issuing/setup': () => ok(READY),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', defaultDocumentsPreference: 'ON_PAYMENT', offerAfterSave: true, version: 1 }),
    'GET /v1/issuing/external-invoices': () => ok({ items: [] }),
  };

  it('P5: Home has no To issue group and never asks for the count while on', async () => {
    const { api } = portal(`/p/${ORG_A}`, { 'GET /v1/me': () => ok(meWith(ELSEWHERE)), ...HOME });
    expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'To issue' })).toBeNull();
    expect(api.calls.some((c) => c.url.pathname === '/v1/documents-due/count')).toBe(false);
  });

  it('P5 (off): Home shows To issue again', async () => {
    portal(`/p/${ORG_A}`, HOME);
    expect(await screen.findByRole('region', { name: 'To issue' })).toBeInTheDocument();
  });

  describe('P6 (Q7): the inbox in To issue’s place', () => {
    const withInbox = (p: typeof OWN) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoice_inbox'] } }))(meWith(p));

    it('on + the inbox with 3 to review: «Invoices to review · 3» linking to Income › Invoices', async () => {
      portal(`/p/${ORG_A}`, { 'GET /v1/me': () => ok(withInbox(ELSEWHERE)), ...HOME, 'GET /v1/income-invoices/counts': () => ok({ toReview: 3, reading: 0 }) });
      const group = await screen.findByRole('region', { name: 'Invoices to review' });
      expect(within(group).getByText('3 invoices to review')).toBeInTheDocument();
      expect(within(group).getByRole('link', { name: 'All invoices' })).toHaveAttribute('href', `/p/${ORG_A}/owed/invoices`);
      expect(screen.queryByRole('region', { name: 'To issue' })).toBeNull();
    });

    it('on + the inbox off (404): no group', async () => {
      const { api } = portal(`/p/${ORG_A}`, { 'GET /v1/me': () => ok(withInbox(ELSEWHERE)), ...HOME, 'GET /v1/income-invoices/counts': () => fail(404, 'NOT_FOUND') });
      expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
      expect(api.count('GET /v1/income-invoices/counts')).toBeGreaterThan(0);
      expect(screen.queryByRole('region', { name: 'Invoices to review' })).toBeNull();
    });

    it('on + nothing to review: no group', async () => {
      portal(`/p/${ORG_A}`, { 'GET /v1/me': () => ok(withInbox(ELSEWHERE)), ...HOME, 'GET /v1/income-invoices/counts': () => ok({ toReview: 0, reading: 0 }) });
      expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Invoices to review' })).toBeNull();
    });

    it('off: Home never asks the inbox counts (To issue stays)', async () => {
      const { api } = portal(`/p/${ORG_A}`, { 'GET /v1/me': () => ok(withInbox(OWN)), ...HOME, 'GET /v1/income-invoices/counts': () => ok({ toReview: 3, reading: 0 }) });
      expect(await screen.findByRole('region', { name: 'To issue' })).toBeInTheDocument();
      expect(api.count('GET /v1/income-invoices/counts')).toBe(0);
      expect(screen.queryByRole('region', { name: 'Invoices to review' })).toBeNull();
    });
  });

  it('P8 (MUT-1652, D9): To issue is To attach: each item offers Attach invoice, never Issue', async () => {
    const attachDue: DocumentsDue = { ...DUE, groups: [{ customerId: C1, items: [item(E1, { issuable: false, action: 'ATTACH' } as Partial<DueItem>)] }], counts: { ...DUE.counts, total: 1 } };
    portal(TO_ISSUE, { 'GET /v1/me': () => ok(meWith(ELSEWHERE)), 'GET /v1/documents-due': () => ok(attachDue), 'GET /v1/issued-documents': () => ok({ items: [], nextCursor: null }) });
    expect(await screen.findByTestId(`due-attach-${E1}`)).toHaveTextContent('Attach invoice');
    expect(screen.queryByTestId(`due-issue-${E1}`)).toBeNull();
    expect(screen.getByTestId('ways-to-attach')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'To attach' })).toBeInTheDocument();
  });

  it('P8 (MUT-1652, D9): an empty To attach lists the ways to attach', async () => {
    portal(TO_ISSUE, { 'GET /v1/me': () => ok(meWith(ELSEWHERE)), 'GET /v1/documents-due': () => ok({ ...DUE, groups: [], counts: { ...DUE.counts, total: 0 } }) });
    const empty = await screen.findByTestId('due-empty');
    expect(empty).toHaveTextContent('Nothing attached yet');
    expect(within(empty).getByTestId('ways-to-attach')).toHaveTextContent('Forward by email');
  });

  it('P9: Issued keeps the history but has no New document while on', async () => {
    portal(`/p/${ORG_A}/documents/issued`, { 'GET /v1/me': () => ok(meWith(ELSEWHERE)), 'GET /v1/issued-documents': () => ok({ items: [], nextCursor: null }) });
    expect(await screen.findByTestId('issued-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('issue-open')).toBeNull();
  });

  it('P9 (off): Issued offers New document', async () => {
    portal(`/p/${ORG_A}/documents/issued`, { 'GET /v1/issued-documents': () => ok({ items: [], nextCursor: null }) });
    expect(await screen.findByTestId('issue-open')).toBeInTheDocument();
  });

  it('P7: an Owed row has no Issue tax invoice and no Not for invoice while on; Attach stays', async () => {
    portal(`/p/${ORG_A}/receivables`, { 'GET /v1/me': () => ok(meWith(ELSEWHERE)), ...OWED_ROUTES });
    expect(await screen.findByTestId(`external-attach-${OWED}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`issue-from-${OWED}`)).toBeNull();
    expect(screen.queryByTestId(`finish-setup-${OWED}`)).toBeNull();
    expect(screen.queryByTestId(`nfi-mark-${OWED}`)).toBeNull();
  });

  it('P7 (off): the same Owed row offers Issue tax invoice and Not for invoice', async () => {
    portal(`/p/${ORG_A}/receivables`, OWED_ROUTES);
    expect(await screen.findByTestId(`issue-from-${OWED}`)).toBeInTheDocument();
    expect(screen.getByTestId(`nfi-mark-${OWED}`)).toBeInTheDocument();
  });

  it('P7: a Paid row has no Not for invoice while on; Attach stays', async () => {
    const PAY = 'f0000000-0000-4000-8000-0000000000bb';
    portal(`/p/${ORG_A}/payments`, { 'GET /v1/me': () => ok(meWith(ELSEWHERE)), 'GET /v1/payments': () => ok(page([{ ...payment(PAY, 'PAY-2026-0002'), origin: 'capture', version: 3, notForInvoice: false }])), 'GET /v1/issuing/external-invoices': () => ok({ items: [] }) });
    expect(await screen.findByTestId(`external-attach-${PAY}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`nfi-mark-${PAY}`)).toBeNull();
  });

  it('P10: a client’s documents preference is hidden while on', async () => {
    const client = { ...CUSTOMERS[0]!, taxId: null, address: null, documentsPreference: 'TAX_INVOICE_FIRST', version: 2 };
    portal(`/p/${ORG_A}/clients/${C1}?tab=details`, { 'GET /v1/me': () => ok(meWith(ELSEWHERE)), [`GET /v1/customers/${C1}`]: () => ok(client) });
    expect(await screen.findByRole('heading', { name: 'Al-Quds Bakery' })).toBeInTheDocument();
    expect(screen.queryByTestId('client-documents-preference')).toBeNull();
  });
});

describe('Documents › To issue on layout C (MUT-2077)', () => {
  const BUSINESS = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', business: true, access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } } as never);
  const termsMe = ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', 'business_terms'] } }))(me([BUSINESS]));

  it('says where each amount stands beside its document: an Owed To collect, a Received Collected', async () => {
    portal(TO_ISSUE, { 'GET /v1/me': () => ok(termsMe) });
    expect(await screen.findByTestId(`due-state-${E1}`)).toHaveTextContent('To collect');
    expect(screen.getByTestId(`due-state-${E2}`)).toHaveTextContent('Collected');
  });

  it('a partly collected Owed says what is left of its gross; an older server without backing keeps the old words', async () => {
    const partly = item(E1, { kind: 'TAX_INVOICE', entry: { kind: 'owed', id: E1, number: 'CHG-2026-0001' }, amount: '3400.00', backing: { state: 'PARTLY_COLLECTED', remaining: '2400.00', gross: '3400.00' } });
    portal(TO_ISSUE, { 'GET /v1/me': () => ok(termsMe), 'GET /v1/documents-due': () => ok({ view: 'to-issue', groups: [{ customerId: C1, items: [partly, item(E2)] }], counts: { total: 2, byKind: {} } }) });
    const line = await screen.findByTestId(`due-state-${E1}`);
    expect(line).toHaveTextContent(/Partly collected · .*2,400\.00.* left · of .*3,400\.00/);
    expect(screen.getByTestId(`due-state-${E2}`)).toHaveTextContent('Collected');
  });

  it('adds nothing on a profile without the business words', async () => {
    portal(TO_ISSUE);
    await screen.findByTestId(`due-row-${E1}`);
    expect(screen.queryByTestId(`due-state-${E1}`)).toBeNull();
  });
});
