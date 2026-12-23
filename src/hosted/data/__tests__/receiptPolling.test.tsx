import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ok, stubApi } from '../../__tests__/harness';
import { READING_POLL_MAX_MS, READING_POLL_MS, receiptKey, useReceipts, useReceiptsPage } from '../receiptQueries';

/** MUT-934: the gallery's list polls while a card is reading, for two minutes, and stops. */
const P = '11111111-1111-4111-8111-111111111111';
const item = (id: string, reading: 'pending' | null) => ({ id, filename: `${id}.jpg`, mimeType: 'image/jpeg', filingStatus: 'TO_REVIEW', reading });

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function client() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, wrapper };
}
const page = (items: unknown[]) => ok({ items, nextCursor: null, matchingCount: items.length });
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('useReceiptsPage polls while a card is reading', () => {
  it('re-reads every 3 s until the card is read, then stops', async () => {
    let answers = [[item('a', 'pending')], [item('a', 'pending')], [item('a', null)]];
    const calls = vi.fn();
    stubApi({ 'GET /v1/receipts': () => { calls(); return page(answers.shift() ?? [item('a', null)]); } });
    const { wrapper } = client();
    const { result } = renderHook(() => useReceiptsPage(P, 'to_review', {}), { wrapper });
    await waitFor(() => expect(result.current.data?.items[0]?.reading).toBe('pending'));
    await tick(READING_POLL_MS + 100);
    await tick(READING_POLL_MS + 100);
    await waitFor(() => expect(result.current.data?.items[0]?.reading).toBeNull());
    const after = calls.mock.calls.length;
    expect(after).toBe(3);
    await tick(READING_POLL_MS * 5);
    expect(calls.mock.calls.length).toBe(after);
    answers = [];
  });

  it('stops two minutes after first seeing a pending card', async () => {
    const calls = vi.fn();
    stubApi({ 'GET /v1/receipts': () => { calls(); return page([item('a', 'pending')]); } });
    const { wrapper } = client();
    renderHook(() => useReceiptsPage(P, 'to_review', {}), { wrapper });
    await waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
    await tick(READING_POLL_MAX_MS + READING_POLL_MS);
    const at = calls.mock.calls.length;
    expect(at).toBeGreaterThan(5);
    expect(at).toBeLessThanOrEqual(READING_POLL_MAX_MS / READING_POLL_MS + 2);
    await tick(READING_POLL_MS * 5);
    expect(calls.mock.calls.length).toBe(at);
  });

  it('stops when a refetch fails', async () => {
    let n = 0;
    const calls = vi.fn();
    stubApi({
      'GET /v1/receipts': () => {
        calls();
        n += 1;
        return n === 1 ? page([item('a', 'pending')]) : new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'x' } }), { status: 500, headers: { 'content-type': 'application/json' } });
      },
    });
    const { wrapper } = client();
    renderHook(() => useReceiptsPage(P, 'to_review', {}), { wrapper });
    await waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
    await tick(READING_POLL_MS + 100);
    await tick(READING_POLL_MS * 5);
    expect(calls.mock.calls.length).toBe(2);
  });

  it('a new pending card starts a fresh window', async () => {
    let upload = false;
    const calls = vi.fn();
    stubApi({ 'GET /v1/receipts': () => { calls(); return page(upload ? [item('a', 'pending'), item('b', 'pending')] : [item('a', 'pending')]); } });
    const { queryClient, wrapper } = client();
    renderHook(() => useReceiptsPage(P, 'to_review', {}), { wrapper });
    await waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
    await tick(READING_POLL_MAX_MS + READING_POLL_MS);
    const stopped = calls.mock.calls.length;
    await tick(READING_POLL_MS * 3);
    expect(calls.mock.calls.length).toBe(stopped);
    upload = true;
    await queryClient.invalidateQueries({ queryKey: ['p', P, 'receipts'] });
    await tick(READING_POLL_MS * 3);
    expect(calls.mock.calls.length).toBeGreaterThan(stopped + 2);
  });

  it('a card that turns read refreshes that receipt for an open review page', async () => {
    let read = false;
    stubApi({ 'GET /v1/receipts': () => page([item('a', read ? null : 'pending')]) });
    const { queryClient, wrapper } = client();
    const spy = vi.spyOn(queryClient, 'invalidateQueries');
    renderHook(() => useReceipts(P, 'to_review'), { wrapper });
    await waitFor(() => expect(spy).not.toHaveBeenCalledWith({ queryKey: receiptKey(P, 'a') }));
    read = true;
    await tick(READING_POLL_MS + 100);
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: receiptKey(P, 'a') }));
  });
});
