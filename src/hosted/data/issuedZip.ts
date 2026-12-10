import { useCallback, useState } from 'react';
import { ApiError, api, type Schemas } from '../api/client';
import { trackDocumentsList } from '../analytics/portalAnalytics';
import { notePressed, submitDownload, takeRefusedDownload } from './periodDownload';

/**
 * MUT-1595: the zip of chosen documents, or of every document the list's filters match. A press mints a ticket
 * (`POST /v1/issued-documents/zip-ticket`) and posts it to the period downloads' stream with a hidden form, so the browser's
 * own downloader saves the file (the receipts zip's way). Over 200 is known before anything is asked.
 */
export const ISSUED_ZIP_MAX_FILES = 200;
const SLOT = 'issued-zip';
export type IssuedZipRequest = Schemas['IssuedZipTicketRequest'];
export type IssuedZipPhase = 'idle' | 'busy' | 'count' | 'failed';

/** The contract's closed buckets (as `needs_receipt_month_waived`): one, two to five, six to twenty, over twenty. */
export function countBucket(n: number): 'one' | 'two_to_five' | 'six_to_twenty' | 'over_twenty' {
  return n <= 1 ? 'one' : n <= 5 ? 'two_to_five' : n <= 20 ? 'six_to_twenty' : 'over_twenty';
}

export function useIssuedZip(profileId: string, signature: string) {
  const [state, setState] = useState<{ phase: IssuedZipPhase; signature: string | null }>(() => ({ phase: takeRefusedDownload([SLOT], SLOT) ? 'failed' : 'idle', signature: null }));
  const phase: IssuedZipPhase = state.signature === null || state.signature === signature ? state.phase : 'idle';
  const setPhase = useCallback((next: IssuedZipPhase) => setState({ phase: next, signature }), [signature]);
  const download = useCallback(
    async (request: IssuedZipRequest, count: number, allMatching: boolean) => {
      setPhase('busy');
      try {
        const minted = await api.mintIssuedZip(profileId, request);
        notePressed(SLOT);
        trackDocumentsList('documents_zip_downloaded', { count_bucket: countBucket(minted.count ?? count), all_matching: allMatching });
        submitDownload(minted.ticket);
        setPhase('idle');
      } catch (error) {
        const tooMany = error instanceof ApiError && error.status === 422 && error.code === 'TOO_MANY';
        trackDocumentsList('documents_zip_refused', { reason: tooMany ? 'too_many' : 'other' });
        setPhase(tooMany ? 'count' : 'failed');
      }
    },
    [profileId, setPhase],
  );
  return { phase, download, reset: useCallback(() => setPhase('idle'), [setPhase]) };
}
