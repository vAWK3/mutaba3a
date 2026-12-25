import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type DocumentRequestUsage } from '../api/client';
import { profileKey } from '../session/me';
import { stillChecking, type MonthRefusal } from '../pages/client-books/requests/requestRules';

/**
 * MUT-1850 (server MUT-2398): an accountant's requests to a client. A 404 means Makhzan is not connected, or this is not
 * one of the office's clients: nothing is offered. The link and code are never here: a query or mutation cache would
 * keep them (see LinkAndCode).
 */
export const requestsKey = (clientId: string, ...rest: unknown[]) => profileKey(clientId, 'document-requests', ...rest);
export const REQUEST_COUNTS_KEY = ['document-request-counts'] as const;
/** While our copy of a file is still being fetched or scanned. */
const CHECKING_MS = 5_000;

const once = (failures: number, error: unknown) => !(error instanceof ApiError && error.status === 404) && failures < 1;

export function useDocumentRequests(clientId: string) {
  return useQuery({ queryKey: requestsKey(clientId), queryFn: ({ signal }) => api.documentRequests(clientId, signal), retry: once });
}

export function useRequestOptions(clientId: string | null, enabled: boolean) {
  return useQuery({ queryKey: requestsKey(clientId ?? '', 'options'), queryFn: ({ signal }) => api.documentRequestOptions(clientId!, signal), enabled: enabled && clientId !== null, retry: once });
}

/**
 * MUT-2591: the office's requests this month, asked again each time the page comes back to the front (a bigger plan is
 * bought in another tab). No answer means nothing to show: it is never retried and nothing waits for it.
 */
export function useRequestUsage(clientId: string) {
  return useQuery({ queryKey: requestsKey(clientId, 'usage'), queryFn: ({ signal }) => api.documentRequestUsage(clientId, signal), retry: false, staleTime: 0, refetchOnWindowFocus: 'always' });
}

/** Makhzan just refused for the month: its numbers count at once, then the month is read again. */
export function useMonthRefused(clientId: string) {
  const queryClient = useQueryClient();
  return useCallback(
    ({ used, limit, nextMonthStartsOn }: MonthRefusal) => {
      const queryKey = requestsKey(clientId, 'usage');
      if (used !== null && limit !== null && nextMonthStartsOn !== null) queryClient.setQueryData<DocumentRequestUsage | null>(queryKey, (month) => month && { ...month, used, limit, nextMonthStartsOn });
      void queryClient.invalidateQueries({ queryKey });
    },
    [queryClient, clientId],
  );
}

export function useDocumentRequest(clientId: string, requestId: string) {
  return useQuery({
    queryKey: requestsKey(clientId, requestId),
    queryFn: ({ signal }) => api.documentRequest(clientId, requestId, signal),
    retry: once,
    refetchInterval: (query) => (stillChecking(query.state.data) ? CHECKING_MS : false),
  });
}

/** After any change: the client's requests, the desk's counts and, when a paper was added, their business papers. */
export function useRefetchRequests(clientId: string) {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: requestsKey(clientId) }),
        queryClient.invalidateQueries({ queryKey: REQUEST_COUNTS_KEY }),
        queryClient.invalidateQueries({ queryKey: profileKey(clientId, 'business-papers') }),
      ]),
    [queryClient, clientId],
  );
}

export function useRequestCounts() {
  return useQuery({ queryKey: REQUEST_COUNTS_KEY, queryFn: ({ signal }) => api.documentRequestCounts(signal), retry: once });
}
