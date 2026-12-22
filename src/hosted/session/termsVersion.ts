import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

/**
 * MUT-2319 (ADR-724): the current terms version the sign-up screens' terms box names, learnt once per page load
 * (see `api.currentTermsVersion`). Undefined until known or when it cannot be learnt; the sign-up then sends nothing
 * it cannot name, and a real 409 TERMS_VERSION_STALE names it.
 */
export const termsVersionQuery = queryOptions({
  queryKey: ['current-terms-version'] as const,
  queryFn: ({ signal }) => api.currentTermsVersion(signal),
  staleTime: Infinity,
  gcTime: Infinity,
  retry: false,
  refetchOnWindowFocus: false,
});

export function useCurrentTermsVersion(enabled = true): string | null {
  return useQuery({ ...termsVersionQuery, enabled }).data ?? null;
}
