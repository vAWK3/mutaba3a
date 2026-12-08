import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ApiError } from '../../api/client';

const mocks = vi.hoisted(() => ({ mint: vi.fn(), submit: vi.fn(), take: vi.fn(() => null as null | { slot: string }), track: vi.fn() }));
vi.mock('../../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../api/client')>()), api: { mintReceiptsZip: mocks.mint } }));
vi.mock('../periodDownload', () => ({ notePressed: vi.fn(), submitDownload: mocks.submit, takeRefusedDownload: mocks.take }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackReceipts: mocks.track }));

import { lastZipRequest, overCount, useReceiptsZip, zipFilterOf, zipProblemOf, ZIP_MAX_FILES } from '../receiptZip';

/** MUT-1333: the zip of chosen receipts, or of all matching. */
afterEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

const tooLarge = (details: object) => new ApiError(422, 'VALIDATION_FAILED', 'too large', { reason: 'SELECTION_TOO_LARGE', ...details });

describe('zip helpers', () => {
  it('200 is the most one zip holds', () => {
    expect(ZIP_MAX_FILES).toBe(200);
    expect(overCount(200)).toBe(false);
    expect(overCount(201)).toBe(true);
  });
  it('the filter for "all matching" is the tab\'s status and the dates, never the sort', () => {
    expect(zipFilterOf({ invoiceFrom: '2026-09-01', invoiceTo: '2026-10-31', sort: 'invoice_asc' }, 'FILED')).toEqual({ invoiceFrom: '2026-09-01', invoiceTo: '2026-10-31', filingStatus: 'FILED' });
    expect(zipFilterOf({ invoice: 'none' }, undefined)).toEqual({ invoice: 'none' });
  });
  it('a 422 past the byte cap is size, past the file cap is count, anything else is a failure', () => {
    expect(zipProblemOf(tooLarge({ count: 3, bytes: 900, maxCount: 200, maxBytes: 500 }))).toBe('size');
    expect(zipProblemOf(tooLarge({ count: 201, bytes: 10, maxCount: 200, maxBytes: 500 }))).toBe('count');
    expect(zipProblemOf(new ApiError(429, 'RATE_LIMITED', 'slow down'))).toBe('error');
    expect(zipProblemOf(new Error('offline'))).toBe('error');
  });
});

describe('useReceiptsZip', () => {
  it('mints the ticket for the ids, posts it to the stream, remembers the request and counts the download', async () => {
    mocks.mint.mockResolvedValue({ ticket: 'T1', count: 2, skipped: 0, bytes: 10, expiresAt: 'x' });
    const { result } = renderHook(() => useReceiptsZip('p1', 'sig'));
    await act(() => result.current.download({ ids: ['a', 'b'] }, 2));
    expect(mocks.mint).toHaveBeenCalledWith('p1', { ids: ['a', 'b'] });
    expect(mocks.submit).toHaveBeenCalledWith('T1');
    expect(mocks.track).toHaveBeenCalledWith('receipts_selected_downloaded', { count: 2, mode: 'ids' });
    expect(result.current.phase).toBe('idle');
    expect(lastZipRequest()).toEqual({ ids: ['a', 'b'] });
  });

  it('the filter mode is counted as such', async () => {
    mocks.mint.mockResolvedValue({ ticket: 'T2', count: 36, skipped: 0, bytes: 10, expiresAt: 'x' });
    const { result } = renderHook(() => useReceiptsZip('p1', 'sig'));
    await act(() => result.current.download({ filter: { invoiceFrom: '2026-09-01' } }, 36));
    expect(mocks.track).toHaveBeenCalledWith('receipts_selected_downloaded', { count: 36, mode: 'filter' });
  });

  it('over 500 MB stays refused until the selection changes (another signature); nothing is posted', async () => {
    mocks.mint.mockRejectedValue(tooLarge({ count: 3, bytes: 900, maxCount: 200, maxBytes: 500 }));
    const { result, rerender } = renderHook(({ sig }) => useReceiptsZip('p1', sig), { initialProps: { sig: 'one' } });
    await act(() => result.current.download({ ids: ['a'] }, 1));
    expect(result.current.phase).toBe('size');
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith('receipts_zip_refused', { reason: 'too_large' });
    rerender({ sig: 'two' });
    expect(result.current.phase).toBe('idle');
  });

  it('a failure says so, and Try again repeats the last request', async () => {
    mocks.mint.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ticket: 'T3', count: 1, skipped: 0, bytes: 1, expiresAt: 'x' });
    const { result } = renderHook(() => useReceiptsZip('p1', 'sig'));
    await act(() => result.current.download({ ids: ['a'] }, 1));
    expect(result.current.phase).toBe('failed');
    expect(mocks.track).toHaveBeenCalledWith('receipts_zip_refused', { reason: 'other' });
    sessionStorage.setItem('mtb3a.receipts.zip.last', JSON.stringify({ ids: ['a'] }));
    await act(() => result.current.retry());
    expect(mocks.submit).toHaveBeenCalledWith('T3');
    expect(result.current.phase).toBe('idle');
  });

  it('the stream sending the page back (#download-error) shows the failure at once, for any selection', () => {
    mocks.take.mockReturnValueOnce({ slot: 'receipts-zip' });
    const { result, rerender } = renderHook(({ sig }) => useReceiptsZip('p1', sig), { initialProps: { sig: 'one' } });
    expect(result.current.phase).toBe('failed');
    rerender({ sig: 'two' });
    expect(result.current.phase).toBe('failed');
  });
});
