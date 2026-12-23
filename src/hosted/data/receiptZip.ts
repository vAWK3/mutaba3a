import { useCallback, useState } from 'react';
import { ApiError, api, apiErrorReason, type Schemas } from '../api/client';
import { trackReceipts } from '../analytics/portalAnalytics';
import { notePressed, submitDownload, takeRefusedDownload } from './periodDownload';
import type { ReceiptListFilters } from './receiptFilters';
import { clearSelectionForRetry } from './receiptSelection';

/**
 * MUT-1333 (epic MUT-1331, over MUT-1336): the zip of chosen receipts, or of every receipt the date filters match. A
 * press mints a ticket (`POST /v1/receipts/zip-ticket`) and posts it to the period downloads' stream with a hidden form
 * (data/periodDownload.ts), so the browser's own downloader saves the file. Over 200 files is known before anything is
 * asked (the ids, or the filter's `matchingCount`); over 500 MB is the server's answer, after the mint.
 */
export const ZIP_MAX_FILES = 200;
const SLOT = 'receipts-zip';
const LAST_KEY = 'mtb3a.receipts.zip.last';
const SAVED_SELECTION_GRACE_MS = 60_000;

export type ZipRequest = Schemas['ReceiptZipTicketRequest'];
export type ZipFilter = Omit<ReceiptListFilters, 'sort'> & { filingStatus?: 'TO_REVIEW' | 'FILED' };
export type ZipPhase = 'idle' | 'busy' | 'count' | 'size' | 'failed';

/** The zip request for "all matching": the tab's status and the date filters, never the sort. */
export function zipFilterOf(filters: ReceiptListFilters, filingStatus: 'TO_REVIEW' | 'FILED' | undefined): ZipFilter {
  const { sort: _sort, ...rest } = filters;
  void _sort;
  return { ...rest, ...(filingStatus ? { filingStatus } : {}) };
}

export const overCount = (count: number): boolean => count > ZIP_MAX_FILES;

/** What a refused mint means: 422 SELECTION_TOO_LARGE past the byte cap is `size`; anything else is a failure to try again. */
export function zipProblemOf(error: unknown): 'count' | 'size' | 'error' {
  if (error instanceof ApiError && error.status === 422 && apiErrorReason(error) === 'SELECTION_TOO_LARGE') {
    const details = error.details as { bytes?: number; maxBytes?: number; count?: number; maxCount?: number } | null;
    return typeof details?.count === 'number' && typeof details.maxCount === 'number' && details.count > details.maxCount ? 'count' : 'size';
  }
  return 'error';
}

/** The contract's closed `reason` values (2.43.0) for what the server refused with. */
const ZIP_REFUSAL_REASON = { count: 'too_many', size: 'too_large', error: 'other' } as const;

function remember(request: ZipRequest): void {
  try {
    sessionStorage.setItem(LAST_KEY, JSON.stringify(request));
  } catch {
    // No storage: Try again then has nothing to repeat and is left out.
  }
}

/** The request the last press posted, kept for the page the stream may send us back to. */
export function lastZipRequest(): ZipRequest | null {
  try {
    const raw = sessionStorage.getItem(LAST_KEY);
    return raw ? (JSON.parse(raw) as ZipRequest) : null;
  } catch {
    return null;
  }
}

export interface ReceiptZip {
  phase: ZipPhase;
  /** Whether a failure can be tried again (there is a request to repeat). */
  canRetry: boolean;
  download: (request: ZipRequest, count: number) => Promise<void>;
  retry: () => Promise<void>;
  /** A new selection starts over: a size or failure line goes. */
  reset: () => void;
}

/**
 * One press, mint and post; the stream sending the page back with `#download-error=` is read once on first render.
 * `signature` names the selection a refusal belongs to: a new selection (another signature) starts without it.
 */
export function useReceiptsZip(profileId: string, signature: string): ReceiptZip {
  const [state, setState] = useState<{ phase: ZipPhase; signature: string | null }>(() => ({ phase: takeRefusedDownload([SLOT], SLOT) ? 'failed' : 'idle', signature: null }));
  const phase: ZipPhase = state.signature === null || state.signature === signature ? state.phase : 'idle';
  const setPhase = useCallback((next: ZipPhase) => setState({ phase: next, signature }), [signature]);

  const download = useCallback(
    async (request: ZipRequest, count: number) => {
      setPhase('busy');
      try {
        const minted = await api.mintReceiptsZip(profileId, request);
        remember(request);
        notePressed(SLOT);
        trackReceipts('receipts_selected_downloaded', { count: minted.count ?? count, mode: 'ids' in request ? 'ids' : 'filter' });
        submitDownload(minted.ticket);
        // A refused stream reloads the page within moments and takes the saved selection (MUT-1343); a page still here
        // after a minute was not refused, so the download went through and the selection is let go.
        window.setTimeout(() => clearSelectionForRetry(profileId), SAVED_SELECTION_GRACE_MS);
        setPhase('idle');
      } catch (error) {
        const problem = zipProblemOf(error);
        trackReceipts('receipts_zip_refused', { reason: ZIP_REFUSAL_REASON[problem] });
        setPhase(problem === 'error' ? 'failed' : problem);
      }
    },
    [profileId, setPhase],
  );

  const retry = useCallback(async () => {
    const request = lastZipRequest();
    if (request) await download(request, 'ids' in request ? request.ids.length : 0);
  }, [download]);

  return { phase, canRetry: lastZipRequest() !== null, download, retry, reset: useCallback(() => setPhase('idle'), [setPhase]) };
}
