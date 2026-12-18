import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { BooksCheckFinding, BooksCheckLatest, BooksCheckSubjects } from '../../api/client';
import { resetBatches } from '../../data/booksCheckBatch';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

const { trackBooksCheck } = vi.hoisted(() => ({ trackBooksCheck: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackBooksCheck }));

/** MUT-1365 (epic MUT-1362, layout A): R8 in the Books check, the pair card with its Keep in buttons and Both are right. */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RUN = uuid(1);
const OTHER = uuid(77);
const CHECK = `/p/${ORG_A}/check`;
const THIS = 'Haddad & Partners';

beforeEach(() => {
  trackBooksCheck.mockClear();
  localStorage.clear();
  sessionStorage.clear();
  resetBatches();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const run = { id: RUN, trigger: 'ON_DEMAND', status: 'DONE', startedAt: '2026-12-02T14:30:00Z', finishedAt: '2026-12-02T14:32:00Z', counts: { byRule: { R1: 0, R2: 0, R3: 0, R4: 0, R5: 0, R6: 0, R7: 0, R8: 2 }, exact: 1, suggested: 1 } } as const;

const subjects: BooksCheckSubjects = {
  receipts: { [uuid(101)]: { id: uuid(101), vendorName: 'Shufersal', totalMinor: '4500', currency: 'ILS', date: '2026-11-05', time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: 'receipt', mimeType: 'application/pdf', hasPreview: false } },
  expenses: { [uuid(201)]: { id: uuid(201), vendorName: 'AWS', amountMinor: '11152', currency: 'ILS', occurredOn: '2026-11-06', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false } },
};

type Other = NonNullable<BooksCheckFinding['otherProfile']>;
const named = (keepIn: Other['keepIn']): Other => ({ id: OTHER, name: 'Personal', keepIn, actionable: keepIn.length > 0 });
const filePair = (otherProfile: Other, over: Partial<BooksCheckFinding> = {}): BooksCheckFinding => ({
  id: uuid(301), rule: 'R8', confidence: 'EXACT', action: 'KEEP_ONE_OF_PAIR', actionArgs: { otherProfileId: OTHER, thisReceiptId: uuid(101), otherReceiptId: uuid(102) },
  receiptIds: [uuid(101)], expenseIds: [], candidates: [], subjectOn: '2026-11-05', status: 'OPEN', otherProfile, ...over,
});
const expensePair = (otherProfile: Other): BooksCheckFinding => ({
  id: uuid(302), rule: 'R8', confidence: 'SUGGESTED', action: 'KEEP_ONE_OF_PAIR', actionArgs: { otherProfileId: OTHER, thisExpenseId: uuid(201), otherExpenseId: uuid(202) },
  receiptIds: [], expenseIds: [uuid(201)], candidates: [], subjectOn: '2026-11-06', status: 'OPEN', otherProfile,
});

function portal(findings: BooksCheckFinding[], routes: Record<string, Handler> = {}, access: 'full' | 'counts' = 'full') {
  let open = findings;
  const base = me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write' } })]);
  const account = { ...base, booksCheck: { access } };
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    'GET /v1/books-check/latest': () => ok<BooksCheckLatest>(access === 'counts' ? { access, nextPlan: 'solo', run, running: false } : { access, nextPlan: null, run, running: false, findings: open, dismissed: [], subjects }),
    ...routes,
  });
  return { ...renderPortal(CHECK), api, drop: (id: string) => (open = open.filter((f) => f.id !== id)) };
}

const applyPath = (n: number) => `POST /v1/books-check/findings/${uuid(n)}/apply`;
const applied = (finding: BooksCheckFinding) => ok({ finding: { ...finding, status: 'APPLIED' }, affected: { receipts: [], expenses: [] } });

describe('the pair card (layout A)', () => {
  it('a file pair: group count, grade and cause, this profile in full, the other by name and kind only, a Keep in under each panel', async () => {
    portal([filePair(named(['here', 'other']))]);
    const group = await screen.findByRole('region', { name: /In two profiles/ });
    expect(within(group).getByText(/· 1$/)).toBeInTheDocument();
    const card = within(group).getByRole('article');
    expect(within(card).getByText('Exact')).toBeInTheDocument();
    expect(within(card).getByText('Same file')).toBeInTheDocument();
    expect(within(card).getByText('This profile')).toBeInTheDocument();
    expect(within(card).getByText(THIS)).toBeInTheDocument();
    expect(within(card).getByText('Shufersal')).toBeInTheDocument();
    expect(within(card).getByText('Personal')).toBeInTheDocument();
    // Focus order: this profile's record (MUT-2091: it opens over the page), this panel's button, the other's, Both are right.
    const order = within(card).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(order[0]).toMatch(/^Open Receipt: Shufersal/);
    expect(order.slice(1)).toEqual([`Keep in ${THIS}`, 'Keep in Personal', 'Both are right']);
  });

  it('an expense pair is Possible with the amount-and-dates cause', async () => {
    portal([expensePair(named(['here', 'other']))]);
    const card = await screen.findByRole('article');
    expect(within(card).getByText('Possible')).toBeInTheDocument();
    expect(within(card).getByText('Same amount, close dates')).toBeInTheDocument();
    expect(within(card).getByText('AWS')).toBeInTheDocument();
  });

  it('shows a Keep in only for the sides the server lists', async () => {
    portal([filePair(named(['other']))]);
    const card = await screen.findByRole('article');
    expect(within(card).queryByRole('button', { name: `Keep in ${THIS}` })).toBeNull();
    expect(within(card).getByRole('button', { name: 'Keep in Personal' })).toBeInTheDocument();
  });

  it('a caller who owns only one profile gets Both are right and «another profile», no name', async () => {
    portal([filePair({ id: OTHER, name: null, keepIn: [], actionable: false })]);
    const card = await screen.findByRole('article');
    expect(within(card).getByText('Other profile')).toBeInTheDocument();
    expect(within(card).getByText('another profile')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Keep in/ })).toBeNull();
    expect(within(card).getByRole('button', { name: 'Both are right' })).toBeInTheDocument();
  });

  it('Keep in Personal sends keepIn other, collapses the card, toasts the copy that went and Undo restores it', async () => {
    const pair = filePair(named(['here', 'other']));
    const { user, api, drop } = portal([pair], {
      [applyPath(301)]: () => applied(pair),
      [`POST /v1/books-check/findings/${uuid(301)}/undo`]: () => ok({ undone: true, finding: pair }),
      'POST /v1/books-check/runs': () => ok({ run }, 201),
    });
    await user.click(await screen.findByRole('button', { name: 'Keep in Personal' }));
    drop(pair.id);
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname === `/v1/books-check/findings/${uuid(301)}/apply`)?.body).toEqual({ keepIn: 'other' }));
    expect(await screen.findByText(`Copy in ${THIS} deleted`)).toBeInTheDocument();
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_finding_applied', { rule: 'r8', confidence: 'exact', keep_side: 'other' });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${uuid(301)}/undo`)).toBe(1));
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
  });

  it('Keep in this profile sends keepIn here and the toast names the other profile', async () => {
    const pair = filePair(named(['here', 'other']));
    const { user, api } = portal([pair], { [applyPath(301)]: () => applied(pair) });
    await user.click(await screen.findByRole('button', { name: `Keep in ${THIS}` }));
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname.endsWith('/apply'))?.body).toEqual({ keepIn: 'here' }));
    expect(await screen.findByText('Copy in Personal deleted')).toBeInTheDocument();
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_finding_applied', { rule: 'r8', confidence: 'exact', keep_side: 'here' });
  });

  it('Both are right dismisses it with an Undo toast and the event', async () => {
    const pair = filePair(named(['here', 'other']));
    const { user, api } = portal([pair], { [`POST /v1/books-check/findings/${uuid(301)}/dismiss`]: () => ok({ finding: { ...pair, status: 'DISMISSED' } }) });
    await user.click(await screen.findByRole('button', { name: 'Both are right' }));
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${uuid(301)}/dismiss`)).toBe(1));
    expect(await screen.findByText('Ignored')).toBeInTheDocument();
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_finding_dismissed', { rule: 'r8' });
  });

  it('409 CHANGED: Changed since the check and Check again, no Keep in', async () => {
    const pair = filePair(named(['here', 'other']));
    const { user } = portal([pair], { [applyPath(301)]: () => fail(409, 'BOOKS_CHECK_STALE', { reason: 'CHANGED' }) });
    await user.click(await screen.findByRole('button', { name: 'Keep in Personal' }));
    const card = await screen.findByRole('article');
    expect(await within(card).findByText('Changed since the check')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Keep in/ })).toBeNull();
    expect(within(card).getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });

  it('409 NOT_OPEN (the other copy is gone): No longer applies and Check again, no Keep in', async () => {
    const pair = filePair(named(['here', 'other']));
    const { user } = portal([pair], { [applyPath(301)]: () => fail(409, 'BOOKS_CHECK_STALE', { reason: 'NOT_OPEN' }) });
    await user.click(await screen.findByRole('button', { name: `Keep in ${THIS}` }));
    const card = await screen.findByRole('article');
    expect(await within(card).findByText('No longer applies')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Keep in|Both are right/ })).toBeNull();
    expect(within(card).getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });

  it('a free plan sees the count of pairs and On paid plans, never a card', async () => {
    portal([], {}, 'counts');
    expect(await screen.findByText('In two profiles')).toBeInTheDocument();
    expect(screen.getByText('On paid plans')).toBeInTheDocument();
    expect(screen.queryByRole('article')).toBeNull();
  });
});
