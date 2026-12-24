import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type HostedProfile } from '../api/client';
import { usePortalNav } from '../session/features';
import { useMeOrNull } from '../session/me';
import type { QuoteDraftBody, QuoteFilters } from '../pages/quotes/quotesRules';
import { issuedKey } from './issuedQueries';
import { quotesOn } from './quotes';
import { isSubmitter } from './roleAccess';

/**
 * MUT-2545 (ADR-764): the Quotes page of the new navigation: `portal_nav` and the person's quotes switch, on a business
 * whose documents the role sees. Off = quotes stay where they were. Every key is under `issued`, so issuing, cancelling
 * and accepting refetch them.
 */
export function useQuotesPlace(profile: Pick<HostedProfile, 'business' | 'role'>): boolean {
  const nav = usePortalNav();
  const features = useMeOrNull()?.user.features;
  return nav && quotesOn(features) && profile.business && !isSubmitter(profile);
}

const PLACE = 'quotes';
const ROUNDS = 'rounds';

export function useQuotes(profileId: string, filters: QuoteFilters) {
  return useInfiniteQuery({
    queryKey: issuedKey(profileId, PLACE, JSON.stringify(filters)),
    queryFn: ({ pageParam, signal }) => api.quotes(profileId, { ...filters, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });
}

export const useQuoteRounds = (profileId: string, documentId: string, enabled: boolean) =>
  useQuery({ queryKey: issuedKey(profileId, ROUNDS, documentId), queryFn: ({ signal }) => api.quoteRounds(profileId, documentId, signal), enabled });

export function useRefreshQuotes(profileId: string) {
  const queryClient = useQueryClient();
  return () => {
    for (const scope of [PLACE, ROUNDS]) void queryClient.invalidateQueries({ queryKey: issuedKey(profileId, scope) });
  };
}

/** Saves a quote without sending it: made the first time, replaced after. */
export function useSaveQuoteDraft(profileId: string) {
  const refresh = useRefreshQuotes(profileId);
  return useMutation({
    mutationFn: ({ draft, body, key }: { draft: { id: string; version: number } | undefined; body: QuoteDraftBody; key: string }) => (draft ? api.updateQuoteDraft(profileId, draft.id, draft.version, body) : api.createQuoteDraft(profileId, body, key)),
    onSuccess: refresh,
  });
}

export function useDeleteQuoteDraft(profileId: string) {
  const refresh = useRefreshQuotes(profileId);
  return useMutation({ mutationFn: (id: string) => api.deleteQuoteDraft(profileId, id), onSuccess: refresh });
}
