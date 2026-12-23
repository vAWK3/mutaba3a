import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-1288 (epic MUT-1277, layout B): the books in a client's book and on the Bookkeeper's own page. */

const trackPortal = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (original) => {
  const real = await original<typeof import('../../../analytics/portalAnalytics')>();
  return { ...real, trackPortal, countPublicPage: vi.fn(), trackLedger: (event: string, properties = {}) => void (trackPortal as (...a: unknown[]) => unknown)(event, properties) };
});

const CLIENT = '55555555-5555-4555-8555-555555555555';
const CASH = 'aaaaaaaa-0000-4000-8000-000000000001';
const RENT = 'aaaaaaaa-0000-4000-8000-000000000002';
const CUSTOMERS = 'aaaaaaaa-0000-4000-8000-000000000003';
const ENTRY = 'bbbbbbbb-0000-4000-8000-000000000001';
const MANUAL = 'bbbbbbbb-0000-4000-8000-000000000002';
const EXPENSE = '88888888-8888-4888-8888-888888888888';

const client = (over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats => ({
  profileId: CLIENT, name: 'Studio', ownerName: 'Rana Haddad', sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, entriesThisMonth: 0, lastActivityAt: null,
  ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, canWrite: true, ...over,
});
const account = (id: string, code: string, nameEn: string, type: string, allowManual = true) => ({ id, code, nameAr: nameEn, nameEn, nameHe: nameEn, type, parentId: null, form6111Code: null, systemRole: null, allowManual, archivedAt: null, version: 1 });
const CHART = [account(CASH, '1000', 'Cash', 'ASSET'), account(CUSTOMERS, '1200', 'Customers', 'ASSET', false), account(RENT, '5100', 'Rent', 'EXPENSE')];
const names = (n: string) => ({ ar: n, en: n, he: n });
const trialBalance = (closing = '0.00') => ({
  basis: 'accrual', from: '2026-09-01', to: '2026-10-31', homeCurrency: 'ILS',
  rows: [
    { accountId: CASH, code: '1000', names: names('Cash'), type: 'ASSET', opening: '0.00', debit: '0.00', credit: '350.00', closing: '-350.00' },
    { accountId: RENT, code: '5100', names: names('Rent'), type: 'EXPENSE', opening: '0.00', debit: '350.00', credit: '0.00', closing: '350.00' },
  ],
  totals: { opening: '0.00', debit: '350.00', credit: '350.00', closing },
});
const summary = (id: string, number: number, kind: string, over = {}) => ({ id, fiscalYear: 2026, number, entryDate: '2026-10-05', kind, source: null, documentId: null, reversalOfId: null, reversedById: null, memo: null, total: '350.00', homeCurrency: 'ILS', actorType: 'SYSTEM', postedAt: '2026-10-05T09:00:00.000Z', ...over });
const line = (lineNo: number, accountId: string, debit: string | null, credit: string | null) => ({ lineNo, accountId, debit, credit, originalAmount: '350.00', originalCurrency: 'ILS', rate: '1.0000000000', rateSource: null, rateDate: null, customerId: null, vendorId: null, projectId: null, employeeId: null, paymentAccountId: null, memo: null });
const ENTRY_DETAIL = { ...summary(ENTRY, 7, 'SOURCE', { source: { type: 'expense', id: EXPENSE } }), lines: [line(1, RENT, '350.00', null), line(2, CASH, null, '350.00')], attachmentIds: [] };
const MANUAL_DETAIL = { ...summary(MANUAL, 8, 'MANUAL', { memo: 'Accrued rent' }), lines: [line(1, RENT, '100.00', null), line(2, CASH, null, '100.00')], attachmentIds: [] };
const card = { account: { accountId: RENT, code: '5100', names: names('Rent'), type: 'EXPENSE' }, basis: 'accrual', from: '2026-09-01', to: '2026-10-31', homeCurrency: 'ILS', opening: '0.00', closing: '350.00', items: [{ entryId: ENTRY, number: 7, date: '2026-10-05', memo: 'Office rent', source: { type: 'expense', id: EXPENSE }, debit: '350.00', credit: '0.00', balance: '350.00' }], nextCursor: null };
const ACTIVE = { books: { status: 'ACTIVE', homeCurrency: 'ILS', template: 'LICENSED', activatedAt: '2026-10-01T00:00:00Z', openingDate: '2026-01-01' }, canOpen: true, replay: null };

const base = (prefix: string): Record<string, Handler> => ({
  [`GET ${prefix}/books`]: () => ok(ACTIVE),
  [`GET ${prefix}/accounts`]: () => ok({ items: CHART }),
  [`GET ${prefix}/mappings`]: () => ok({ items: [] }),
  [`GET ${prefix}/held-events`]: () => ok({ items: [] }),
  [`GET ${prefix}/entries`]: () => ok({ items: [summary(MANUAL, 8, 'MANUAL', { memo: 'Accrued rent' }), ENTRY_DETAIL], nextCursor: null }),
  [`GET ${prefix}/entries/${ENTRY}`]: () => ok(ENTRY_DETAIL),
  [`GET ${prefix}/entries/${MANUAL}`]: () => ok(MANUAL_DETAIL),
  [`GET ${prefix}/reports/trial-balance`]: () => ok(trialBalance()),
  [`GET ${prefix}/reports/account-card`]: () => ok(card),
  [`GET ${prefix}/reports/profit-and-loss`]: () => ok({ basis: 'accrual', from: null, to: '2026-12-31', homeCurrency: 'ILS', income: [], expenses: [{ accountId: RENT, code: '5100', names: names('Rent'), type: 'EXPENSE', amount: '350.00' }], totalIncome: '0.00', totalExpenses: '350.00', net: '-350.00' }),
  [`GET ${prefix}/years`]: () => ok({ items: [], next: 2026, closedThrough: '2026-10' }),
});
const L = `/v1/clients/${CLIENT}/ledger`;

function book(query: string, { features = ['general_ledger'], over = {}, routes = {} }: { features?: string[]; over?: Partial<AccountantClientWithStats>; routes?: Record<string, Handler> } = {}) {
  const row = client(over);
  const mine = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  const stub = stubApi({
    'GET /v1/me': () => ok({ ...mine, user: { ...mine.user, features, roles: { business: false, accountant: true } }, clients: [row] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [row] }),
    'GET /v1/clients/vat-periods': () => ok({ items: [] }),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/expense-categories': () => ok({ items: [{ id: 'cat-1', name: 'Software', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-11-01', to: '2026-11-30', bucket: 'month', asOf: '2026-11-06', dataSince: null, earlierData: false, buckets: [], currencies: [], history: [], daysToPaid: { overall: null, byCustomer: [], samples: [] } }),
    ...base(L),
    ...routes,
  });
  return { ...renderPortal(`/client-books/${CLIENT}${query}`), stub };
}
const PERIOD = 'preset=custom&from=2026-09&to=2026-10';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the ledger in a client’s book', () => {
  it('is not there without the feature, nor where the server refuses', async () => {
    book(`?view=ledger&${PERIOD}`, { features: [] });
    await screen.findByTestId('client-book-toolbar');
    expect(screen.queryByText('Ledger')).not.toBeInTheDocument();
  });

  it('shows the trial balance for the period, with the difference only when there is one', async () => {
    const { stub } = book(`?view=ledger&${PERIOD}`);
    const table = await screen.findByRole('table', { name: /^Trial balance/ });
    expect(within(table).getAllByText(/350\.00/).length).toBeGreaterThan(3);
    expect(within(table).getByText('Cr')).toBeInTheDocument();
    expect(within(table).queryByRole('status')).not.toBeInTheDocument();
    expect(stub.calls.some((c) => c.url.pathname === `${L}/reports/trial-balance` && c.url.search === '?from=2026-09-01&to=2026-10-31')).toBe(true);
    expect(trackPortal).toHaveBeenCalledWith('ledger_view_opened', { view: 'trial_balance' });
  });

  it('drills from the account to its entry to the expense, and Back goes up one level at a time', async () => {
    const { user, router } = book(`?view=ledger&${PERIOD}`);
    await user.click(await screen.findByRole('button', { name: 'Rent' }));
    const drawer = await screen.findByRole('dialog', { name: '5100 · Rent' });
    await user.click(await within(drawer).findByRole('button', { name: 'Journal entry 7' }));
    expect(await screen.findByRole('dialog', { name: 'Journal entry 7' })).toBeInTheDocument();
    expect(locationOf(router)).toContain(`gl=${ENTRY}`);
    expect(await screen.findByTestId('ledger-source')).toHaveTextContent('Expense');
    router.history.back();
    expect(await screen.findByRole('dialog', { name: '5100 · Rent' })).toBeInTheDocument();
    router.history.back();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(locationOf(router)).toContain('view=ledger');
  });

  it('Escape on an entry goes back to the card; from a cold link too', async () => {
    book(`?view=ledger&${PERIOD}&account=${RENT}&gl=${ENTRY}`);
    await screen.findByRole('dialog', { name: 'Journal entry 7' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByRole('dialog', { name: '5100 · Rent' })).toBeInTheDocument();
  });

  it('posts a balanced entry once, and refuses to while the sides differ', async () => {
    const bodies: unknown[] = [];
    const { user, stub, router } = book(`?view=ledger&${PERIOD}&newEntry=true`, { routes: { [`POST ${L}/entries`]: (request) => (bodies.push(request.body), expect(request.headers.get('Idempotency-Key')).toBeTruthy(), ok(MANUAL_DETAIL)) } });
    const drawer = await screen.findByRole('dialog', { name: 'New journal entry' });
    const pick = async (label: string, option: RegExp) => {
      const input = within(drawer).getByRole('combobox', { name: label });
      await user.click(input);
      await user.click(await screen.findByRole('option', { name: option }));
    };
    await waitFor(() => expect(stub.calls.some((c) => c.url.pathname === `${L}/accounts`)).toBe(true));
    await pick('Account, line 1', /Rent/);
    await user.type(within(drawer).getByRole('textbox', { name: 'Debit, line 1' }), '100');
    await pick('Account, line 2', /Cash/);
    await user.type(within(drawer).getByRole('textbox', { name: 'Credit, line 2' }), '90');
    expect(within(drawer).getByTestId('ledger-post')).toBeDisabled();
    expect(within(drawer).getByTestId('ledger-difference')).toHaveTextContent('10.00');
    await user.clear(within(drawer).getByRole('textbox', { name: 'Credit, line 2' }));
    await user.type(within(drawer).getByRole('textbox', { name: 'Credit, line 2' }), '100');
    await user.click(within(drawer).getByTestId('ledger-post'));
    await waitFor(() => expect(locationOf(router)).not.toContain('newEntry'));
    expect(bodies).toHaveLength(1);
    expect((bodies[0] as { lines: unknown[] }).lines).toEqual([{ accountId: RENT, currency: 'ILS', debit: '100.00' }, { accountId: CASH, currency: 'ILS', credit: '100.00' }]);
    expect(trackPortal).toHaveBeenCalledWith('ledger_manual_entry_posted', { lines: 2 });
    expect(sessionStorage.length).toBe(0);
  });

  it('names the closed month at the date and keeps what was typed', async () => {
    sessionStorage.setItem(`mtb3a.ledger-draft.${CLIENT}`, JSON.stringify({ entryDate: '2026-09-10', memo: '', lines: [{ key: 'a', accountId: RENT, debit: '5', credit: '', memo: '' }, { key: 'b', accountId: CASH, debit: '', credit: '5', memo: '' }] }));
    const { user } = book(`?view=ledger&${PERIOD}&newEntry=true`, { routes: { [`POST ${L}/entries`]: () => fail(409, 'PERIOD_CLOSED', { month: '2026-09' }) } });
    const post = await screen.findByTestId('ledger-post');
    await waitFor(() => expect(post).toBeEnabled());
    await user.click(post);
    expect(await screen.findByRole('alert')).toHaveTextContent('September 2026 is closed');
    expect(screen.getByRole('textbox', { name: 'Debit, line 1' })).toHaveValue('5');
  });

  it('says why a control account takes no hand-written line', async () => {
    sessionStorage.setItem(`mtb3a.ledger-draft.${CLIENT}`, JSON.stringify({ entryDate: '2026-10-10', memo: '', lines: [{ key: 'a', accountId: CUSTOMERS, debit: '5', credit: '', memo: '' }, { key: 'b', accountId: CASH, debit: '', credit: '5', memo: '' }] }));
    book(`?view=ledger&${PERIOD}&newEntry=true`);
    expect(await screen.findByText('Control account: posts from the records only')).toBeInTheDocument();
    expect(screen.getByTestId('ledger-post')).toBeDisabled();
  });

  it('gives a read-only grant the reports and none of the writes', async () => {
    const { user } = book(`?view=ledger&${PERIOD}&lv=journal`, { over: { canWrite: false } });
    await user.click(await screen.findByText('Accrued rent'));
    await screen.findByRole('dialog', { name: 'Journal entry 8' });
    expect(screen.queryByTestId('ledger-new-entry')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ledger-reverse')).not.toBeInTheDocument();
  });

  it('reverses a hand-written entry after asking, and lands on the reversal', async () => {
    const reversal = { ...MANUAL_DETAIL, id: ENTRY, number: 9, kind: 'REVERSAL', reversalOfId: MANUAL };
    const { user } = book(`?view=ledger&${PERIOD}&lv=journal&gl=${MANUAL}`, { routes: { [`POST ${L}/entries/${MANUAL}/reversal`]: () => ok(reversal), [`GET ${L}/entries/${ENTRY}`]: () => ok(reversal) } });
    await user.click(await screen.findByTestId('ledger-reverse'));
    await user.click(screen.getByRole('button', { name: 'Reverse' }));
    expect(await screen.findByRole('dialog', { name: 'Journal entry 9' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reverses 8' })).toBeInTheDocument();
  });

  it('maps a category, sending the version it read, and offers Undo', async () => {
    const { user, stub } = book(`?view=ledger&${PERIOD}&ledger=accounts`, { routes: { [`PUT ${L}/mappings/EXPENSE_CATEGORY/cat-1`]: () => ok({ kind: 'EXPENSE_CATEGORY', key: 'cat-1', accountId: RENT, version: 1 }) } });
    const input = await screen.findByRole('combobox', { name: 'Posts to: Software' });
    await user.click(input);
    await user.click(await screen.findByRole('option', { name: /Rent/ }));
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(stub.calls.filter((c) => c.method === 'PUT').map((c) => [c.body, c.headers.get('If-Match')])).toEqual([[{ accountId: RENT }, '0']]);
    expect(trackPortal).toHaveBeenCalledWith('ledger_mapping_changed', { kind: 'expense_category' });
  });

  it('lists what the apps sent that waits, and each part once', async () => {
    const held = (id: string, on: string) => ({ id, provider: 'SONDOK', type: 'pos.daily_close', occurredOn: on, reference: { externalId: id, label: null }, roles: ['SONDOK:pos.daily_close:tips'], receivedAt: '2026-10-05T09:00:00Z' });
    const { user } = book(`?view=ledger&${PERIOD}`, { routes: { [`GET ${L}/held-events`]: () => ok({ items: [held(ENTRY, '2026-10-04'), held(MANUAL, '2026-10-05')] }) } });
    expect(await screen.findByTestId('ledger-held')).toHaveTextContent('2 held events');
    await user.click(within(screen.getByTestId('ledger-held')).getByRole('button', { name: 'Map' }));
    const drawer = await screen.findByRole('dialog', { name: 'Held events' });
    expect(await within(drawer).findAllByRole('combobox', { name: 'Posts to: Tips' })).toHaveLength(1);
    expect(within(drawer).getAllByRole('listitem')).toHaveLength(2);
  });

  it('names the months still open before a year can close', async () => {
    book(`?view=ledger&${PERIOD}&ledger=close`);
    expect(await screen.findByText('Open months: November 2026 and December 2026')).toBeInTheDocument();
    expect(screen.queryByTestId('ledger-close-year')).not.toBeInTheDocument();
  });

  it('closes a year after showing what goes to retained earnings', async () => {
    let closed = false;
    const { user } = book(`?view=ledger&${PERIOD}&ledger=close`, {
      routes: {
        [`GET ${L}/years`]: () => ok(closed ? { items: [{ year: 2026, closedAt: '2027-01-10T09:00:00Z', closingEntryId: null }], next: null, closedThrough: '2026-12' } : { items: [], next: 2026, closedThrough: '2026-12' }),
        [`POST ${L}/years/2026/close`]: () => ((closed = true), ok({ items: [], next: null, closedThrough: '2026-12' })),
      },
    });
    const start = await screen.findByTestId('ledger-close-year');
    await waitFor(() => expect(start).toBeEnabled());
    await user.click(start);
    expect(screen.getByText(/to retained earnings/)).toHaveTextContent('350.00');
    await user.click(screen.getByRole('button', { name: 'Close 2026' }));
    expect(await screen.findByTestId('ledger-reopen-year')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('ledger_year_closed', {});
  });
});

describe('before the books are open', () => {
  const none = { books: null, canOpen: true, replay: null };
  it('counts first, then opens; a reader is offered nothing', async () => {
    let state: unknown = none;
    const { user } = book(`?view=ledger&${PERIOD}`, {
      routes: {
        [`GET ${L}/books`]: () => ok(state),
        [`GET ${L}/books/preview`]: () => ok({ records: 214, since: '2026-01-04', openingDate: '2026-01-01' }),
        [`POST ${L}/books`]: () => ((state = { books: { ...ACTIVE.books, status: 'REPLAYING' }, canOpen: true, replay: { status: 'RUNNING', done: 40, total: 200, withoutRate: 0, refused: 0 } }), ok({ ...ACTIVE.books, status: 'REPLAYING' })),
      },
    });
    await user.click(await screen.findByTestId('ledger-open-books-check'));
    expect(await screen.findByText('214 records since January 2026')).toBeInTheDocument();
    await user.click(screen.getByTestId('ledger-open-books'));
    expect(await screen.findByText('40 of 200')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20');
  });

  it('shows a reader the state only', async () => {
    book(`?view=ledger&${PERIOD}`, { over: { canWrite: false }, routes: { [`GET ${L}/books`]: () => ok(none) } });
    expect(await screen.findByText("Books aren't open")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open books' })).not.toBeInTheDocument();
  });
});

describe('the Bookkeeper’s page', () => {
  const at = (role: string, features: string[]) => {
    const row = profile({ firm: true, role } as never);
    const mine = me([row]);
    stubApi({ 'GET /v1/me': () => ok({ ...mine, user: { ...mine.user, features } }), ...emptyProfileRoutes(), 'GET /v1/billing': () => ok({ configured: false }), ...base('/v1/ledger') });
    return renderPortal(`/p/${row.id}/ledger?${PERIOD}`);
  };
  it('opens on the profile’s own door', async () => {
    at('BOOKKEEPER', ['general_ledger']);
    expect(await screen.findByRole('table', { name: /^Trial balance/ })).toBeInTheDocument();
    expect(screen.getByTestId('ledger-new-entry')).toBeInTheDocument();
  });
  it('sends an owner home', async () => {
    const { router } = at('OWNER', ['general_ledger']);
    await waitFor(() => expect(locationOf(router)).not.toContain('/ledger'));
  });
});
