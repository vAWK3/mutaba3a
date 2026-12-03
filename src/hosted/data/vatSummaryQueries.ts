import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, type Currency } from '../api/client';
import { profileKey } from '../session/me';

/** MUT-313 (ux §3.5): Firm › VAT's server state. Read only; every key sits under the profile's. */
const STALE_MS = 30_000;

export type VatSide = 'output' | 'input' | 'unrecorded';

export const vatSummaryKey = (profileId: string, from: string, to: string) => profileKey(profileId, 'summary', 'vat', from, to);

export function useVatSummary(profileId: string, period: { from: string; to: string }, enabled = true) {
  return useQuery({ queryKey: vatSummaryKey(profileId, period.from, period.to), queryFn: ({ signal }) => api.vatSummary(profileId, period, signal), enabled, staleTime: STALE_MS, retry: false });
}

export function useVatRows(profileId: string, period: { from: string; to: string }, currency: Currency, side: VatSide, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...vatSummaryKey(profileId, period.from, period.to), 'rows', currency, side],
    queryFn: ({ pageParam, signal }) => api.vatSummaryRows(profileId, { ...period, currency, side, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: '' as string,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    staleTime: STALE_MS,
    retry: false,
  });
}
