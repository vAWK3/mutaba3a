import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { BooksCheckFinding, BooksCheckLatest, BooksCheckSubjects, HostedProfile, Me } from '../../api/client';
import { resetBatches } from '../../data/booksCheckBatch';
import { resetHeldDeletes } from '../../data/heldExpenseDelete';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

const { trackBooksCheck } = vi.hoisted(() => ({ trackBooksCheck: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackBooksCheck }));

/**
 * MUT-2091 (epic MUT-2086, pick B): every row's pane has its records (each opens its drawer over the page), one next
 * step and Ignore. A save or delete in a drawer re-checks the row; R2's receipts can be taken out of their group.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const R = (n: number) => uuid(100 + n);
const E = (n: number) => uuid(200 + n);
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

const run = { id: uuid(1), trigger: 'ON_DEMAND', status: 'DONE', startedAt: '2026-12-02T14:30:00Z', finishedAt: '2026-12-02T14:32:00Z', counts: { byRule: { R2: 1, R4: 1 }, exact: 0, suggested: 2 } } as const;

const receiptSubject = (n: number, documentNumber = 'INV-2207') => ({ id: R(n), vendorName: 'Namecheap', totalMinor: '4600', currency: 'USD', date: '2026-11-20', time: null, documentNumber, filingStatus: 'TO_REVIEW', expenseId: null, kind: 'receipt', mimeType: 'application/pdf', hasPreview: false }) as const;
const subjects: BooksCheckSubjects = {
  receipts: { [R(1)]: receiptSubject(1), [R(2)]: receiptSubject(2), [R(3)]: receiptSubject(3) },
  expenses: {
    [E(1)]: { id: E(1), vendorName: 'Bezeq', amountMinor: '11990', currency: 'ILS', occurredOn: '2026-11-09', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
    [E(2)]: { id: E(2), vendorName: 'Namecheap', amountMinor: '4600', currency: 'USD', occurredOn: '2026-11-20', occurredTime: null, categoryId: null, hasReceipt: true, postedByBill: false },
  },
};

const noReceipt: BooksCheckFinding = { id: uuid(301), rule: 'R4', confidence: 'SUGGESTED', action: 'NONE', actionArgs: { expenseId: E(1) }, receiptIds: [], expenseIds: [E(1)], candidates: [], subjectOn: '2026-11-09', status: 'OPEN' };
const group = (receiptIds: string[], expenseId: string | null): BooksCheckFinding => ({
  id: uuid(302), rule: 'R2', confidence: 'SUGGESTED', action: 'FILE_TOGETHER', actionArgs: { receiptIds, expenseId }, receiptIds, expenseIds: expenseId ? [expenseId] : [], candidates: [], subjectOn: '2026-11-20', status: 'OPEN',
});

const bezeq = { id: E(1), occurredOn: '2026-11-09', amount: '119.90', currency: 'ILS', title: null, vendor: 'Bezeq', categoryId: 'cat-1', customerId: null, projectId: null, notes: null, createdByUserId: 'u1', version: 3, createdAt: '', updatedAt: '', receipts: [] };

function portal(findings: BooksCheckFinding[], world: { routes?: Record<string, Handler>; readOnly?: boolean; subjects?: BooksCheckSubjects } = {}) {
  const profileOver: Partial<HostedProfile> = { access: { payments: 'read', expenses: 'read-write', capture: 'read-write' } };
  if (world.readOnly) profileOver.billing = { state: 'READ_ONLY', source: 'SUBSCRIPTION', until: null } as never;
  const base = me([profile(profileOver)]);
  const account: Me = { ...base, booksCheck: { access: 'full' }, ...(world.readOnly ? { billingStanding: 'read-only' as never } : {}) };
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [{ id: 'cat-1', name: 'Phone', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 3, filed: 0 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    'GET /v1/books-check/latest': () => ok<BooksCheckLatest>({ access: 'full', window: 'M3', nextPlan: null, run, running: false, findings, dismissed: [], subjects: world.subjects ?? subjects }),
    'POST /v1/books-check/runs': () => ok({ run }, 202),
    [`GET /v1/expenses/${E(1)}`]: () => ok(bezeq),
    ...world.routes,
  });
  return { ...renderPortal(CHECK), api };
}

const pane = () => screen.getByRole('complementary');

describe('records open over the page (R4)', () => {
  it('the expense opens in its drawer; the group says what it asks', async () => {
    const { user } = portal([noReceipt]);
    const list = await screen.findByRole('region', { name: /Expense with no receipt/ });
    expect(within(list).getByText("Add what's missing")).toBeInTheDocument();
    await user.click(within(pane()).getByRole('button', { name: /^Open Expense: Bezeq/ }));
    expect(await screen.findByRole('dialog', { name: 'Edit expense' })).toBeInTheDocument();
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_opened', { rule: 'r4', record_kind: 'expense', read_only: 'false' });
  });

  it('a save re-checks the row and says Saved', async () => {
    const { user, api } = portal([noReceipt], { routes: { [`PATCH /v1/expenses/${E(1)}`]: () => ok({ ...bezeq, amount: '120.00', version: 4 }) } });
    await user.click(await screen.findByRole('button', { name: /^Open Expense: Bezeq/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit expense' });
    const amount = await within(dialog).findByLabelText(/Amount/);
    await user.clear(amount);
    await user.type(amount, '120.00');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.count(`PATCH /v1/expenses/${E(1)}`)).toBe(1));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_edited', { rule: 'r4', record_kind: 'expense', changed: 'amount' });
  });

  it('Delete keeps its confirm; the delete is held behind Undo (MUT-2206), then sent and the row re-checks', async () => {
    const { user, api } = portal([noReceipt], { routes: { [`DELETE /v1/expenses/${E(1)}`]: () => new Response(null, { status: 204 }) } });
    await user.click(await screen.findByRole('button', { name: /^Open Expense: Bezeq/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit expense' });
    await user.click(await within(dialog).findByRole('button', { name: 'Delete' }));
    expect(api.count(`DELETE /v1/expenses/${E(1)}`)).toBe(0);
    await user.click(within(dialog).getAllByRole('button', { name: 'Delete' }).at(-1)!);
    expect(await screen.findByText('Expense deleted')).toBeInTheDocument();
    expect(api.count(`DELETE /v1/expenses/${E(1)}`)).toBe(0);
    await waitFor(() => expect(api.count(`DELETE /v1/expenses/${E(1)}`)).toBe(1), { timeout: 8000 });
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_deleted', { rule: 'r4', record_kind: 'expense' });
  }, 15_000);

  it('read-only: the record opens to be read, with no Save, no Delete and no next step', async () => {
    const { user } = portal([noReceipt], { readOnly: true });
    await user.click(await screen.findByRole('button', { name: /^Open Expense: Bezeq/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit expense' });
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(within(pane()).queryByRole('button', { name: 'Ignore' })).toBeNull();
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_opened', { rule: 'r4', record_kind: 'expense', read_only: 'true' });
  });

  it('a record deleted since the check says Deleted and opens nothing (MUT-2089)', async () => {
    portal([noReceipt], { subjects: { receipts: subjects.receipts, expenses: {} } });
    expect(await within(await screen.findByRole('complementary')).findByText('Deleted')).toBeInTheDocument();
    expect(within(pane()).queryByRole('button', { name: /^Open Expense/ })).toBeNull();
    expect(within(pane()).getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });
});

describe('Remove takes a receipt out of a same-number group (R2)', () => {
  it('with an expense to file onto: the line leaves at once, Undo puts it back, and the fix files the rest', async () => {
    const filed = group([R(1), R(2), R(3)], E(2));
    const { user, api } = portal([filed], { routes: { [`POST /v1/books-check/findings/${filed.id}/apply`]: () => ok({ finding: { ...filed, status: 'APPLIED' }, affected: { receipts: [], expenses: [] } }) } });
    await screen.findByRole('complementary');
    expect(within(pane()).getAllByRole('button', { name: /^Remove Namecheap/ })).toHaveLength(3);
    await user.click(within(pane()).getAllByRole('button', { name: /^Remove Namecheap/ })[2]!);
    expect(await screen.findByText('Removed from the group')).toBeInTheDocument();
    expect(within(pane()).getAllByRole('button', { name: /^Open Receipt/ })).toHaveLength(2);
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_removed', { rule: 'r2', left: 'two' });
    await user.click(within(pane()).getByRole('button', { name: 'File onto expense' }));
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${filed.id}/apply`)).toBe(1));
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/apply'))?.body).toEqual({ excludeReceiptIds: [R(3)] });
  });

  it('Undo brings the removed receipt back into the group', async () => {
    const { user } = portal([group([R(1), R(2), R(3)], E(2))]);
    await screen.findByRole('complementary');
    await user.click(within(pane()).getAllByRole('button', { name: /^Remove Namecheap/ })[0]!);
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(pane()).getAllByRole('button', { name: /^Open Receipt/ })).toHaveLength(3));
  });

  it('two receipts and no expense: Remove leaves nothing to group, so the row is ignored (Undo restores it)', async () => {
    const pair = group([R(1), R(2)], null);
    const { user, api } = portal([pair], {
      routes: {
        [`POST /v1/books-check/findings/${pair.id}/dismiss`]: () => ok({ finding: { ...pair, status: 'DISMISSED' } }),
        [`POST /v1/books-check/findings/${pair.id}/restore`]: () => ok({ finding: pair }),
      },
    });
    await screen.findByRole('complementary');
    await user.click(within(pane()).getAllByRole('button', { name: /^Remove Namecheap/ })[1]!);
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${pair.id}/dismiss`)).toBe(1));
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_removed', { rule: 'r2', left: 'one' });
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${pair.id}/restore`)).toBe(1));
  });

  it('read-only: no Remove', async () => {
    portal([group([R(1), R(2), R(3)], E(2))], { readOnly: true });
    await screen.findByRole('complementary');
    expect(within(pane()).queryByRole('button', { name: /^Remove/ })).toBeNull();
  });
});

describe('a receipt opens in the review drawer over the page', () => {
  const receiptDetail = (id: string) => ({
    id, expenseId: null, filename: 'namecheap.pdf', mimeType: 'application/pdf', sizeBytes: 1000, status: 'READY', filingStatus: 'TO_REVIEW', receivedOn: '2026-11-20',
    suggested: null, approved: null, approvedAt: null, version: 1, uploadedByUserId: null, createdAt: '2026-11-20T09:00:00Z', completedAt: '2026-11-20T09:00:01Z', uploadBatchId: null, reading: null, vendorDefaults: null, allocationNumberExpected: false,
  });

  it('Delete keeps its confirm; the receipt goes and the row re-checks', async () => {
    const { user, api } = portal([group([R(1), R(2), R(3)], E(2))], {
      routes: {
        [`GET /v1/receipts/${R(1)}`]: () => ok(receiptDetail(R(1))),
        [`GET /v1/receipts/${R(1)}/download`]: () => ok({ url: 'https://storage.test/r1', expiresAt: '2099-01-01T00:00:00Z', filename: 'namecheap.pdf', mimeType: 'application/pdf' }),
        [`DELETE /v1/receipts/${R(1)}`]: () => new Response(null, { status: 204 }),
      },
    });
    await screen.findByRole('complementary');
    await user.click(within(pane()).getAllByRole('button', { name: /^Open Receipt: Namecheap/ })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Review document' });
    expect(trackBooksCheck).toHaveBeenCalledWith('books_check_record_opened', { rule: 'r2', record_kind: 'receipt', read_only: 'false' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await within(dialog).findByText('Delete this receipt?')).toBeInTheDocument();
    await user.click(within(dialog).getAllByRole('button', { name: 'Delete' }).at(-1)!);
    expect(await screen.findByText('Receipt deleted')).toBeInTheDocument();
    expect(api.count(`DELETE /v1/receipts/${R(1)}`)).toBe(1);
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
  });
});
