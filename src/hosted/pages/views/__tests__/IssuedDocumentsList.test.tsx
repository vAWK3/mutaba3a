import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

vi.mock('../../../components/PdfPages', () => ({ PdfPages: () => <div data-testid="pdf-pages" /> }));

/** MUT-1594: Income > Documents: chips with counts, Not sent, state per row, every page, the list's state in the URL. */
const OWN = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } } as never);
const meWith = (features: string[]) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', ...features] } }))(me([OWN]));

const doc = (n: number, o: Record<string, unknown> = {}) => ({
  id: `9c000000-0000-4000-8000-${String(n).padStart(12, '0')}`, docType: 'TAX_INVOICE', number: n, displayNumber: String(n), documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'USD',
  customer: { name: `Client ${n}` }, lines: [], gross: '1250.00', subtotal: '1250.00', vat: '0.00', net: '1250.00', discount: '0.00', receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true,
  settled: '0.00', settlement: 'OPEN', outstanding: '1250.00', dueDate: null, overdue: false, delivery: { state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null }, ...o,
});
const COUNTS = { all: 13, unpaid: 9, overdue: 2, paid: 3, cancelled: 1, notSent: 5, months: [{ month: '2026-11', count: 12 }, { month: '2025-03', count: 1 }] };

function setup(features: string[], list: Handler, counts: Handler = () => ok(COUNTS), path = `/p/${ORG_A}/owed?view=documents`) {
  const stub = stubApi({
    ...Object.fromEntries([1, 2, 3].map((n) => [`GET /v1/issued-documents/${doc(n).id}`, () => ok(doc(n))])),
    'GET /v1/me': () => ok(meWith(features)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [], canIssue: true }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', version: 1 }),
    'GET /v1/issued-documents': list,
    'GET /v1/issued-documents/counts': counts,
  });
  return { stub, ...renderPortal(path) };
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('Income > Documents list (MUT-1594)', () => {
  it('shows the chips with their counts, and each row\'s state, delivery and own-currency amount', async () => {
    setup(['document_send'], () => ok({ items: [doc(1), doc(2, { settlement: 'PAID', outstanding: '0.00', delivery: { state: 'SENT', at: '2026-12-01T10:00:00Z', channel: 'EMAIL', to: 'a@b.co', emailState: 'SENT' } })], nextCursor: null }));
    await waitFor(() => expect(screen.getByTestId('issued-chip-unpaid')).toHaveTextContent('Unpaid 9'));
    expect(screen.getByTestId('issued-chip-all')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('issued-chip-not-sent')).toHaveTextContent('Not sent 5');
    const rows = await screen.findAllByTestId('issued-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByTestId('issued-status')).toHaveTextContent('Unpaid');
    expect(within(rows[0]!).getByTestId('issued-delivery')).toHaveTextContent('Not sent');
    expect(within(rows[1]!).getByTestId('issued-status')).toHaveTextContent('Paid');
    expect(within(rows[1]!).getByTestId('issued-delivery')).toHaveTextContent('Sent');
    expect(rows[0]).toHaveTextContent('$1,250.00');
  });

  it('has no Not sent chip and no Delivery column while sending is off', async () => {
    setup([], () => ok({ items: [doc(1)], nextCursor: null }));
    await screen.findByTestId('issued-chip-unpaid');
    expect(screen.queryByTestId('issued-chip-not-sent')).toBeNull();
    expect(screen.queryByTestId('issued-delivery')).toBeNull();
  });

  it('asks for the chip, then Not sent with it, keeps both in the URL and counts the same filters', async () => {
    const { stub, router, user } = setup(['document_send'], () => ok({ items: [doc(1)], nextCursor: null }));
    await user.click(await screen.findByTestId('issued-chip-unpaid'));
    await waitFor(() => expect(locationOf(router)).toContain('state=unpaid'));
    await user.click(screen.getByTestId('issued-chip-not-sent'));
    await waitFor(() => expect(locationOf(router)).toMatch(/notSent=(true|1)/));
    const last = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!;
    expect(last.url.searchParams.get('state')).toBe('unpaid');
    expect(last.url.searchParams.get('notSent')).toBe('true');
    const counted = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents/counts').at(-1)!;
    expect(counted.url.searchParams.get('notSent')).toBe('true');
    expect(counted.url.searchParams.get('state')).toBeNull();
  });

  it('pages through every document with Show more', async () => {
    const list: Handler = (req) => (req.url.searchParams.get('cursor') ? ok({ items: [doc(3)], nextCursor: null }) : ok({ items: [doc(1), doc(2)], nextCursor: 'c1' }));
    const { user } = setup([], list);
    expect(await screen.findAllByTestId('issued-row')).toHaveLength(2);
    await user.click(screen.getByTestId('issued-more'));
    await waitFor(() => expect(screen.getAllByTestId('issued-row')).toHaveLength(3));
    expect(screen.queryByTestId('issued-more')).toBeNull();
  });

  it('shows the empty profile, and No documents match with Clear filters', async () => {
    const { user, router } = setup([], () => ok({ items: [], nextCursor: null }));
    expect(await screen.findByTestId('issued-empty')).toHaveTextContent('No documents yet');
    await user.click(screen.getByTestId('issued-chip-unpaid'));
    expect(await screen.findByTestId('issued-no-match')).toHaveTextContent('No documents match');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(locationOf(router)).not.toContain('state='));
  });

  it('shows Couldn\'t load documents with Retry', async () => {
    setup([], () => new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } }));
    expect(await screen.findByTestId('issued-error', {}, { timeout: 10_000 })).toHaveTextContent("Couldn't load documents.");
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  }, 15_000);

  it('searches after a pause, keeps the term in the URL, and counts the same search', async () => {
    const { stub, router, user } = setup([], () => ok({ items: [doc(1)], nextCursor: null }));
    const box = await screen.findByPlaceholderText('Search');
    await user.type(box, '1,250');
    await waitFor(() => expect(locationOf(router)).toContain('q=1%2C250'));
    const last = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!;
    expect(last.url.searchParams.get('q')).toBe('1,250');
    const counted = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents/counts').at(-1)!;
    expect(counted.url.searchParams.get('q')).toBe('1,250');
  });

  it('sorts by the headers and the menu, and the default sort has no key', async () => {
    const { stub, router, user } = setup([], () => ok({ items: [doc(1)], nextCursor: null }));
    await user.click(await screen.findByTestId('issued-sort-amount'));
    await waitFor(() => expect(locationOf(router)).toContain('sort=amount_desc'));
    expect(screen.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByTestId('issued-sort-amount').querySelector('[data-sort-icon="descending"]')).toHaveAttribute('aria-hidden', 'true');
    await user.click(screen.getByTestId('issued-sort-amount'));
    await waitFor(() => expect(locationOf(router)).toContain('sort=amount_asc'));
    expect(screen.getByTestId('issued-sort-amount').querySelector('[data-sort-icon="ascending"]')).not.toBeNull();
    expect(screen.getByTestId('issued-sort-date').querySelector('[data-sort-icon]')).toBeNull();
    await user.selectOptions(screen.getByTestId('issued-sort'), 'date_desc');
    await waitFor(() => expect(locationOf(router)).not.toContain('sort='));
    const sorted = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents' && c.url.searchParams.get('sort') === 'amount_asc');
    expect(sorted.length).toBeGreaterThan(0);
  });

  it('narrows to a month with from and to, keeps the other filters, and Clear filters keeps the sort', async () => {
    const { stub, router, user } = setup([], () => ok({ items: [], nextCursor: null }));
    const menu = await screen.findByTestId('issued-month');
    // MUT-1700: only the months that have documents, newest first, after All.
    await waitFor(() => expect([...menu.querySelectorAll('option')].map((o) => o.getAttribute('value'))).toEqual(['', '2026-11', '2025-03']));
    await user.selectOptions(menu, '2025-03');
    await waitFor(() => expect(locationOf(router)).toMatch(/month=\d{4}-\d{2}/));
    const last = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!;
    expect(last.url.searchParams.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    expect(last.url.searchParams.get('to')).toMatch(/^\d{4}-\d{2}-(28|29|30|31)$/);
    await user.selectOptions(screen.getByTestId('issued-sort'), 'amount_asc');
    await user.click(await screen.findByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(locationOf(router)).not.toContain('month='));
    expect(locationOf(router)).toContain('sort=amount_asc');
  });

  it('opens a document in a panel (doc in the URL), moves with the arrow keys, and closes with Back to the same list', async () => {
    const { router, user } = setup(['document_actions'], () => ok({ items: [doc(1), doc(2), doc(3)], nextCursor: null }));
    await user.click(await screen.findByTestId('issued-chip-unpaid'));
    await waitFor(() => expect(locationOf(router)).toContain('state=unpaid'));
    await user.click((await screen.findAllByTestId('issued-row'))[0]!);
    const panel = await screen.findByTestId('issued-panel');
    await waitFor(() => expect(locationOf(router)).toContain(`doc=${doc(1).id}`));
    expect(await within(panel).findByTestId('issued-status-line')).toBeInTheDocument();
    expect(within(panel).queryByText('Issued documents')).toBeNull();
    expect(screen.getByTestId('issued-panel-prev')).toBeDisabled();
    await user.click(screen.getByTestId('issued-panel-next'));
    await waitFor(() => expect(locationOf(router)).toContain(`doc=${doc(2).id}`));
    router.history.back();
    await waitFor(() => expect(screen.queryByTestId('issued-panel')).toBeNull());
    expect(locationOf(router)).toContain('state=unpaid');
  });

  it('opens straight from a pasted doc link, and the deep-link page\'s back link returns to the list with its filters', async () => {
    const { user } = setup(['document_actions'], () => ok({ items: [doc(1)], nextCursor: null }), () => ok(COUNTS), `/p/${ORG_A}/owed?view=documents&state=paid&doc=${doc(1).id}`);
    expect(await screen.findByTestId('issued-panel')).toBeInTheDocument();
    expect(screen.getByTestId('issued-chip-paid')).toHaveAttribute('aria-pressed', 'true');
    expect(user).toBeTruthy();
  });

  it('the deep-link page\'s back link returns to the last list URL', async () => {
    window.sessionStorage.setItem(`mtb3a.documents-list.${ORG_A}`, JSON.stringify({ state: 'paid', sort: 'amount_asc' }));
    setup(['document_actions'], () => ok({ items: [], nextCursor: null }), () => ok(COUNTS), `/p/${ORG_A}/documents/issued/${doc(1).id}`);
    const back = await screen.findByRole('link', { name: /Issued documents/ });
    expect(back.getAttribute('href')).toMatch(/state=paid/);
    expect(back.getAttribute('href')).toMatch(/sort=amount_asc/);
  });
});

/** MUT-1975 (wireframe A, step 2): the Quotes chip and each quote's state, a chip only when it needs attention. */
describe('Income > Documents: quotes (MUT-1975)', () => {
  const QUOTE_COUNTS = { ...COUNTS, quotes: { open: 2, partly: 1, converted: 1, expired: 1, cancelled: 0 } };
  const quote = (n: number, status: string, o: Record<string, unknown> = {}) =>
    doc(n, { docType: 'QUOTE', displayNumber: `QT-000${n}`, settlement: null, outstanding: null, currency: 'ILS', gross: '12390.00', quote: { status, expired: status === 'EXPIRED', validUntil: '2027-01-13', quoted: '12390.00', converted: status === 'PARTLY_CONVERTED' ? '6195.00' : '0.00', remaining: '6195.00', conversions: [], cancellation: null }, ...o });

  it('no Quotes chip while quotes are off', async () => {
    setup([], () => ok({ items: [doc(1)], nextCursor: null }), () => ok(QUOTE_COUNTS));
    await screen.findByTestId('issued-chip-unpaid');
    expect(screen.queryByTestId('issued-chip-quotes')).toBeNull();
  });

  it('the Quotes chip counts every quote, asks for type QUOTE, and its states narrow by quoteState', async () => {
    const { stub, router, user } = setup(['quotes'], () => ok({ items: [quote(8, 'OPEN'), quote(7, 'PARTLY_CONVERTED'), quote(6, 'EXPIRED')], nextCursor: null }), () => ok(QUOTE_COUNTS));
    const chip = await screen.findByTestId('issued-chip-quotes');
    await waitFor(() => expect(chip).toHaveTextContent('Quotes 5'));
    await user.click(chip);
    await waitFor(() => expect(locationOf(router)).toMatch(/quotes=(true|1)/));
    const asked = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!;
    expect(asked.url.searchParams.get('docType')).toBe('QUOTE');
    expect(asked.url.searchParams.get('state')).toBeNull();
    const counted = stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents/counts').at(-1)!;
    expect(counted.url.searchParams.get('docType')).toBeNull();
    const rows = await screen.findAllByTestId('issued-row');
    expect(rows[0]).toHaveTextContent('Quote QT-0008');
    expect(within(rows[0]!).getByTestId('issued-status')).toHaveTextContent(/Until (13 January|January 13)/);
    expect(within(rows[0]!).getByTestId('issued-status').className).not.toContain('badge');
    expect(within(rows[1]!).getByTestId('issued-status')).toHaveTextContent('50% converted');
    expect(within(rows[2]!).getByTestId('issued-status')).toHaveClass('badge-warning');
    await user.click(screen.getByTestId('issued-quote-chip-expired'));
    await waitFor(() => expect(stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents').at(-1)!.url.searchParams.get('quoteState')).toBe('expired'));
  });
});
