import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { C1, CUSTOMERS, page } from '../../__tests__/fixtures';

vi.mock('../../../components/PdfPages', () => ({ PdfPages: () => <div data-testid="pdf-pages" /> }));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2545 (ADR-764): the Quotes page and a quote's rounds on its own page, behind `portal_nav`. The server filters, counts and decides. */
const id = (n: number) => `9c000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DRAFT = id(90);
const BASE = { id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', business: true, isPersonalDefault: false, issuesInvoicesElsewhere: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } };
const ON = ['business_terms', 'portal_nav', 'invoicing', 'document_actions', 'quotes', 'quote_accept'];
const SETUP = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'LICENSED', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, version: 1 };
const RULES = {
  country: 'IL', live: true, rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: 'BOI' }, languages: { available: ['he', 'ar', 'en'], default: 'he' }, taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 }, vat: { perLineExemption: true },
    documentTypes: [{ type: 'TAX_INVOICE', vatBearing: true, takesPayment: false, hasDueDate: true, hasValidUntil: false, needsCustomer: true }, { type: 'QUOTE', vatBearing: true, takesPayment: false, hasDueDate: false, hasValidUntil: true, needsCustomer: true }],
    dealerTypes: [{ value: 'LICENSED', labelKey: 'IL.LICENSED', issues: ['TAX_INVOICE', 'QUOTE', 'DELIVERY_NOTE'], exemptFromVat: false, defaultType: 'TAX_INVOICE', entryTypes: { owed: [], received: [] }, quoteTargets: ['TAX_INVOICE'] }],
    clearance: null, vatTreatments: [{ value: 'STANDARD', legendKey: null }],
  },
};
const item = (n: number, o: Record<string, unknown> = {}) => ({ id: id(n), displayNumber: `QT-000${n}`, state: 'with_customer', expired: false, customerId: C1, customerName: `Client ${n}`, title: 'Website', currency: 'ILS', amount: '4000.00', date: '2026-12-10', validUntil: '2027-01-09', round: 1, ...o });
const DRAFT_BODY = { customerId: C1, replacesQuoteId: null, currency: 'ILS', language: 'en', pricesIncludeVat: false, lines: [{ description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '900' }], discount: '50.00', notes: 'Two versions' };
const draft = (o: Record<string, unknown> = {}) => ({ id: DRAFT, customerId: C1, customerName: 'Layla', title: 'Logo', currency: 'ILS', amount: '900.00', validUntil: null, replacesQuoteId: null, round: 1, version: 3, updatedAt: '2026-12-20T10:00:00.000Z', ...o });
const COUNTS = { all: 5, draft: 1, with_customer: 1, changes_asked: 1, confirmed: 1, closed: 1 };
const place = (items: unknown[], drafts: unknown[] = [], counts = COUNTS) => ({ items, drafts, nextCursor: null, counts });
const quoteDoc = (n: number, o: Record<string, unknown> = {}, facts: Record<string, unknown> = {}) => ({
  id: id(n), docType: 'QUOTE', number: n, displayNumber: `QT-000${n}`, documentDate: '2026-12-10', issuedAt: '2026-12-10T10:00:00Z', currency: 'ILS', customer: { name: 'Layla' }, customerId: C1,
  lines: [{ index: 0, description: 'Website', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00', discount: '0.00', net: '4000.00', pricesIncludeVat: false, vatRateBasisPoints: 1800, vat: '720.00' }],
  gross: '4720.00', subtotal: '4000.00', vat: '720.00', net: '4000.00', discount: '100.00', notes: 'Half up front', customerOrderRef: null, pricesIncludeVat: false, receivableId: null, allocationNumber: null, paymentRequest: null, settled: null, settlement: null, outstanding: null, dueDate: null, overdue: false,
  delivery: { state: 'SHARED', at: '2026-12-10T14:40:00Z', channel: 'SHARE', to: null }, validUntil: '2027-01-09', fromQuote: null, quoteRound: { round: 1, rounds: 1, latestId: id(n), replacedById: null }, acceptance: null,
  quote: { status: 'OPEN', expired: false, validUntil: '2027-01-09', quoted: '4720.00', converted: '0.00', remaining: '4720.00', conversions: [], cancellation: null, ...facts }, ...o,
});
const round = (n: number, o: Record<string, unknown> = {}) => ({ id: id(n), displayNumber: `QT-000${n}`, round: n, date: '2026-12-02', sentAt: '2026-12-02T10:00:00.000Z', currency: 'ILS', amount: '4720.00', difference: null, added: [], removed: [], requests: [], acceptance: null, ...o });

function setup(path: string, { features = ON, p = {}, routes = {}, quotes = () => ok(place([item(1)])) }: { features?: string[]; p?: Record<string, unknown>; routes?: Record<string, Handler>; quotes?: Handler } = {}) {
  const m = me([profile({ ...BASE, ...p } as never)]);
  m.user.features = features;
  const stub = stubApi({
    ...emptyProfileRoutes(), 'GET /v1/me': () => ok(m), 'GET /v1/issuing/setup': () => ok(SETUP), 'GET /v1/issuer': () => ok(ISSUER), 'GET /v1/issuing/rules': () => ok(RULES), 'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/customers': () => ok(page(CUSTOMERS)), [`GET /v1/customers/${C1}`]: () => ok({ ...CUSTOMERS[0], id: C1 }), 'GET /v1/quotes': quotes, ...routes,
  });
  const asked = () => Object.fromEntries(stub.calls.filter((c) => c.url.pathname === '/v1/quotes').at(-1)!.url.searchParams);
  const sent = (method: string, end: string) => stub.calls.find((c) => c.method === method && c.url.pathname.endsWith(end))?.body as Record<string, unknown> | undefined;
  return { stub, asked, sent, ...renderPortal(`/p/${ORG_A}${path}`) };
}
const docRoutes = (doc: ReturnType<typeof quoteDoc>, rounds: unknown): Record<string, Handler> => ({ [`GET /v1/issued-documents/${doc.id}`]: () => ok(doc), [`GET /v1/issued-documents/${doc.id}/rounds`]: () => ok(rounds) });

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('Quotes (MUT-2545)', () => {
  it('lists drafts then quotes, each with its state, and the server’s counts on the tabs', async () => {
    setup('/quotes', { quotes: () => ok(place([item(1, { state: 'changes_asked', round: 2 }), item(2), item(3, { state: 'confirmed' }), item(4, { state: 'closed', expired: true })], [draft()])) });
    const rows = await screen.findAllByTestId('quote-row');
    expect(rows.map((r) => within(r).queryByTestId('quote-row-chip')?.textContent ?? null)).toEqual(['Draft', 'Changes asked', null, 'Confirmed', 'Expired']);
    expect(rows[1]).toHaveTextContent('Website · Round 2');
    expect(within(screen.getByRole('tablist', { name: 'Quotes' })).getAllByRole('tab').map((x) => x.textContent)).toEqual(['All5', 'Drafts1', 'With the customer1', 'Changes asked1', 'Confirmed1', 'Closed1']);
    expect(trackPortal).toHaveBeenCalledWith('quotes_viewed', { state: 'all' });
  });

  it('filters on the server and keeps it in the address', async () => {
    const { user, router, asked } = setup('/quotes', { quotes: (r) => ok(place(r.url.searchParams.get('q') === 'nobody' ? [] : [item(1)])) });
    await screen.findAllByTestId('quote-row');
    await user.click(screen.getByRole('tab', { name: /^Changes asked/ }));
    await waitFor(() => expect(asked().state).toBe('changes_asked'));
    await user.type(screen.getByPlaceholderText('Search quotes'), 'nobody');
    await waitFor(() => expect(asked()).toMatchObject({ state: 'changes_asked', q: 'nobody' }));
    expect(locationOf(router)).toContain('q=nobody');
    await user.click(await screen.findByRole('button', { name: /clear filters/i }));
    await screen.findAllByTestId('quote-row');
    expect(asked()).toMatchObject({ state: 'changes_asked' });
  });

  it('empty offers New quote; a failure says so', async () => {
    const zero = { all: 0, draft: 0, with_customer: 0, changes_asked: 0, confirmed: 0, closed: 0 };
    const { user } = setup('/quotes', { quotes: () => ok(place([], [], zero)) });
    expect(await screen.findByText('No quotes yet.')).toBeInTheDocument();
    await user.click(screen.getByTestId('quotes-empty-new'));
    expect(await screen.findByTestId('quote-draft-save')).toBeInTheDocument();
  });

  it('a failed list says so', async () => {
    setup('/quotes', { quotes: () => fail(500, 'INTERNAL') });
    expect(await screen.findByRole('alert', {}, { timeout: 15_000 })).toBeInTheDocument();
    expect(screen.queryByText('No quotes yet.')).toBeNull();
  }, 20_000);

  it.each([
    ['the switch is off', { features: ON.filter((f) => f !== 'portal_nav') }],
    ['quotes are off', { features: ON.filter((f) => f !== 'quotes') }],
    ['a submitter', { p: { role: 'SUBMITTER' } }],
    ['a personal profile', { p: { business: false, type: 'PERSONAL' } }],
  ])('the address opens Home when %s', async (_name, over) => {
    const { router, stub } = setup('/quotes', over);
    await waitFor(() => expect(locationOf(router)).not.toContain('/quotes'));
    expect(stub.calls.some((c) => c.url.pathname === '/v1/quotes')).toBe(false);
  });

  it('who can’t issue reads the list with nothing to press and no Drafts', async () => {
    setup('/quotes', { p: { owned: false, access: { payments: 'read', expenses: 'read', capture: 'read' }, role: 'ACCOUNTANT' } });
    await screen.findAllByTestId('quote-row');
    expect(screen.queryByTestId('quotes-new')).toBeNull();
    expect(screen.queryByRole('tab', { name: /^Drafts/ })).toBeNull();
  });
});

describe('quotes not sent yet (MUT-2545)', () => {
  it('opens as it was left, saves over its version, and is deleted from its form', async () => {
    const { user, sent, stub } = setup('/quotes', {
      quotes: () => ok(place([], [draft()])),
      routes: { [`GET /v1/quote-drafts/${DRAFT}`]: () => ok({ ...draft(), body: DRAFT_BODY }), [`PUT /v1/quote-drafts/${DRAFT}`]: () => ok({ ...draft({ version: 4 }), body: DRAFT_BODY }), [`DELETE /v1/quote-drafts/${DRAFT}`]: () => ok({ deleted: true }) },
    });
    await user.click(within(await screen.findByTestId('quote-row')).getByRole('button'));
    await screen.findByDisplayValue('Logo');
    expect(screen.queryByRole('radio', { name: 'Tax invoice' })).toBeNull();
    await user.click(screen.getByTestId('quote-draft-save'));
    await waitFor(() => expect(sent('PUT', DRAFT)).toMatchObject({ version: 3, body: DRAFT_BODY }));
    expect(trackPortal).toHaveBeenCalledWith('quote_draft_saved', { round: 'first', again: true });
    await waitFor(() => expect(screen.queryByTestId('quote-draft-save')).toBeNull());
    await user.click(within(screen.getByTestId('quote-row')).getByRole('button'));
    await user.click(await screen.findByTestId('quote-draft-delete'));
    await waitFor(() => expect(stub.calls.some((c) => c.method === 'DELETE')).toBe(true));
  });

  it('an unfinished form is kept too', async () => {
    const { user, sent } = setup('/quotes', { routes: { 'POST /v1/quote-drafts': () => ok({ ...draft({ version: 1 }), body: DRAFT_BODY }, 201) } });
    await user.click(await screen.findByTestId('quotes-new'));
    await user.click(await screen.findByTestId('quote-draft-save'));
    await waitFor(() => expect(sent('POST', '/quote-drafts')).toMatchObject({ customerId: null, replacesQuoteId: null, lines: [{ description: '', unitPrice: '' }] }));
  });
});

describe('a quote’s own page (MUT-2545)', () => {
  const twoRounds = { state: 'changes_asked', latestId: id(2), items: [round(2, { amount: '4320.00', difference: '-400.00', added: ['Training'], removed: ['Booking'], requests: [{ note: 'Without training', at: '2026-12-20T10:00:00.000Z' }] }), round(1)] };
  const second = quoteDoc(2, { quoteRound: { round: 2, rounds: 2, latestId: id(2), replacedById: null } });

  it('shows every round newest first with what changed and what was asked; the next round starts from the last one', async () => {
    const { user, sent } = setup(`/documents/issued/${id(2)}`, { routes: { ...docRoutes(second, twoRounds), 'POST /v1/issued-documents/preview': () => fail(422, 'VALIDATION_FAILED'), 'POST /v1/issued-documents': () => ok(quoteDoc(3), 201), [`GET /v1/issued-documents/${id(3)}`]: () => ok(quoteDoc(3)) } });
    const rounds = await screen.findAllByTestId('quote-round');
    expect(rounds[0]).toHaveTextContent(/Round 2 · now.*4,320\.00/);
    expect(within(rounds[0]!).getByTestId('quote-round-difference')).toHaveTextContent(/−.*400\.00/);
    expect(rounds[0]).toHaveTextContent('Added: Training');
    expect(rounds[0]).toHaveTextContent('Removed: Booking');
    expect(rounds[0]).toHaveTextContent('Without training');
    expect(rounds[1]).toHaveTextContent(/Round 1/);
    await user.click(await screen.findByRole('button', { name: 'Send a new round' }));
    expect(await screen.findByTestId('issue-quote-round')).toHaveTextContent('Round 3 · QT-0002');
    expect(screen.getByDisplayValue('Website')).toBeInTheDocument();
    await user.click(screen.getByTestId('issue-submit'));
    await waitFor(() => expect(sent('POST', '/v1/issued-documents')).toMatchObject({ docType: 'QUOTE', replacesQuoteId: id(2), customerId: C1, discount: '100.00', notes: 'Half up front' }));
    expect(trackPortal).toHaveBeenCalledWith('quote_round_sent', { round: 'third', from_draft: false });
  });

  it('confirmed: the first invoice leads, Deliver first and Close, no deal follow, and no new round', async () => {
    const acceptance = { name: 'Yousef Hadad', at: '2026-12-22T09:30:00Z', on: '2026-12-22', source: 'CUSTOMER' };
    const { user } = setup(`/documents/issued/${id(1)}`, { routes: docRoutes(quoteDoc(1, { acceptance }), { ...twoRounds, items: [round(2, { acceptance }), round(1)] }) });
    expect(await screen.findByRole('button', { name: 'Make the first invoice' })).toBeInTheDocument();
    expect(screen.getByTestId('quote-accepted-chip')).toHaveTextContent('Confirmed');
    expect(await screen.findByText(/Confirmed on the link by Yousef Hadad/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(screen.getByRole('menuitem', { name: 'Deliver first' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Close, no deal' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Send a new round' })).toBeNull();
  });

  it.each([['on', ON], ['off', ON.filter((f) => f !== 'portal_nav')]])('an earlier round says it was replaced and offers no answer, switch %s', async (_name, features) => {
    const old = quoteDoc(1, { quoteRound: { round: 1, rounds: 2, latestId: id(2), replacedById: id(2) } });
    const { user, router } = setup(`/documents/issued/${id(1)}`, { features, routes: { ...docRoutes(old, twoRounds), ...docRoutes(second, twoRounds) } });
    const line = await screen.findByTestId('quote-replaced');
    expect(screen.queryByTestId('quote-accept-block')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    for (const name of [/new round/i, /issue from quote/i, /cancel quote/i, /no deal/i]) expect(screen.queryByRole('menuitem', { name })).toBeNull();
    await user.keyboard('{Escape}');
    await user.click(within(line).getByRole('button'));
    await waitFor(() => expect(locationOf(router)).toContain(id(2)));
  });

  it('with the switch off a quote’s page is as it was: no rounds, no request for them, its old words', async () => {
    const { stub } = setup(`/documents/issued/${id(1)}`, { features: ON.filter((f) => f !== 'portal_nav'), routes: docRoutes(quoteDoc(1), twoRounds) });
    expect(await screen.findByTestId('quote-mark-accepted')).toHaveTextContent('Mark as accepted');
    expect(screen.getByRole('button', { name: 'Issue from quote' })).toBeInTheDocument();
    expect(screen.queryByTestId('quote-rounds')).toBeNull();
    expect(stub.calls.some((c) => c.url.pathname.endsWith('/rounds'))).toBe(false);
  });
});
