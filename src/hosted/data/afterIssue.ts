import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Schemas } from '../api/client';
import { issuedKey } from './issuedQueries';

/**
 * MUT-2799, MUT-2800: what the server says about documents before they are downloaded or sent, and the allocation
 * numbers added after issuing. Every rule is the server's: the portal only draws the answer.
 */
export type MissingAllocationItem = Schemas['MissingAllocationItem'];
export type DownloadCheck = Schemas['DownloadCheck'];
export type CopyChoice = 'COPY' | 'CERTIFIED_COPY';

/** The most ids one check takes. */
export const DOWNLOAD_CHECK_MAX = 1000;

/** Which documents: picked by id, or everything the list's filter matches. */
export type CheckRequest = Schemas['DownloadCheckRequest'];

export const downloadCheckQuery = (profileId: string, request: CheckRequest) => ({
  // Under `issued`, so issuing, downloading or recording a number reads it again.
  queryKey: issuedKey(profileId, 'download-check', JSON.stringify(request)),
  queryFn: ({ signal }: { signal?: AbortSignal }) => api.downloadCheck(profileId, request, signal),
  staleTime: 0,
});

export const checkable = (request: CheckRequest | null): request is CheckRequest => request !== null && (request.ids === undefined || (request.ids.length > 0 && request.ids.length <= DOWNLOAD_CHECK_MAX));

export function useDownloadCheck(profileId: string, request: CheckRequest | null, enabled = true) {
  return useQuery({ ...downloadCheckQuery(profileId, request ?? { ids: [] }), enabled: enabled && checkable(request), retry: false });
}

export function useMissingAllocations(profileId: string, enabled: boolean) {
  return useQuery({ queryKey: issuedKey(profileId, 'without-allocation'), queryFn: ({ signal }) => api.missingAllocations(profileId, signal), enabled, staleTime: 30_000, retry: false });
}

export function useRecordAllocation(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, body }: { documentId: string; body: Schemas['LateAllocationRequest'] }) => api.recordAllocation(profileId, documentId, body),
    // Not awaited: the refreshed list drops the row and its form, and the form's own "Saved" must run first.
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: issuedKey(profileId) }),
  });
}
