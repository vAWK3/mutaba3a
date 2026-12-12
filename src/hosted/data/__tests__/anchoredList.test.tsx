import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAnchoredList } from '../anchoredList';
import { useSavedFlashStore } from '../../../lib/savedFlashStore';
import { parseConversions, parseExpenses } from '../filters';

/** MUT-901: Show pushes a history entry, re-arms when nothing would navigate, and Show latest lands on the heading. */

const ID = '3f2c1c1e-1b1a-4b5e-9d7e-0a1b2c3d4e5f';
type F = { anchor?: string; currency?: string };

beforeEach(() => act(() => useSavedFlashStore.getState().clear()));
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('useAnchoredList', () => {
  it('Show anchors the list with a history entry of its own', () => {
    const setFilters = vi.fn();
    const { result } = renderHook(() => useAnchoredList<F>({ currency: 'ILS' }, setFilters, null));
    act(() => result.current.show(ID));
    expect(setFilters).toHaveBeenCalledWith({ anchor: ID }, { push: true });
  });

  it('Show on a list that already is exactly { anchor } navigates nowhere: it re-arms the save and refetches', () => {
    const setFilters = vi.fn();
    const refetch = vi.fn();
    act(() => {
      const store = useSavedFlashStore.getState();
      store.markSaved({ kind: 'expense', ids: [ID], profileId: 'p' });
      store.settleMessage(useSavedFlashStore.getState().pending!);
    });
    const rearm = vi.spyOn(useSavedFlashStore.getState(), 'rearm');
    const { result } = renderHook(() => useAnchoredList<F>({ anchor: ID }, setFilters, null, refetch));
    act(() => result.current.show(ID));
    expect(setFilters).not.toHaveBeenCalled();
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(rearm).toHaveBeenCalledWith(expect.objectContaining({ ids: [ID], messaged: true }));
  });

  it('Show latest drops the anchor, keeps the other filters and focuses the page heading', async () => {
    document.body.innerHTML = '<main><h1>Expenses</h1></main>';
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => (cb(0), 0));
    const setFilters = vi.fn();
    const { result } = renderHook(() => useAnchoredList<F>({ anchor: ID, currency: 'ILS' }, setFilters, null));
    act(() => result.current.showLatest());
    expect(setFilters).toHaveBeenCalledWith({ anchor: undefined, currency: 'ILS' });
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it('flags a stale anchor from the server\'s ANCHOR_NOT_FOUND 404 and drops it once', () => {
    const setFilters = vi.fn();
    const error = { status: 404, details: { reason: 'ANCHOR_NOT_FOUND' } };
    const { result } = renderHook(() => useAnchoredList<F>({ anchor: ID }, setFilters, error));
    expect(result.current.staleAnchor).toBe(true);
    expect(setFilters).toHaveBeenCalledTimes(1);
    expect(setFilters).toHaveBeenCalledWith({ anchor: undefined });
  });
});

describe('anchor parsing', () => {
  it('lowercases an anchor in both list filters, so the saved-flash store matches it', () => {
    const upper = ID.toUpperCase();
    expect(parseExpenses({ anchor: upper }).anchor).toBe(ID);
    expect(parseConversions({ anchor: upper }).anchor).toBe(ID);
  });
});
