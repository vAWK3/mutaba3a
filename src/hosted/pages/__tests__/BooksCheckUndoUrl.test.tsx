import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { AccountantClient, BooksCheckFinding, BooksCheckLatest, BooksCheckSubjects, HostedProfile, Me } from '../../api/client';
import { resetBatches } from '../../data/booksCheckBatch';
import { resetHeldDeletes } from '../../data/heldExpenseDelete';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

const { trackBooksCheck } = vi.hoisted(() => ({ trackBooksCheck: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackBooksCheck }));

/**
 * MUT-2207: the record open from a Books check finding is in the page address (Back closes it, a reload opens it, a
 * record that is gone clears it). MUT-2206: an edit or a delete from a finding has Undo; a delete is held until its
 * toast goes, so Undo leaves the expense, its links and its receipts as they were.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const E1 = uuid(201);
const FINDING = uuid(301);
const CHECK = `/p/${ORG_A}/check`;

beforeEach(() => {
  trackBooksCheck.mockClear();
  localStorage.clear();
  sessionStorage.clear();
  resetBatches();
  resetHeldDeletes();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const run = { id: uuid(1), trigger: 'ON_DEMAND', status: 'DONE', startedAt: '2026-12-02T14:30:00Z', finishedAt: '2026-12-02T14:32:00Z', counts: { byRule: { R4: 1 }, exact: 0, suggested: 1 } } as const;
const subjects: BooksCheckSubjects = {
  receipts: {},
  expenses: { [E1]: { id: E1, vendorName: 'Bezeq', amountMinor: '11990', currency: 'ILS', occurredOn: '2026-11-09', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false } },
};
const noReceipt: BooksCheckFinding = { id: FINDING, rule: 'R4', confidence: 'SUGGESTED', action: 'NONE', actionArgs: { expenseId: E1 }, receiptIds: [], expenseIds: [E1], candidates: [], subjectOn: '2026-11-09', status: 'OPEN' };
const bezeq = { id: E1, occurredOn: '2026-11-09', amount: '119.90', currency: 'ILS', title: null, vendor: 'Bezeq', categoryId: 'cat-1', customerId: null, projectId: null, notes: null, createdByUserId: 'u1', version: 3, createdAt: '', updatedAt: '', receipts: [] };

const latest = () => ok<BooksCheckLatest>({ access: 'full', window: 'M3', nextPlan: null, run, running: false, findings: [noReceipt], dismissed: [], subjects });

function portal(path = CHECK, routes: Record<string, Handler> = {}, readOnly = false) {
  const profileOver: Partial<HostedProfile> = { access: { payments: 'read', expenses: 'read-write', capture: 'read-write' } };
  if (readOnly) profileOver.billing = { state: 'READ_ONLY', source: 'SUBSCRIPTION', until: null } as never;
  const base = me([profile(profileOver)]);
  const account: Me = { ...base, booksCheck: { access: 'full' }, ...(readOnly ? { billingStanding: 'read-only' as never } : {}) };
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [{ id: 'cat-1', name: 'Phone', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    'GET /v1/books-check/latest': latest,
    'POST /v1/books-check/runs': () => ok({ run }, 202),
    [`GET /v1/expenses/${E1}`]: () => ok(bezeq),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const searchOf = (router: ReturnType<typeof renderPortal>['router']) => router.state.location.search as Record<string, unknown>;
const openBezeq = async (user: ReturnType<typeof renderPortal>['user']) => {
  await user.click(await screen.findByRole('button', { name: /^Open Expense: Bezeq/ }));
  return screen.findByRole('dialog', { name: 'Edit expense' });
};

describe('MUT-2207: the open record is in the page address', () => {
  it('opening puts the record and its finding in the address; Back closes the drawer and keeps the findings', async () => {
    const { user, router, history } = portal();
    await openBezeq(user);
    expect(searchOf(router)).toMatchObject({ record: `expense:${E1}`, finding: FINDING });
    history.back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit expense' })).toBeNull());
    expect(searchOf(router).record).toBeUndefined();
    expect(screen.getByRole('region', { name: /Expense with no receipt/ })).toBeInTheDocument();
  });

  it('a reload opens the same record', async () => {
    portal(`${CHECK}?record=expense:${E1}&finding=${FINDING}`);
    expect(await screen.findByRole('dialog', { name: 'Edit expense' })).toBeInTheDocument();
  });

  it('Close removes the param and leaves no extra history entry', async () => {
    const { user, router, history } = portal();
    const dialog = await openBezeq(user);
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit expense' })).toBeNull());
    expect(searchOf(router).record).toBeUndefined();
    expect(history.canGoBack()).toBe(false);
  });

  it('opened by a reload, Esc closes it in place (replace), with no entry behind', async () => {
    const { user, router, history } = portal(`${CHECK}?record=expense:${E1}&finding=${FINDING}`);
    await screen.findByRole('dialog', { name: 'Edit expense' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit expense' })).toBeNull());
    expect(searchOf(router).record).toBeUndefined();
    expect(history.length).toBe(1);
  });

  it('a record that no longer exists opens no drawer, and the page clears the param', async () => {
    const gone = uuid(299);
    const { router } = portal(`${CHECK}?record=expense:${gone}&finding=${FINDING}`, {
      [`GET /v1/expenses/${gone}`]: () => new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'gone' } }), { status: 404, headers: { 'content-type': 'application/json' } }),
    });
    await waitFor(() => expect(searchOf(router).record).toBeUndefined());
    expect(screen.queryByRole('dialog', { name: 'Edit expense' })).toBeNull();
    expect(await screen.findByRole('region', { name: /Expense with no receipt/ })).toBeInTheDocument();
  });

  it('a malformed record param opens nothing', async () => {
    portal(`${CHECK}?record=invoice:nope`);
    await screen.findByRole('region', { name: /Expense with no receipt/ });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('MUT-2206: Undo after an edit or a delete from a finding', () => {
  it('Undo after an edit puts back the changed fields against the saved version', async () => {
    const { user, api } = portal(CHECK, {
      [`PATCH /v1/expenses/${E1}`]: () => ok({ ...bezeq, amount: '120.00', version: api.count(`PATCH /v1/expenses/${E1}`) === 1 ? 4 : 5 }),
    });
    const dialog = await openBezeq(user);
    const amount = await within(dialog).findByLabelText(/Amount/);
    await user.clear(amount);
    await user.type(amount, '120.00');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    const toast = await screen.findByTestId('toast-live');
    await within(toast).findByText('Saved');
    await user.click(within(toast).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.count(`PATCH /v1/expenses/${E1}`)).toBe(2));
    const undo = api.calls.filter((c) => c.method === 'PATCH').at(-1)!;
    expect(undo.body).toEqual({ amount: '119.90', currency: 'ILS' });
    expect(undo.headers.get('If-Match')).toBe('4');
    expect(await screen.findByText('Undone')).toBeInTheDocument();
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_undone', { rule: 'r4', record_kind: 'expense', undid: 'edit' });
  });

  it('Undo after a delete sends nothing: the row is back and the expense untouched', async () => {
    const { user, api } = portal(CHECK, { [`DELETE /v1/expenses/${E1}`]: () => new Response(null, { status: 204 }) });
    const dialog = await openBezeq(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Delete' }));
    await user.click(within(dialog).getAllByRole('button', { name: 'Delete' }).at(-1)!);
    const toast = await screen.findByTestId('toast-live');
    await within(toast).findByText('Expense deleted');
    expect(screen.queryByRole('region', { name: /Expense with no receipt/ })).toBeNull();
    await user.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('region', { name: /Expense with no receipt/ })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 6500));
    expect(api.count(`DELETE /v1/expenses/${E1}`)).toBe(0);
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_undone', { rule: 'r4', record_kind: 'expense', undid: 'delete' });
    expect(trackBooksCheck).not.toHaveBeenCalledWith('books_check_record_deleted', expect.anything());
  }, 15_000);

  it('a held delete goes as the tab closes (keepalive)', async () => {
    const { user, api } = portal(CHECK, { [`DELETE /v1/expenses/${E1}`]: () => new Response(null, { status: 204 }) });
    const dialog = await openBezeq(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Delete' }));
    await user.click(within(dialog).getAllByRole('button', { name: 'Delete' }).at(-1)!);
    await screen.findByText('Expense deleted');
    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(api.count(`DELETE /v1/expenses/${E1}`)).toBe(1));
    const sent = api.fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE');
    expect((sent?.[1] as RequestInit).keepalive).toBe(true);
  });
});

describe("an accountant's client book (no profile open)", () => {
  const STUDIO = '55555555-5555-4555-8555-555555555555';
  it('the report renders and a record opens read-only', async () => {
    const asAccountant = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
    const client = { profileId: STUDIO, name: 'Studio', ownerName: 'Rana Haddad', sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, ownerEmail: null, ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, canWrite: false } as unknown as AccountantClient;
    stubApi({
      'GET /v1/me': () => ok({ ...asAccountant, booksCheck: { access: 'full' }, user: { ...asAccountant.user, roles: { business: false, accountant: true } }, clients: [client] }),
      ...emptyProfileRoutes(),
      'GET /v1/billing': () => ok({ configured: false }),
      'GET /v1/clients': () => ok({ items: [client] }),
      'GET /v1/expense-categories': () => ok({ items: [] }),
      'GET /v1/vendors': () => ok({ items: [] }),
      'GET /v1/books-check/latest': latest,
      [`GET /v1/expenses/${E1}`]: () => ok(bezeq),
    });
    const { user } = renderPortal(`/client-books/${STUDIO}/check`);
    const dialog = await openBezeq(user);
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});
