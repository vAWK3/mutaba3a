import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { LOADER_DELAY_MS, LOADER_SLOW_MS } from '../../../../components/brand/BrandLoader';
import { STATEMENT_READY_HOLD_MS, useStatementMaking } from '../useStatementMaking';

/**
 * MUT-665 (motion-statement-making, portal bar): nothing for the first 400 ms; then the status line and the bar; at
 * 3 s after the tap the "still making it" line. On ready the bar fills (120 ms) and holds a frame before the tab
 * opens; a file ready before 400 ms animates nothing at all.
 */

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useStatementMaking', () => {
  it('shows nothing before the loader delay, the wait at 400 ms, and the slow line at 3 s', () => {
    const { result } = renderHook(() => useStatementMaking());
    act(() => result.current.start());
    act(() => vi.advanceTimersByTime(LOADER_DELAY_MS - 1));
    expect(result.current.phase).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.phase).toBe('making');
    act(() => vi.advanceTimersByTime(LOADER_SLOW_MS - LOADER_DELAY_MS - 1));
    expect(result.current.phase).toBe('making');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.phase).toBe('slow');
  });

  it('ready after the wait showed: the bar fills and holds before handing over', async () => {
    const { result } = renderHook(() => useStatementMaking());
    act(() => result.current.start());
    act(() => vi.advanceTimersByTime(LOADER_DELAY_MS));
    let done = false;
    act(() => {
      void result.current.finish().then(() => (done = true));
    });
    expect(result.current.phase).toBe('ready');
    await act(async () => vi.advanceTimersByTime(STATEMENT_READY_HOLD_MS - 1));
    expect(done).toBe(false);
    await act(async () => vi.advanceTimersByTime(1));
    expect(done).toBe(true);
  });

  it('ready before 400 ms: nothing animates and the hand-over is immediate', async () => {
    const { result } = renderHook(() => useStatementMaking());
    act(() => result.current.start());
    act(() => vi.advanceTimersByTime(LOADER_DELAY_MS - 50));
    let done = false;
    await act(async () => {
      await result.current.finish().then(() => (done = true));
    });
    expect(done).toBe(true);
    expect(result.current.phase).toBeNull();
    act(() => vi.advanceTimersByTime(LOADER_SLOW_MS));
    expect(result.current.phase).toBeNull();
  });

  it('stop (a failure) clears the wait and its timers', () => {
    const { result } = renderHook(() => useStatementMaking());
    act(() => result.current.start());
    act(() => vi.advanceTimersByTime(LOADER_DELAY_MS));
    act(() => result.current.stop());
    expect(result.current.phase).toBeNull();
    act(() => vi.advanceTimersByTime(LOADER_SLOW_MS));
    expect(result.current.phase).toBeNull();
  });

  it('unmounting clears the timers', () => {
    const { result, unmount } = renderHook(() => useStatementMaking());
    act(() => result.current.start());
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
