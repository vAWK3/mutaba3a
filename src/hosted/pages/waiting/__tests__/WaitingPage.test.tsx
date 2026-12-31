import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, never, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import type { Expense, HostedProfile } from '../../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from '../../__tests__/reviewFixtures';
import type { Waiting } from '../../../data/waitingQueries';
import { clearOpened } from '../nextOffer';
import { group, item, waiting } from './waitingFixture';

/** MUT-2542: Waiting for you on a profile and on the accountant's desk, driven through the real router. */
const ON = ['portal_nav', 'review_inbox', 'cheques', 'accountant_threads'];
const PAGE = `/p/${ORG_A}/waiting`;
const EMPTY = { items: [], nextCursor: null };
const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const studio = (over: Partial<HostedProfile> = {}) =>
  profile({ name: 'Rimal Studio', type: 'BUSINESS', owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, ...over });
const money = { currency: 'ILS' as const };
const bill = (n: number, party: string) => item('bill', ID(n), { action: 'PAY', opens: { kind: 'BILL', id: ID(n) }, party, amountMinor: '410000', ...money, dueOn: '2026-12-28' });
const receipt = (n: 1 | 2 | 3, party: string) => reviewItem({ id: `receipt:${REVIEW_ID[n]}`, opens: { kind: 'RECEIPT', id: REVIEW_ID[n] }, read: { party, amountMinor: '21200', currency: 'ILS', date: '2026-12-20' } });
const waits = (r: ReturnType<typeof reviewItem>) => item('review', r.id, { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: r.id, params: { source: r.source, kind: r.kind, direction: r.direction } }, party: r.read.party, amountMinor: r.read.amountMinor, ...money, at: r.arrivedAt });
const PAZ = receipt(1, 'Paz');
const NOUR = receipt(2, 'Nour');

beforeEach(() => {
  clearOpened();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, body: Waiting | Handler, { features = ON, p = studio(), routes = {}, accountant = false }: { features?: string[]; p?: HostedProfile; routes?: Record<string, Handler>; accountant?: boolean } = {}) {
  const account = me([p]);
  account.user.features = features;
  if (accountant) account.user.roles = { business: true, accountant: true };
  const read: Handler = typeof body === 'function' ? body : () => ok(body);
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(account),
    'GET /v1/waiting': read,
    'GET /v1/clients/waiting': read,
    'GET /v1/review': () => ok(EMPTY),
    'GET /v1/review/counts': () => ok({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }),
    'GET /v1/expenses': () => ok(EMPTY),
    'GET /v1/accountant-clients': () => ok({ items: [] }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}
const filters = () => screen.findByRole('group', { name: 'Waiting for you' });
const rail = () => within(screen.getByRole('navigation', { name: 'Waiting for you' })).getAllByRole('button').map((b) => b.textContent);
const chips = async () => within(await filters()).getAllByRole('button').map((b) => b.textContent);

describe('off', () => {
  it('is To review as before: its page, its counts, and /waiting leads to it', async () => {
    const { api, router } = portal(PAGE, waiting([]), { features: ['review_inbox'], routes: { 'GET /v1/review': () => ok({ items: [PAZ], nextCursor: null }) } });
    expect(await screen.findByRole('heading', { name: 'To review', level: 1 })).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/p/${ORG_A}/review`);
    expect(api.count('GET /v1/waiting')).toBe(0);
  });
  it('sends an accountant from the desk’s address to Client books', async () => {
    const { api, router } = portal('/client-books/waiting', waiting([]), { features: ['review_inbox'], accountant: true });
    await waitFor(() => expect(locationOf(router)).toBe('/client-books'));
    expect(api.count('GET /v1/clients/waiting')).toBe(0);
  });
});

describe('the page', () => {
  const four = [bill(1, 'Gulf Feed'), bill(2, 'Paz'), bill(3, 'Office Depot'), bill(4, 'Cedar')];

  it('lists the sections by what waits, opens the first, and shows every row read of the one picked', async () => {
    const { user, router } = portal(PAGE, waiting([group('review', 'CHECK', [waits(PAZ)]), group('bill', 'PAY', four)]));
    const bills = await screen.findByRole('region', { name: /Bills due/ });
    expect(await chips()).toEqual(['All', 'Check1', 'Pay4']);
    expect(rail()).toEqual(['Bills due4', 'To review1']);
    expect(within(bills).getByRole('heading', { level: 2 })).toHaveTextContent('Bills due4');
    expect(within(bills).getAllByRole('listitem')).toHaveLength(4);
    const row = within(bills).getByRole('button', { name: /Gulf Feed/ });
    expect(row).toHaveTextContent('Pay');
    expect(row).toHaveTextContent('4,100.00');
    await user.click(screen.getByRole('button', { name: /^To review/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`${PAGE}?section=review`));
    expect(await screen.findByRole('region', { name: /To review/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^To review/ })).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByRole('region', { name: /Bills due/ })).toBeNull();
  });

  it('opens the first section when the one in the address has gone', async () => {
    portal(`${PAGE}?section=to_issue`, waiting([group('bill', 'PAY', four)]));
    expect(await screen.findByRole('region', { name: /Bills due/ })).toBeInTheDocument();
  });

  it('invoice copies open in To review’s part', async () => {
    const copy = item('invoice_copy', ID(7), { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: `invoice:${ID(7)}`, params: { source: 'POS', kind: 'INVOICE_COPY', direction: 'IN' } }, party: 'Cedar' });
    const { api } = portal(PAGE, waiting([group('invoice_copy', 'CHECK', [copy])]));
    expect(await screen.findByRole('region', { name: /Invoices/ })).toBeInTheDocument();
    await waitFor(() => expect(api.count('GET /v1/review')).toBeGreaterThan(0));
  });

  it('opens the statement behind the link Claude gives', async () => {
    const sent = reviewItem({ id: `claude:${ID(8)}`, source: 'CLAUDE', kind: 'BATCH', direction: 'UNKNOWN', rows: 13, opens: { kind: 'STATEMENT', id: ID(8) }, read: { party: null, amountMinor: null, currency: null, date: null } });
    const { router } = portal(`/p/${ORG_A}/review?item=claude:${ID(8)}`, waiting([group('review', 'CHECK', [waits(sent)])]), { routes: { 'GET /v1/review': () => ok({ items: [sent], nextCursor: null }) } });
    await waitFor(() => expect(locationOf(router)).toContain(ID(8)));
    await waitFor(() => expect(locationOf(router)).not.toContain('/waiting'));
  });

  it('opens an expense Claude added from its link', async () => {
    const added = reviewItem({ id: `expense:${ID(9)}`, source: 'CLAUDE', kind: 'EXPENSE', direction: 'OUT', opens: { kind: 'EXPENSE', id: ID(9) }, read: { party: 'Al-Rawda Café', amountMinor: '4200', currency: 'ILS', date: '2026-12-20' } });
    portal(`/p/${ORG_A}/review?item=expense:${ID(9)}`, waiting([group('review', 'CHECK', [waits(added)])]), { routes: { 'GET /v1/review': () => ok({ items: [added], nextCursor: null }) } });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('says when nothing waits, and when the open filter is done', async () => {
    portal(PAGE, waiting([]));
    expect(await screen.findByText('Nothing is waiting for you.')).toBeInTheDocument();
    expect(await chips()).toEqual(['All']);
  });
  it('keeps an empty filter that is open, with its short ending', async () => {
    portal(`${PAGE}?filter=pay`, waiting([]));
    expect(await screen.findByText('Nothing here. All done.')).toBeInTheDocument();
    expect(await chips()).toEqual(['All', 'Pay0']);
  });

  it('shows no number while it loads', async () => {
    portal(PAGE, never);
    expect(await chips()).toEqual(['All']);
    expect(screen.queryByText('Nothing is waiting for you.')).toBeNull();
  });
  it('offers Try again when it cannot be read', async () => {
    let up = false;
    const { user } = portal(PAGE, () => (up ? ok(waiting([])) : fail(500, 'INTERNAL')));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    up = true;
    await user.click(retry);
    expect(await screen.findByText('Nothing is waiting for you.')).toBeInTheDocument();
  });
  it('keeps the rest when one source fails, and never says nothing waits', async () => {
    portal(PAGE, waiting([group('bill', 'PAY', [four[0]])], [{ source: 'conversation', filter: 'MESSAGES' }]));
    expect(await screen.findByText('Couldn’t load.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Gulf Feed/ })).toBeInTheDocument();
    expect(await chips()).toEqual(['All', 'Pay1', 'Messages']);
  });
  it('shows the last list with its time without a connection', async () => {
    portal(PAGE, waiting([group('bill', 'PAY', [four[0]])]));
    await screen.findByRole('button', { name: /Gulf Feed/ });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(await screen.findByText(/^No connection\. Shown as of \d\d:\d\d\.$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Gulf Feed/ })).toBeInTheDocument();
    vi.restoreAllMocks();
    act(() => void window.dispatchEvent(new Event('online')));
  });
  it('reads right to left in Arabic', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(PAGE, waiting([]));
    expect(await screen.findByText('لا يوجد شيء بانتظارك.')).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });
});

describe('finishing one', () => {
  it('offers the next of its kind when the finished one has left the list, then says it was the last', async () => {
    let list = waiting([group('month_not_closed', 'DOCUMENTS', [item('month_not_closed', '2026-10', { opens: { kind: 'MONTH', id: '2026-10' } }), item('month_not_closed', '2026-11', { opens: { kind: 'MONTH', id: '2026-11' } })])]);
    const { user, router, queryClient } = portal(PAGE, () => ok(list), { p: studio({ role: 'OWNER' }) });
    await user.click(await screen.findByRole('link', { name: /October 2026/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/firm/close`));
    list = waiting([group('month_not_closed', 'DOCUMENTS', [item('month_not_closed', '2026-11', { opens: { kind: 'MONTH', id: '2026-11' } })])]);
    // Any write that goes through re-reads what waits
    await act(async () => void (await queryClient.getMutationCache().build(queryClient, { mutationFn: async () => null }).execute(undefined)));
    act(() => router.history.back());
    const next = await screen.findByRole('button', { name: 'Next one' });
    list = waiting([]);
    await user.click(next);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/firm/close`));
    await act(async () => void (await queryClient.getMutationCache().build(queryClient, { mutationFn: async () => null }).execute(undefined)));
    act(() => router.history.back());
    expect(await screen.findByText('Nothing here. All done.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next one' })).toBeNull();
  });
});

describe('Check', () => {
  const check = (routes: Record<string, Handler> = {}) => ({
    routes: {
      'GET /v1/review': () => ok({ items: [PAZ, NOUR], nextCursor: null }),
      'GET /v1/review/counts': () => ok({ total: 2, unknownDirection: 0, byDirection: { IN: 0, OUT: 2 } }),
      ...routes,
    } as Record<string, Handler>,
  });
  const two = waiting([group('review', 'CHECK', [waits(PAZ), waits(NOUR)])]);

  it('takes over /review with the open item and kind', async () => {
    const { router } = portal(`/p/${ORG_A}/review?view=expenses&item=${encodeURIComponent(PAZ.id)}`, two, check());
    await waitFor(() => expect(locationOf(router)).toMatch(new RegExp(`^${PAGE}\\?`)));
    expect(new URL(locationOf(router), 'http://x').searchParams.get('filter')).toBe('check');
    expect(new URL(locationOf(router), 'http://x').searchParams.get('view')).toBe('expenses');
    expect(await screen.findByText('1 of 2')).toBeInTheDocument();
  });

  it('corrects a cleanly read receipt before Confirm, or deletes it behind Undo', async () => {
    const { user, api } = portal(PAGE, two, check({ [`DELETE /v1/receipts/${REVIEW_ID[1]}`]: () => new Response(null, { status: 204 }) }));
    await user.click(await screen.findByRole('button', { name: /Receipt.*Paz/ }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Edit' })).toHaveAttribute('href', `/p/${ORG_A}/expenses/receipts/${REVIEW_ID[1]}`);
    await user.click(within(drawer).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('1 of 1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('button', { name: 'Receipt Paz' })).toBeInTheDocument();
    expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);
  });
});

describe('Income and Expenses', () => {
  const routes: Record<string, Handler> = { 'GET /v1/review/counts': () => ok({ total: 3, unknownDirection: 0, byDirection: { IN: 0, OUT: 3 } }) };
  it('keep their line, which opens Check on their own kind', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`, waiting([]), { routes });
    await user.click(await screen.findByRole('link', { name: 'Check · 3 ›' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${PAGE}?filter=check&section=review&view=expenses`));
  });
  it('say To review without the sidebar', async () => {
    portal(`/p/${ORG_A}/expenses`, waiting([]), { features: ['review_inbox'], routes });
    expect(await screen.findByRole('link', { name: 'To review · 3 ›' })).toBeInTheDocument();
  });
});

describe('Approve', () => {
  const taxi = { id: ID(5), title: 'Taxi', vendor: null, amount: '64.00', currency: 'ILS', occurredOn: '2026-12-24', approval: 'PENDING', rejectionReason: null, version: 3, createdByUserId: null, receipts: [], customerId: null, projectId: null, categoryId: null, notes: null, createdAt: '2026-12-24T08:00:00.000Z', updatedAt: '2026-12-24T08:00:00.000Z' } as unknown as Expense;
  const one = waiting([group('expense_approval', 'APPROVE', [item('expense_approval', taxi.id, { action: 'APPROVE', opens: { kind: 'EXPENSE', id: taxi.id }, party: 'Taxi', amountMinor: '6400', ...money })])]);
  const routes = (): Record<string, Handler> => ({ 'GET /v1/expenses': () => ok({ items: [taxi], nextCursor: null }), [`GET /v1/expenses/${taxi.id}`]: () => ok(taxi), 'GET /v1/members': () => ok({ items: [] }) });

  it('takes over /expenses/approve, and the approver opens the expense before deciding', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses/approve`, one, { p: studio({ role: 'OWNER', requireApproval: true }), routes: routes() });
    await waitFor(() => expect(locationOf(router)).toBe(`${PAGE}?filter=approve&section=expense_approval`));
    await user.click(await screen.findByRole('button', { name: 'Taxi' }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Save' })).toBeNull();
    await user.click(within(drawer).getByRole('button', { name: 'Reject' }));
    expect(await screen.findByRole('textbox', { name: /Reason/ })).toBeInTheDocument();
  });
});

it('/expenses/approve opens the page for an owner with no staff too, and a submitter’s expenses for a submitter', async () => {
  const { router } = portal(`/p/${ORG_A}/expenses/approve`, waiting([]), { p: studio({ role: null }) });
  await waitFor(() => expect(locationOf(router)).toBe(`${PAGE}?filter=approve&section=expense_approval`));
  cleanup();
  const theirs = portal(`/p/${ORG_A}/expenses/approve`, waiting([]), { p: studio({ role: 'SUBMITTER' }) });
  await waitFor(() => expect(locationOf(theirs.router)).toBe(`/p/${ORG_A}/expenses`));
});

describe('a submitter', () => {
  const back = waiting([group('sent_back', 'CHECK', [item('sent_back', ID(6), { action: 'FIX', opens: { kind: 'EXPENSE', id: ID(6) }, party: 'Taxi', amountMinor: '6400', ...money, note: 'The receipt is cut off' })])]);
  it('sees what came back to them, with the reason', async () => {
    portal(PAGE, back, { p: studio({ role: 'SUBMITTER' }) });
    const row = await screen.findByRole('button', { name: /Taxi/ });
    expect(row).toHaveTextContent('The receipt is cut off');
    expect(row).toHaveTextContent('Fix');
  });
  it('without the sidebar goes to their expenses, as every other page does', async () => {
    const { router } = portal(PAGE, back, { features: ['review_inbox'], p: studio({ role: 'SUBMITTER' }) });
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses`));
  });
});

describe('the accountant’s desk', () => {
  const client = { profileId: ORG_B, name: 'Cedar Cafe' };
  const desk = waiting([
    group('conversation', 'MESSAGES', [item('conversation', ID(7), { action: 'ANSWER', opens: { kind: 'THREAD', id: ID(7), params: { thread: 'accountant' } }, client, at: '2026-12-24T06:50:00.000Z' })]),
    group('vat_missing', 'VAT', [item('vat_missing', '2026-11', { action: 'ASK', opens: { kind: 'VAT_PERIOD', id: '2026-11' }, client, count: 6, dueOn: '2027-01-15', period: { key: '2026-11', kind: 'BIMONTHLY', year: 2026, firstMonth: 11, lastMonth: 12 } })]),
  ]);
  it('has the same page across clients, each row opening where the desk does it', async () => {
    const { user, router } = portal('/client-books/waiting', desk, { accountant: true });
    expect(await screen.findByRole('heading', { name: 'Waiting for you', level: 1 })).toBeInTheDocument();
    expect(await chips()).toEqual(['All', 'Messages1', 'VAT1']);
    expect(rail()).toEqual(['Messages1', 'Missing receipts1']);
    await user.click(within(await filters()).getByRole('button', { name: /VAT/ }));
    await waitFor(() => expect(locationOf(router)).toBe('/client-books/waiting?filter=vat'));
    const vat = screen.getByRole('link', { name: /Cedar Cafe.*Ask/ });
    expect(vat).toHaveAttribute('href', `/client-books/${ORG_B}?panel=ask`);
    expect(vat).toHaveTextContent('Missing: 6');
  });
  it('is not there where the server has accountant access off', async () => {
    const { router } = portal('/client-books/waiting', () => fail(404, 'NOT_FOUND'), { accountant: true });
    await waitFor(() => expect(locationOf(router)).toBe('/client-books'));
  });
});

describe('the receipts address under an empty Check list (MUT-2670, MUT-1077)', () => {
  const ADDRESS = 'receipts@mtb3a.cloud';
  const email = (available: boolean) => () => ok({ address: ADDRESS, senders: [], maxSenders: 10, available, month: { used: 0, cap: 50, resetsOn: '2027-01-01' }, lastReceivedAt: null, gmailConfirmations: [], introSeen: true, enabled: true });

  it('shows it, with Copy, to a paid person', async () => {
    portal(`${PAGE}?filter=check`, waiting([]), { routes: { 'GET /v1/receipt-email': email(true) } });
    expect(await screen.findByDisplayValue(ADDRESS)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy/i })).toBeInTheDocument();
  });

  it('shows nothing of it where the plan has no receipts by email', async () => {
    const { api } = portal(`${PAGE}?filter=check`, waiting([]), { routes: { 'GET /v1/receipt-email': email(false) } });
    await filters();
    await waitFor(() => expect(api.count('GET /v1/receipt-email')).toBeGreaterThan(0));
    expect(screen.queryByDisplayValue(ADDRESS)).toBeNull();
  });

  it('keeps it off the whole list’s empty state', async () => {
    portal(PAGE, waiting([]), { routes: { 'GET /v1/receipt-email': email(true) } });
    await filters();
    expect(screen.queryByDisplayValue(ADDRESS)).toBeNull();
  });

  it('shows it under the empty To review page where the sidebar is off', async () => {
    portal(`/p/${ORG_A}/review`, waiting([]), { features: ['review_inbox'], routes: { 'GET /v1/receipt-email': email(true) } });
    expect(await screen.findByDisplayValue(ADDRESS)).toBeInTheDocument();
  });
});
