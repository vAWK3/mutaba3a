import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { ExpenseReceipt, ReceiptCheck, ReceiptListItem } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-1053/1054: a receipt the books check matched asks one question first (layout C); a copy and a pair ask theirs. */

const rid = (n: number) => `b0000000-0000-4000-8000-00000000000${n}`;
const eid = (n: number) => `e0000000-0000-4000-8000-00000000000${n}`;
const CAT = 'c0000000-0000-4000-8000-00000000000a';
const FINDING = 'f0000000-0000-4000-8000-000000000001';
const BASE = `/p/${ORG_A}/expenses/receipts`;
const STORAGE = 'https://storage.googleapis.com/qa-bucket';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
});

const base = (id: string, over: Partial<ReceiptListItem> = {}): ReceiptListItem => ({
  id, expenseId: null, filename: `${id.slice(-1)}.pdf`, mimeType: 'application/pdf', sizeBytes: 1000, status: 'READY', filingStatus: 'TO_REVIEW', receivedOn: '2026-10-24',
  suggested: null, approved: null, approvedAt: null, version: 1, uploadedByUserId: null, createdAt: '2026-10-24T09:00:00Z', completedAt: '2026-10-24T09:00:01Z', uploadBatchId: null, reading: null, expense: null, ...over,
});
const plain = (item: ReceiptListItem): ExpenseReceipt => {
  const copy: Partial<ReceiptListItem> = { ...item };
  delete copy.expense;
  return copy as ExpenseReceipt;
};

const receiptSubject = (n: number, over: Record<string, unknown> = {}) => ({ id: rid(n), vendorName: 'AWS', totalMinor: '2999', currency: 'USD', date: '2026-11-05', time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: 'invoice', mimeType: 'application/pdf', hasPreview: false, ...over });
const expenseSubject = (n: number, vendor = 'AWS', amountMinor = '11152') => ({ id: eid(n), vendorName: vendor, amountMinor, currency: 'ILS', occurredOn: '2026-11-06', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false });

const matchCheck = (candidates: number[], confidence: 'EXACT' | 'SUGGESTED' = 'EXACT'): ReceiptCheck => ({
  rule: 'R5', findingId: FINDING, confidence, action: 'FILE_ONTO', receiptIds: [rid(1)], role: null,
  candidates: candidates.map((n, i) => ({ expenseId: eid(n), score: 1 - i / 10, amountMatch: 'conversion' as const })),
  subjects: { receipts: { [rid(1)]: receiptSubject(1) } as never, expenses: Object.fromEntries(candidates.map((n) => [eid(n), expenseSubject(n, n === 1 ? 'AWS' : 'Bezeq', n === 1 ? '11152' : '11990')])) as never },
});

function portal(path: string, world: { receipts: ReceiptListItem[]; checks?: Record<string, ReceiptCheck[]>; routes?: Record<string, Handler>; writable?: boolean }) {
  const items = world.receipts.map((r) => (world.checks?.[r.id] ? { ...r, checks: world.checks[r.id] } : r));
  const detail = (r: ReceiptListItem) => ({ ...plain(r), vendorDefaults: null, allocationNumberExpected: false, ...(world.checks?.[r.id] ? { checks: world.checks[r.id] } : {}) });
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write' } })])),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [{ id: CAT, name: 'Office', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: items.length, filed: 0 }),
    'GET /v1/receipts': () => ok({ items, nextCursor: null }),
    ...Object.fromEntries(items.map((r) => [`GET /v1/receipts/${r.id}`, () => ok(detail(r))])),
    ...Object.fromEntries(items.map((r) => [`GET /v1/receipts/${r.id}/download`, () => ok({ url: `${STORAGE}/${r.id}`, expiresAt: '2099-01-01T00:00:00Z', filename: r.filename, mimeType: r.mimeType })])),
    ...world.routes,
  };
  return { ...renderPortal(path), api: stubApi(routes) };
}

const applied = () => ok({ finding: { id: FINDING, status: 'APPLIED' }, affected: { receipts: [], expenses: [] } });
const stale = (reason: 'CHANGED' | 'NOT_OPEN') => fail(409, 'BOOKS_CHECK_STALE', { reason });
const two = [base(rid(1)), base(rid(2))];

describe('R5: Is it this expense?', () => {
  it('asks first with the expense, the chip and the cause; Yes files it (no body for the top one), toasts Undo and moves on', async () => {
    const { user, router, api } = portal(`${BASE}/${rid(1)}`, { receipts: two, checks: { [rid(1)]: [matchCheck([1])] }, routes: { [`POST /v1/books-check/findings/${FINDING}/apply`]: applied } });
    const card = await screen.findByTestId('review-match');
    expect(within(card).getByRole('heading', { name: 'Is it this expense?' })).toBeInTheDocument();
    expect(within(card).getByText('Exact')).toBeInTheDocument();
    expect(within(card).getByText('By recorded conversion')).toBeInTheDocument();
    expect(within(card).getByText('AWS')).toBeInTheDocument();
    // asking first: the form is not on the screen
    expect(screen.queryByLabelText(/Amount/)).toBeNull();
    await user.click(within(card).getByRole('button', { name: 'Yes, file onto it' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${BASE}/${rid(2)}`));
    const call = api.calls.find((c) => c.url.pathname === `/v1/books-check/findings/${FINDING}/apply`)!;
    expect(call.body).toBeUndefined();
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
    expect(await screen.findByText('Filed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('Undo asks the server to undo, checks again and brings the receipt back with its question', async () => {
    const { user, router, api } = portal(`${BASE}/${rid(1)}`, {
      receipts: two,
      checks: { [rid(1)]: [matchCheck([1])] },
      routes: {
        [`POST /v1/books-check/findings/${FINDING}/apply`]: applied,
        [`POST /v1/books-check/findings/${FINDING}/undo`]: () => ok({ undone: true }),
        'POST /v1/books-check/runs': () => ok({ run: { id: 'r' } }, 201),
        'GET /v1/books-check/latest': () => ok({ access: 'full', nextPlan: null, run: null, running: false, findings: [] }),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Yes, file onto it' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${BASE}/${rid(2)}`));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${BASE}/${rid(1)}`));
    expect(api.count(`POST /v1/books-check/findings/${FINDING}/undo`)).toBe(1);
    expect(api.count('POST /v1/books-check/runs')).toBe(1);
    expect(await screen.findByText('Undone')).toBeInTheDocument();
  });

  it('three candidates page side to side; Yes files the one shown (expenseId in the body)', async () => {
    const { user, api } = portal(`${BASE}/${rid(1)}`, { receipts: two, checks: { [rid(1)]: [matchCheck([2, 3, 4], 'SUGGESTED')] }, routes: { [`POST /v1/books-check/findings/${FINDING}/apply`]: applied } });
    const card = await screen.findByTestId('review-match');
    expect(within(card).getByText('Possible')).toBeInTheDocument();
    expect(within(card).getByText('1 of 3')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Previous match' })).toBeDisabled();
    await user.click(within(card).getByRole('button', { name: 'Next match' }));
    expect(within(card).getByText('2 of 3')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Yes, file onto it' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === `/v1/books-check/findings/${FINDING}/apply`)).toBe(true));
    expect(api.calls.find((c) => c.url.pathname === `/v1/books-check/findings/${FINDING}/apply`)!.body).toEqual({ expenseId: eid(3) });
  });

  it('the arrow keys page too', async () => {
    portal(`${BASE}/${rid(1)}`, { receipts: two, checks: { [rid(1)]: [matchCheck([2, 3], 'SUGGESTED')] } });
    const pager = await screen.findByRole('group', { name: /Match 1 of 2/ });
    fireEvent.keyDown(pager, { key: 'ArrowRight' });
    expect(await screen.findByText('2 of 2')).toBeInTheDocument();
  });

  it('No opens today\'s form with one recall line and no warning; Approve files a new expense, no apply call', async () => {
    const { user, api } = portal(`${BASE}/${rid(1)}`, {
      receipts: two,
      checks: { [rid(1)]: [matchCheck([1])] },
      routes: { [`POST /v1/receipts/${rid(1)}/approve`]: () => ok({}, 201) },
    });
    await user.click(await screen.findByRole('button', { name: 'No, new expense' }));
    expect(await screen.findByLabelText(/Amount/)).toBeInTheDocument();
    const recall = screen.getByTestId('review-match-recall');
    expect(within(recall).getByText('Exact')).toBeInTheDocument();
    expect(recall).toHaveTextContent(/AWS/);
    expect(screen.queryByTestId('review-match')).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve and file' })).toBeInTheDocument();
    // Show match goes back to the question
    await user.click(within(recall).getByRole('button', { name: 'Show match' }));
    expect(await screen.findByTestId('review-match')).toBeInTheDocument();
    expect(api.count(`POST /v1/books-check/findings/${FINDING}/apply`)).toBe(0);
  });

  it('409 changed since the check: the chip says so and Yes becomes Check again', async () => {
    const { user, api } = portal(`${BASE}/${rid(1)}`, {
      receipts: two,
      checks: { [rid(1)]: [matchCheck([1])] },
      routes: { [`POST /v1/books-check/findings/${FINDING}/apply`]: () => stale('CHANGED'), 'POST /v1/books-check/runs': () => ok({ run: { id: 'r' } }, 201), 'GET /v1/books-check/latest': () => ok({ access: 'full', nextPlan: null, run: null, running: false, findings: [] }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Yes, file onto it' }));
    const card = screen.getByTestId('review-match');
    expect(await within(card).findByText('Changed since the check')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Yes, file onto it' })).toBeNull();
    await user.click(within(card).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
  });

  it('offline: the question stays readable, the buttons that need the server are off', async () => {
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    portal(`${BASE}/${rid(1)}`, { receipts: two, checks: { [rid(1)]: [matchCheck([1])] } });
    const card = await screen.findByTestId('review-match');
    expect(within(card).getByText("You’re offline.")).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Yes, file onto it' })).toBeDisabled();
  });
});

describe('R1 and R2', () => {
  const copyCheck: ReceiptCheck = {
    rule: 'R1', findingId: FINDING, confidence: 'EXACT', action: 'DELETE_COPY', receiptIds: [rid(1), rid(2)], role: 'copy',
    subjects: { receipts: { [rid(1)]: receiptSubject(1), [rid(2)]: receiptSubject(2, { filingStatus: 'FILED', expenseId: eid(1) }) } as never, expenses: { [eid(1)]: expenseSubject(1) } as never },
  };

  it('a copy shows the original and its expense; Delete copy applies and has Undo', async () => {
    const { user, api } = portal(`${BASE}/${rid(1)}`, { receipts: two, checks: { [rid(1)]: [copyCheck] }, routes: { [`POST /v1/books-check/findings/${FINDING}/apply`]: applied } });
    const card = await screen.findByTestId('review-match');
    expect(within(card).getByRole('heading', { name: 'This file was uploaded before' })).toBeInTheDocument();
    expect(within(card).getByText('Original')).toBeInTheDocument();
    expect(within(card).getByText('Filed on')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Open original' })).toHaveAttribute('href', `${BASE}/${rid(2)}`);
    await user.click(within(card).getByRole('button', { name: 'Delete copy' }));
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${FINDING}/apply`)).toBe(1));
    expect(await screen.findByText('Copy deleted')).toBeInTheDocument();
  });

  it('Dismiss on a copy hides the question, shows today\'s form and has Undo (restore)', async () => {
    const { user, api } = portal(`${BASE}/${rid(1)}`, {
      receipts: two,
      checks: { [rid(1)]: [copyCheck] },
      routes: { [`POST /v1/books-check/findings/${FINDING}/dismiss`]: () => ok({ finding: { id: FINDING, status: 'DISMISSED' } }), [`POST /v1/books-check/findings/${FINDING}/restore`]: () => ok({ finding: { id: FINDING, status: 'OPEN' } }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(await screen.findByLabelText(/Amount/)).toBeInTheDocument();
    expect(screen.queryByTestId('review-match-recall')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByTestId('review-match')).toBeInTheDocument();
    expect(api.count(`POST /v1/books-check/findings/${FINDING}/restore`)).toBe(1);
  });

  it('the kept original asks nothing', async () => {
    portal(`${BASE}/${rid(2)}`, { receipts: two, checks: { [rid(2)]: [{ ...copyCheck, role: 'original' }] } });
    expect(await screen.findByLabelText(/Amount/)).toBeInTheDocument();
    expect(screen.queryByTestId('review-match')).toBeNull();
  });

  const pairCheck = (otherFiled: boolean): ReceiptCheck => ({
    rule: 'R2', findingId: FINDING, confidence: 'EXACT', action: 'FILE_TOGETHER', receiptIds: [rid(1), rid(2)], role: 'invoice',
    subjects: { receipts: { [rid(1)]: receiptSubject(1, { documentNumber: 'UESWCH-00020' }), [rid(2)]: receiptSubject(2, { kind: 'receipt', documentNumber: 'UESWCH-00020', ...(otherFiled ? { filingStatus: 'FILED', expenseId: eid(9) } : {}) }) } as never, expenses: {} },
  });

  it('a pair with nothing filed: Record as one expense opens the form; Approve files the other with it (fileWith) and offers Undo', async () => {
    let body: unknown;
    const { user } = portal(`${BASE}/${rid(1)}`, {
      receipts: two,
      checks: { [rid(1)]: [pairCheck(false)] },
      routes: { [`POST /v1/receipts/${rid(1)}/approve`]: (r) => { body = r.body; return ok({ expense: { id: eid(5) }, receipt: plain(base(rid(1))) }, 201); } },
    });
    const card = await screen.findByTestId('review-match');
    expect(within(card).getByRole('heading', { name: 'Two documents, one payment' })).toBeInTheDocument();
    expect(within(card).getByText('Same number · UESWCH-00020')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Record as one expense' }));
    await user.type(await screen.findByLabelText(/Amount/), '10.00');
    await user.selectOptions(screen.getByLabelText(/Category/), CAT);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(body).toBeTruthy());
    expect(body).toMatchObject({ fileWith: [rid(2)] });
    expect(await screen.findByText('Recorded as one expense')).toBeInTheDocument();
  });

  it('a pair with one already filed: the button files this one onto that expense through apply', async () => {
    const { user, api } = portal(`${BASE}/${rid(1)}`, { receipts: two, checks: { [rid(1)]: [pairCheck(true)] }, routes: { [`POST /v1/books-check/findings/${FINDING}/apply`]: applied } });
    await user.click(await screen.findByRole('button', { name: 'File onto expense' }));
    await waitFor(() => expect(api.count(`POST /v1/books-check/findings/${FINDING}/apply`)).toBe(1));
  });
});

describe('what asks nothing', () => {
  it('R3 only, or no checks: today\'s review', async () => {
    portal(`${BASE}/${rid(1)}`, { receipts: two, checks: { [rid(1)]: [{ rule: 'R3', findingId: FINDING, confidence: 'EXACT', action: 'REVIEW', receiptIds: [rid(1)] }] } });
    expect(await screen.findByLabelText(/Amount/)).toBeInTheDocument();
    expect(screen.queryByTestId('review-match')).toBeNull();
    expect(screen.queryByTestId('review-match-teaser')).toBeNull();
  });

  it('a free or trial plan sees the kind and the paid note above today\'s form, and never an expense', async () => {
    portal(`${BASE}/${rid(1)}`, { receipts: two, checks: { [rid(1)]: [{ rule: 'R5' }] } });
    const teaser = await screen.findByTestId('review-match-teaser');
    expect(teaser).toHaveTextContent('Matching expense found');
    expect(teaser).toHaveTextContent('On paid plans');
    expect(within(teaser).getByRole('button', { name: 'See plans' })).toBeInTheDocument();
    expect(await screen.findByLabelText(/Amount/)).toBeInTheDocument();
    expect(screen.queryByTestId('review-match')).toBeNull();
  });
});

describe('the library chip', () => {
  it('names the kind on the card of a receipt to review (words, not colour); none on a plain one, a kept original or R3', async () => {
    const copy: ReceiptCheck = { rule: 'R1', findingId: FINDING, confidence: 'EXACT', receiptIds: [rid(2), rid(3)], role: 'copy', subjects: { receipts: { [rid(3)]: receiptSubject(3) } as never, expenses: {} } };
    portal(BASE, {
      receipts: [base(rid(1)), base(rid(2)), base(rid(3)), base(rid(4))],
      checks: { [rid(1)]: [matchCheck([1])], [rid(2)]: [copy], [rid(3)]: [{ ...copy, role: 'original' }], [rid(4)]: [{ rule: 'R3', findingId: FINDING }] },
    });
    const grid = await screen.findByRole('list', { name: 'Receipts' });
    await waitFor(() => expect(within(grid).getAllByRole('listitem')).toHaveLength(4));
    const flagOf = (n: number) => grid.querySelector(`[data-receipt-id="${rid(n)}"] [data-books-check-flag]`)?.textContent ?? null;
    expect(flagOf(1)).toBe('Exact match');
    expect(flagOf(2)).toBe('Copy');
    expect(flagOf(3)).toBeNull();
    expect(flagOf(4)).toBeNull();
  });

  it('a free or trial plan\'s card shows the kind words', async () => {
    portal(BASE, { receipts: [base(rid(1))], checks: { [rid(1)]: [{ rule: 'R2' }] } });
    const grid = await screen.findByRole('list', { name: 'Receipts' });
    await waitFor(() => expect(grid.querySelector('[data-books-check-flag]')?.textContent).toBe('Another document for this payment'));
  });
});
