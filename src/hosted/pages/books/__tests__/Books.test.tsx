import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import type { BooksCheckFinding, BooksCheckLatest, HostedProfile } from '../../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { portal as homePortal, HOME } from '../../__tests__/businessHomeHarness';
import { REVIEW_ID, reviewItem } from '../../__tests__/reviewFixtures';
import { group, item, waiting } from '../../waiting/__tests__/waitingFixture';
import type { BooksMonth } from '../../../data/booksMonths';
import { booksMonth, booksMonthsOf } from './booksFixtures';

/** MUT-2817: the Books place, a month's five steps, closing it, and what Waiting for you and Home say. */

const NOW = new Date('2026-12-15T10:00:00Z');
const BOOKS = `/p/${ORG_A}/books`;
const NOV = `${BOOKS}/2026-11`;
const ON = ['portal_nav', 'review_inbox'];
const READ = '55555555-5555-4555-8555-555555555555';
const ACCOUNT = '66666666-6666-4666-8666-666666666666';
const EMPTY = { items: [], nextCursor: null };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const studio = (over: Partial<HostedProfile> = {}) =>
  profile({ name: 'Rimal Studio', type: 'BUSINESS', owned: true, role: null, writerOfRecord: null, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, ...over });

const november = (over: Parameters<typeof booksMonth>[1] = {}) => booksMonth('2026-11', { review: 1, statements: 1, needsReceipt: 1, booksCheck: 1, closable: true, ...over });

const finding = (n: number, rule: BooksCheckFinding['rule'], subjectOn: string, vendor: string) => ({
  finding: { id: uuid(300 + n), rule, confidence: 'SUGGESTED', action: 'SET_FIELD', actionArgs: { expenseId: uuid(200 + n), field: 'amountMinor', value: '15303' }, receiptIds: [uuid(100 + n)], expenseIds: [uuid(200 + n)], candidates: [], subjectOn, status: 'OPEN' } as BooksCheckFinding,
  receipt: { id: uuid(100 + n), vendorName: vendor, totalMinor: '11990', currency: 'ILS' as const, date: subjectOn, time: null, documentNumber: null, filingStatus: 'TO_REVIEW' as const, expenseId: null, kind: null, mimeType: 'application/pdf', hasPreview: false },
  expense: { id: uuid(200 + n), vendorName: vendor, amountMinor: '11990', currency: 'ILS' as const, occurredOn: subjectOn, occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
});
function report(rows = [finding(1, 'R7', '2026-11-08', 'November Olive'), finding(2, 'R7', '2026-10-08', 'October Olive'), finding(3, 'R3', '2026-11-09', 'To Review Co')]): BooksCheckLatest {
  return {
    access: 'full', window: 'M12', nextPlan: null, running: false, dismissed: [],
    run: { id: uuid(1), trigger: 'ON_DEMAND', status: 'DONE', startedAt: '2026-12-02T14:30:00Z', finishedAt: '2026-12-02T14:32:00Z', counts: { byRule: {}, exact: 0, suggested: rows.length } },
    findings: rows.map((r) => r.finding),
    subjects: { receipts: Object.fromEntries(rows.map((r) => [r.receipt.id, r.receipt])), expenses: Object.fromEntries(rows.map((r) => [r.expense.id, r.expense])) },
  } as unknown as BooksCheckLatest;
}

interface World {
  /** Null: a server without the months. */
  months?: BooksMonth[] | null;
  last?: BooksMonth[];
  closedThrough?: string | null;
  changed?: boolean;
  p?: HostedProfile;
  features?: string[];
  routes?: Record<string, Handler>;
}

function portal(path: string, { months = [november()], last = [], closedThrough = null, changed = false, p = studio(), features = ON, routes = {} }: World = {}) {
  const account = { ...me([p]), booksCheck: { access: 'full' as const } };
  account.user.features = features;
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(account),
    'GET /v1/books/months': ({ url }) => {
      if (months === null) return fail(404, 'NOT_FOUND');
      const year = url.searchParams.get('year');
      return ok(booksMonthsOf(year === '2026' ? months : last, { year: Number(year), closedThrough, check: { lastRunAt: '2026-12-02T14:32:00.000Z', changed } }));
    },
    'GET /v1/waiting': () => ok(waiting([])),
    'GET /v1/review': () => ok(EMPTY),
    'GET /v1/review/counts': () => ok({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }),
    'GET /v1/expenses': () => ok(EMPTY),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/accountant-clients': () => ok({ items: [] }),
    'GET /v1/bank-statements/reads': () => ok({ items: [] }),
    'GET /v1/close': () => ok({ closedThrough, next: '2026-11', lastEnded: '2026-11', pending: { count: 0, more: false, ids: [] } }),
    'GET /v1/books-check/latest': () => ok(report()),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const steps = async () => {
  const nav = await screen.findByRole('navigation', { name: 'November 2026' });
  return within(nav).getAllByRole('button').map((b) => b.textContent);
};

describe('the Books place', () => {
  it('is in the sidebar with what is left, and lists the oldest open month first', async () => {
    const months = [booksMonth('2026-09', { closed: true }), booksMonth('2026-10', { review: 2 }), november(), booksMonth('2026-12', { current: true })];
    portal(BOOKS, { months, closedThrough: '2026-09' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Books' })).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Books' });
    expect(within(list).getAllByRole('link').map((l) => l.textContent)).toEqual(['October 20262 left', 'November 20264 left', 'December 2026Ready', 'September 2026Closed']);
    expect((await screen.findAllByRole('link', { name: 'Books, 6' })).length).toBeGreaterThan(0);
  });

  it('is not there on an older server, and its address goes home', async () => {
    const { router, api } = portal(NOV, { months: null });
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
    expect(api.count('GET /v1/books/months')).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: /^Books/ })).toBeNull();
  });
});

describe('a month', () => {
  it('shows the five steps with what is left, and opens the first that has something', async () => {
    const rows = [reviewItem({ read: { party: 'Carmel Print', amountMinor: '34000', currency: 'ILS', date: '2026-11-04' } }), reviewItem({ id: `receipt:${REVIEW_ID[2]}`, opens: { kind: 'RECEIPT', id: REVIEW_ID[2] }, read: { party: 'October Bakery', amountMinor: '5800', currency: 'ILS', date: '2026-10-02' } })];
    portal(NOV, { routes: { 'GET /v1/review': () => ok({ items: rows, nextCursor: null }) } });
    expect(await screen.findByRole('heading', { level: 1, name: 'November 2026' })).toBeInTheDocument();
    expect(screen.getByText('4 left')).toBeInTheDocument();
    expect(await steps()).toEqual(['1To review1', '2Statements1', '3Needs receipt1', '4Books check1', '5Month close']);
    expect(await screen.findByText(/Carmel Print/)).toBeInTheDocument();
    expect(screen.queryByText(/October Bakery/)).toBeNull();
  });

  it('lists the month’s statements and names a card that has none', async () => {
    const read = (id: string, over: object) => ({ id, status: 'DONE', failReason: null, pagesTotal: 1, pagesDone: 1, kind: 'card', accountTail: '4821', statementDate: '2026-11-30', rows: 3, expiresAt: '2027-01-01T00:00:00Z', createdAt: '2026-12-01T00:00:00Z', paymentAccountId: null, periodFrom: '2026-11-01', periodTo: '2026-11-30', total: null, currency: null, hasFile: true, ...over });
    const months = [november({ missingStatements: [{ accountId: ACCOUNT, kind: 'CARD', label: null, tail: '9130' }] })];
    const { user, router } = portal(`${NOV}?part=statements`, { months, routes: { 'GET /v1/bank-statements/reads': () => ok({ items: [read(READ, {}), read(uuid(9), { periodTo: '2026-10-31', accountTail: '1111' })] }) } });
    const row = await screen.findByRole('link', { name: /4821/ });
    expect(row).toHaveTextContent('3 rows to review');
    expect(screen.queryByRole('link', { name: /1111/ })).toBeNull();
    const missing = screen.getByRole('link', { name: /No November statement/ });
    expect(missing).toHaveTextContent('9130');
    expect(missing).toHaveTextContent('Add statement');
    await user.click(row);
    await waitFor(() => expect(locationOf(router)).toContain(READ));
  });

  it('lists the month’s missing receipts, with the whole month at once', async () => {
    const expense = (id: string, vendor: string, day: string) => ({ id, occurredOn: day, title: null, vendor, amount: '45.00', currency: 'ILS', categoryId: null, version: 1 });
    const page = { groups: [{ statementMonth: '2026-11', items: [expense(uuid(11), 'City Parking', '2026-11-03')] }, { statementMonth: '2026-10', items: [expense(uuid(12), 'October Fuel', '2026-10-03')] }], needsInvoice: null, nextCursor: null, counts: { receipts: 2, invoices: 0, byCurrency: [{ currency: 'ILS', count: 2 }] } };
    portal(`${NOV}?part=needs`, { routes: { 'GET /v1/expenses/needs-receipt': () => ok(page) } });
    expect(await screen.findByText(/City Parking/)).toBeInTheDocument();
    expect(screen.queryByText(/October Fuel/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Without receipt this month' })).toBeInTheDocument();
  });

  it('shows only that month’s findings in Books check, without what another step counts', async () => {
    const { api } = portal(`${NOV}?part=check`);
    expect((await screen.findAllByRole('button', { name: /November Olive/ })).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('button', { name: /October Olive/ })).toEqual([]);
    expect(screen.queryAllByRole('button', { name: /To Review Co/ })).toEqual([]);
    expect(screen.queryByRole('group', { name: /Period/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /3 months/i })).toBeNull();
    expect(api.count('POST /v1/books-check/runs')).toBe(0);
    expect(api.calls.find((c) => c.url.pathname === '/v1/books-check/latest')?.url.searchParams.get('window')).toBe('M12');
  });

  it('starts the check by itself, once, when something changed since the last', async () => {
    const { api } = portal(`${NOV}?part=check`, { changed: true, routes: { 'POST /v1/books-check/runs': () => ok({ run: { id: uuid(2) } }) } });
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
    expect(await screen.findAllByText('Changed since the check')).not.toHaveLength(0);
  });

  it('says a finished step is finished and names the next one', async () => {
    const { user, router } = portal(`${NOV}?part=review`, { months: [november({ review: 0 })] });
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Statements' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${NOV}?part=statements`));
  });

  it('has no missing receipts and no close on a personal profile', async () => {
    const months = [booksMonth('2026-11', { review: 1, needsReceipt: null, close: null })];
    portal(NOV, { months, p: studio({ type: 'PERSONAL', isPersonalDefault: true }) });
    expect(await steps()).toEqual(['1To review1', 'Statements', 'Books check']);
  });
});

describe('closing a month', () => {
  const posted: unknown[] = [];
  const closeRoute: Handler = ({ body }) => {
    posted.push(body);
    return ok({ closedThrough: '2026-11' });
  };
  beforeEach(() => posted.splice(0));

  it('names what is missing and that the earlier months close too, before the first close', async () => {
    const months = [booksMonth('2026-10', { review: 2, closable: true }), november({ review: 0 })];
    const { user } = portal(`${NOV}?part=close`, { months, routes: { 'POST /v1/close': closeRoute } });
    await user.click(await screen.findByRole('button', { name: 'Close November 2026' }));
    const dialog = await screen.findByRole('dialog', { name: 'Close November 2026?' });
    expect(within(dialog).getByRole('list', { name: 'Month close' }).textContent).toBe('Statements1Needs receipt1Books check1');
    expect(dialog).toHaveTextContent('Earlier months close too');
    expect(dialog).toHaveTextContent('October 20262 left');
    expect(posted).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Close November 2026' }));
    await waitFor(() => expect(posted).toEqual([{ month: '2026-11' }]));
    expect(await screen.findByText('November 2026 closed')).toBeInTheDocument();
  });

  it('says nothing about earlier months once a month was closed, and can be cancelled', async () => {
    const { user } = portal(`${NOV}?part=close`, { closedThrough: '2026-10', routes: { 'POST /v1/close': closeRoute } });
    await user.click(await screen.findByRole('button', { name: 'Close November 2026' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).not.toHaveTextContent('Earlier months close too');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posted).toEqual([]);
  });

  it('does not close while expenses wait for approval', async () => {
    portal(`${NOV}?part=close`, { routes: { 'GET /v1/close': () => ok({ closedThrough: null, next: '2026-11', lastEnded: '2026-11', pending: { count: 2, more: false, ids: [uuid(1), uuid(2)] } }) } });
    expect(await screen.findByText('2 waiting for approval')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close November 2026' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Review' })).toBeInTheDocument();
  });

  it('reads Closed, and the latest closed month reopens with a reason', async () => {
    const reopened: unknown[] = [];
    const { user } = portal(NOV, { months: [november({ closed: true, closable: false })], closedThrough: '2026-11', routes: { 'POST /v1/close/reopen': ({ body }) => (reopened.push(body), ok({ closedThrough: '2026-10' })) } });
    expect((await screen.findAllByText('Closed')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('navigation', { name: 'November 2026' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Reopen' }));
    await user.type(screen.getByLabelText(/Reason/), 'A receipt was late');
    await user.click(screen.getByRole('button', { name: 'Reopen November 2026' }));
    await waitFor(() => expect(reopened).toEqual([{ month: '2026-11', reason: 'A receipt was late' }]));
  });
});

describe('the month’s own lines', () => {
  it('gives the filing day, hands the period to the accountant and offers the download', async () => {
    const period = { periodKey: '2026-M11', kind: 'MONTHLY', year: 2026, firstMonth: 11, lastMonth: 11, startDate: '2026-11-01', endDate: '2026-11-30', ended: true, due: '2026-12-15', state: null, note: null, doneAt: null, reviewedAt: null, closed: false, open: { toCheck: 0, needsReceipt: 0, booksCheck: 0, total: 0 } };
    const done: string[] = [];
    const { user } = portal(NOV, {
      routes: {
        [`GET /v1/profiles/${ORG_A}/books-year`]: () => ok({ year: 2026, startMonth: 1, currentYear: 2026, hasAccountant: true, undatedToCheck: 0, periods: [period] }),
        [`POST /v1/profiles/${ORG_A}/vat-periods/2026-M11/done`]: () => (done.push('2026-M11'), ok({})),
      },
    });
    expect(await screen.findByText('Due Dec 15, 2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hand to your accountant' }));
    await waitFor(() => expect(done).toEqual(['2026-M11']));
  });
});

describe('Waiting for you', () => {
  const review = item('review', `review:receipt:${REVIEW_ID[1]}`, { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: `receipt:${REVIEW_ID[1]}` } });
  const statement = item('statements', `statements:statement:${READ}`, { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: `statement:${READ}`, params: { source: 'STATEMENT', kind: 'STATEMENT', direction: 'UNKNOWN' } } });
  const groups = () => [
    group('books_check', 'CHECK', [item('books_check', 'books_check:1', { action: 'OPEN', opens: { kind: 'FINDING', id: uuid(3) } })]),
    group('to_issue', 'DOCUMENTS', [item('to_issue', 'to_issue:1')]),
    group('statements', 'CHECK', [statement]),
    group('bill', 'PAY', [item('bill', 'bill:1', { action: 'PAY', opens: { kind: 'BILL', id: uuid(4) } })]),
    group('review', 'CHECK', [review]),
  ];
  const rail = async () => {
    const nav = await screen.findByRole('navigation', { name: 'Waiting for you' });
    return within(nav).getAllByRole('button').map((b) => b.textContent);
  };

  it('puts the book sections together in step order under Books, then To issue', async () => {
    const { api } = portal(`/p/${ORG_A}/waiting`, { routes: { 'GET /v1/waiting': () => ok(waiting(groups())) } });
    await waitFor(async () => expect(await rail()).toEqual(['Bills due1', 'To review1', 'Statements1', 'Books check1', 'To issue1']));
    const nav = screen.getByRole('navigation', { name: 'Waiting for you' });
    expect(within(nav).getByRole('link', { name: /Books\s*3/ })).toHaveAttribute('href', BOOKS);
    expect(api.calls.find((c) => c.url.pathname === '/v1/waiting')?.url.searchParams.get('books')).toBe('1');
  });

  it('keeps statements out of To review, and a statement row opens the statement', async () => {
    const sent = { ...reviewItem({ id: `statement:${READ}`, source: 'STATEMENT', kind: 'STATEMENT', direction: 'UNKNOWN', opens: { kind: 'STATEMENT', id: READ }, read: { party: 'Card statement', amountMinor: null, currency: null, date: '2026-11-30' } }) };
    const { user, router } = portal(`/p/${ORG_A}/waiting?section=review`, {
      routes: { 'GET /v1/waiting': () => ok(waiting(groups())), 'GET /v1/review': () => ok({ items: [reviewItem({ read: { party: 'Paz', amountMinor: '100', currency: 'ILS', date: '2026-11-02' } }), sent], nextCursor: null }) },
    });
    expect(await screen.findByText(/Paz/)).toBeInTheDocument();
    expect(screen.queryByText(/Card statement/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Statements/ }));
    const pane = await screen.findByRole('region', { name: /Statements/ });
    await user.click(within(pane).getAllByRole('link')[0]!);
    await waitFor(() => expect(locationOf(router)).toContain(`statements/${READ}`));
  });
});

describe('Home', () => {
  it('names the oldest open month with something left and opens it', async () => {
    const { user, router } = homePortal({
      features: ['business_home', 'issue_first', 'review_inbox', 'portal_nav'],
      routes: {
        'GET /v1/books/months': ({ url }) => ok(booksMonthsOf(url.searchParams.get('year') === '2026' ? [november(), booksMonth('2026-12', { current: true, review: 2 })] : [], { year: 2026 })),
        'GET /v1/waiting': () => ok(waiting([])),
      },
      path: HOME,
    });
    await user.click(await screen.findByRole('link', { name: /November: 4 to finish/ }));
    await waitFor(() => expect(locationOf(router)).toBe(NOV));
  });
});

