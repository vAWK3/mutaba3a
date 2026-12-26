import { useQuery } from '@tanstack/react-query';
import { api, type BusinessSummary } from '../api/client';
import { profileKey } from '../session/me';

/**
 * MUT-2617: what the Business page's cards say, one read for the profile. It asks again on every opening, so a page the
 * person just filled in reads right on the way back. A failure leaves the lines out; the cards still open.
 */
export function useBusinessSummary(profileId: string) {
  return useQuery<BusinessSummary>({
    queryKey: [...profileKey(profileId), 'business-summary'],
    queryFn: ({ signal }) => api.businessSummary(profileId, signal),
    refetchOnMount: 'always',
    retry: false,
  });
}
