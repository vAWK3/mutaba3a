import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '../../api/client';
import { fail, me, ok, profile, stubApi } from '../../__tests__/harness';
import {
  INBOX_POLL_MAX_MS,
  INBOX_POLL_MS,
  INBOX_POLL_SLOW_MS,
  fileStateOf,
  inboxMayShow,
  incomeInvoicesKey,
  isInboxOff,
  pollIntervalOf,
  useApproveIncomeInvoices,
  useIncomeInvoiceList,
  usePatchIncomeInvoice,
} from '../incomeInvoiceQueries';
import { invoiceItem } from './invoiceInbox.fixtures';

const P = '11111111-1111-4111-8111-111111111111';

afterEach(() => vi.unstubAllGlobals());

function wrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const Wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, Wrap };
}

describe('inboxMayShow (AC1, 1a)', () => {
  const withInbox = me();
  withInbox.user.features = ['invoice_inbox'];
  const business = profile({ type: 'BUSINESS', owned: true, writerOfRecord: null });

  it("asks only for an owner's Business profile, signed in, with the feature on", () => {
    expect(inboxMayShow(withInbox, business, false)).toBe(true);
    expect(inboxMayShow(withInbox, business, true)).toBe(false);
    expect(inboxMayShow(me(), business, false)).toBe(false);
    expect(inboxMayShow(null, business, false)).toBe(false);
    expect(inboxMayShow(withInbox, { ...business, type: 'PERSONAL' }, false)).toBe(false);
    expect(inboxMayShow(withInbox, { ...business, owned: false }, false)).toBe(false);
    expect(inboxMayShow(withInbox, { ...business, writerOfRecord: 'MALAFAT' }, false)).toBe(false);
    expect(inboxMayShow(withInbox, { ...business, managedInMalafat: true }, false)).toBe(false);
  });

  it('opens on a Malafat-synced profile whose money MTB3A owns (MUT-1899, ADR-662 d7), and only for its owner', () => {
    const switched = { ...business, managedInMalafat: true, moneyInMtb3a: true };
    expect(inboxMayShow(withInbox, switched, false)).toBe(true);
    expect(inboxMayShow(withInbox, { ...switched, owned: false }, false)).toBe(false);
    expect(inboxMayShow(withInbox, { ...switched, writerOfRecord: 'MALAFAT' }, false)).toBe(false);
    expect(inboxMayShow(withInbox, { ...business, managedInMalafat: true, moneyInMtb3a: false }, false)).toBe(false);
  });

  it('reads 403, 404 and 503 as off; anything else keeps the tab', () => {
    expect(isInboxOff(new ApiError(404, 'NOT_FOUND', 'x'))).toBe(true);
    expect(isInboxOff(new ApiError(403, 'FORBIDDEN', 'x', { reason: 'PROFILE_KIND_NOT_ALLOWED' }))).toBe(true);
    expect(isInboxOff(new ApiError(503, 'UNKNOWN', 'x'))).toBe(true);
    expect(isInboxOff(new ApiError(500, 'UNKNOWN', 'x'))).toBe(false);
    expect(isInboxOff(new ApiError(0, 'NETWORK', 'x'))).toBe(false);
  });
});

describe('pollIntervalOf', () => {
  it('polls every 3 s, every 10 s after 30 s, and stops after 5 minutes', () => {
    expect(pollIntervalOf(null, 0)).toBe(false);
    expect(pollIntervalOf(0, 1_000)).toBe(INBOX_POLL_MS);
    expect(pollIntervalOf(0, 30_000)).toBe(INBOX_POLL_SLOW_MS);
    expect(pollIntervalOf(0, INBOX_POLL_MAX_MS)).toBe(false);
  });
});

describe('fileStateOf', () => {
  it('tells checking, removed and failed apart', () => {
    expect(fileStateOf({ data: { url: 'u' }, isError: false, error: null })).toBe('ready');
    expect(fileStateOf({ isError: false, error: null })).toBe('loading');
    expect(fileStateOf({ isError: true, error: new ApiError(422, 'VALIDATION_FAILED', 'x', { reason: 'ATTACHMENT_NOT_READY' }) })).toBe('checking');
    expect(fileStateOf({ isError: true, error: new ApiError(404, 'NOT_FOUND', 'x') })).toBe('removed');
    expect(fileStateOf({ isError: true, error: new ApiError(500, 'UNKNOWN', 'x') })).toBe('failed');
  });
});

describe('useIncomeInvoiceList', () => {
  it('loads To review a 100 at a time until the last page, with the day totals', async () => {
    const page = (n: number, cursor: string | null) => ({
      items: Array.from({ length: n }, (_, i) => invoiceItem({ id: `${cursor ?? 'last'}-${i}` })),
      nextCursor: cursor,
      dailyGroups: cursor === 'c1' ? [{ key: 'daily:2026-12-03:ILS', date: '2026-12-03', currency: 'ILS', count: 1, totalMinor: '1', complete: true }] : [],
    });
    const api = stubApi({
      'GET /v1/income-invoices': ({ url }) => ok(url.searchParams.get('cursor') === 'c1' ? page(30, null) : page(100, 'c1')),
    });
    const { Wrap } = wrapper();
    const { result } = renderHook(() => useIncomeInvoiceList(P, 'to-review'), { wrapper: Wrap });
    await waitFor(() => expect(result.current.list?.items).toHaveLength(130));
    expect(result.current.list?.dailyGroups).toHaveLength(1);
    const asked = api.calls.filter((c) => c.url.pathname === '/v1/income-invoices');
    expect(asked.map((c) => [c.url.searchParams.get('status'), c.url.searchParams.get('limit'), c.url.searchParams.get('cursor')])).toEqual([
      ['TO_REVIEW', '100', null],
      ['TO_REVIEW', '100', 'c1'],
    ]);
    expect(result.current.hasNextPage).toBe(false);
  });

  it('asks the server for ALL in the All view, 50 a page, with Show more', async () => {
    const api = stubApi({ 'GET /v1/income-invoices': () => ok({ items: [invoiceItem({ status: 'APPROVED' })], nextCursor: 'n', dailyGroups: [] }) });
    const { Wrap } = wrapper();
    const { result } = renderHook(() => useIncomeInvoiceList(P, 'all'), { wrapper: Wrap });
    await waitFor(() => expect(result.current.list?.items).toHaveLength(1));
    expect(api.calls[0]!.url.searchParams.get('status')).toBe('ALL');
    expect(api.calls[0]!.url.searchParams.get('limit')).toBe('50');
    expect(result.current.hasNextPage).toBe(true);
  });

  it('polls while an item is read and asks the counts again once it is done', async () => {
    let reads = 0;
    stubApi({
      'GET /v1/income-invoices': () => {
        reads += 1;
        return ok({ items: [invoiceItem({ reading: reads < 2 ? 'pending' : 'done' })], nextCursor: null, dailyGroups: [] });
      },
    });
    const { Wrap, queryClient } = wrapper();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = renderHook(() => useIncomeInvoiceList(P, 'to-review'), { wrapper: Wrap });
    await waitFor(() => expect(result.current.list?.items[0]?.reading).toBe('pending'));
    await waitFor(() => expect(result.current.list?.items[0]?.reading).toBe('done'), { timeout: INBOX_POLL_MS + 2_000 });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: incomeInvoicesKey(P, 'counts') });
  });
});

describe('usePatchIncomeInvoice', () => {
  it('sends If-Match with the version and only the changed field, and stores the answer', async () => {
    const item = invoiceItem({ version: 4 });
    const api = stubApi({ [`PATCH /v1/income-invoices/${item.id}`]: () => ok({ ...item, version: 5, fields: { ...item.fields, number: '9' } }) });
    const { Wrap, queryClient } = wrapper();
    const { result } = renderHook(() => usePatchIncomeInvoice(P), { wrapper: Wrap });
    await act(() => result.current.mutateAsync({ item, patch: { number: '9' } }));
    expect(api.calls[0]!.headers.get('If-Match')).toBe('4');
    expect(api.calls[0]!.body).toEqual({ number: '9' });
    expect(queryClient.getQueryData<typeof item>(incomeInvoicesKey(P, 'one', item.id))?.version).toBe(5);
  });

  it('refetches the inbox on a stale version and rejects', async () => {
    const item = invoiceItem();
    stubApi({ [`PATCH /v1/income-invoices/${item.id}`]: () => fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH', currentVersion: 2 }) });
    const { Wrap, queryClient } = wrapper();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = renderHook(() => usePatchIncomeInvoice(P), { wrapper: Wrap });
    await expect(act(() => result.current.mutateAsync({ item, patch: { number: '9' } }))).rejects.toBeInstanceOf(ApiError);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: incomeInvoicesKey(P, 'list') });
  });
});

describe('useApproveIncomeInvoices', () => {
  it('sends the batches one after another, each with its own key, then the moves, and reports progress', async () => {
    const order: string[] = [];
    const api = stubApi({
      'POST /v1/income-invoices/approve': ({ body }) => {
        const ids = (body as { items: { id: string }[] }).items.map((i) => i.id);
        order.push(ids.join(','));
        return ok({ results: ids.map((id) => ({ id, status: 'approved', reason: null, outcome: { action: 'add' }, entry: null, differenceMinor: null, outstandingMinor: null })), approved: ids.length });
      },
      'POST /v1/income-invoices/bill/move-to-receipts': () => ok({ invoice: invoiceItem({ id: 'bill', status: 'MOVED' }), receiptId: 'r-1' }),
    });
    const { Wrap, queryClient } = wrapper();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const progress = vi.fn();
    const { result } = renderHook(() => useApproveIncomeInvoices(P), { wrapper: Wrap });
    const run = await act(() =>
      result.current.mutateAsync({ requests: [{ items: [{ id: 'a', action: 'add' }] }, { items: [{ id: 'b', action: 'add' }] }], moves: ['bill'], onProgress: progress }),
    );
    expect(order).toEqual(['a', 'b']);
    expect(run.results.map((r) => r.id)).toEqual(['a', 'b']);
    expect(run.moved).toEqual([{ id: 'bill', receiptId: 'r-1' }]);
    const keys = api.calls.map((c) => c.headers.get('Idempotency-Key'));
    expect(new Set(keys).size).toBe(3);
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    for (const part of ['receivables', 'payments', 'external-invoices', 'documents-due']) expect(invalidate).toHaveBeenCalledWith({ queryKey: ['p', P, part] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['billing'] });
  });

  it('stops at a request that fails outright, and a retry of the same body reuses its key', async () => {
    let calls = 0;
    const api = stubApi({
      'POST /v1/income-invoices/approve': () => {
        calls += 1;
        return calls === 1 ? fail(503, 'UNKNOWN') : ok({ results: [], approved: 0 });
      },
    });
    const { Wrap } = wrapper();
    const { result } = renderHook(() => useApproveIncomeInvoices(P), { wrapper: Wrap });
    const run = { requests: [{ items: [{ id: 'a', action: 'add' as const }] }, { items: [{ id: 'b', action: 'add' as const }] }], moves: [] };
    const first = await act(() => result.current.mutateAsync(run));
    expect(first.error).toBeInstanceOf(ApiError);
    expect(calls).toBe(1);
    await act(() => result.current.mutateAsync(run));
    expect(api.calls[0]!.headers.get('Idempotency-Key')).toBe(api.calls[1]!.headers.get('Idempotency-Key'));
  });
});
