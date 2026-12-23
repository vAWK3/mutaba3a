import { QueryClient } from '@tanstack/react-query';
import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { holdReceiptDelete, resetHeldReceiptDeletes, useHeldReceiptIds } from '../heldReceiptDelete';

const remove = vi.fn();
const track = vi.fn();
vi.mock('../../api/client', async (original) => ({ ...(await original<typeof import('../../api/client')>()), api: { deleteLibraryReceipt: (...args: unknown[]) => remove(...args) } }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal: (...args: unknown[]) => track(...args) }));

/** MUT-430: To-review files deleted behind an Undo toast. */
const P = 'prof-1';
let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient();
  remove.mockReset().mockResolvedValue(undefined);
  track.mockReset();
});
afterEach(() => resetHeldReceiptDeletes());

const hold = (ids: string[], place: 'review' | 'selection' = 'review', onRefused = vi.fn()) => ({ held: holdReceiptDelete({ profileId: P, ids, place, queryClient, onRefused }), onRefused });

describe('holdReceiptDelete', () => {
  it('hides the ids at once and sends nothing while the Undo is up; Undo shows them again', () => {
    const view = renderHook(() => useHeldReceiptIds(P));
    expect(view.result.current.size).toBe(0);
    let held!: ReturnType<typeof hold>['held'];
    act(() => {
      held = hold(['a', 'b']).held;
    });
    expect([...view.result.current].sort()).toEqual(['a', 'b']);
    act(() => held.cancel());
    expect(view.result.current.size).toBe(0);
    held.send();
    expect(remove).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it('sends one DELETE per id once, then counts it: place and the bucket, never an id', async () => {
    const { held } = hold(['a', 'b', 'c'], 'selection');
    held.send();
    held.send();
    await vi.waitFor(() => expect(track).toHaveBeenCalledTimes(1));
    expect(remove.mock.calls.map((c) => c[1])).toEqual(['a', 'b', 'c']);
    expect(track).toHaveBeenCalledWith('receipt_deleted', { place: 'selection', count_bucket: 'two_to_five' });
    const view = renderHook(() => useHeldReceiptIds(P));
    expect(view.result.current.size).toBe(0);
  });

  it('a failed DELETE brings the file back and says so; a 409 says it was filed', async () => {
    remove.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'x')).mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'x')).mockResolvedValueOnce(undefined);
    const { held, onRefused } = hold(['a', 'b', 'c']);
    held.send();
    await vi.waitFor(() => expect(onRefused).toHaveBeenCalledWith({ failed: ['a'], filed: ['b'] }));
    expect(track).toHaveBeenCalledWith('receipt_deleted', { place: 'review', count_bucket: 'one' });
  });

  it('as the tab closes, the held deletes go by keepalive', () => {
    hold(['a', 'b']);
    window.dispatchEvent(new Event('pagehide'));
    expect(remove.mock.calls).toEqual([
      [P, 'a', true],
      [P, 'b', true],
    ]);
  });
});
