import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type SaveBillingDetailsRequest } from '../api/client';
import { ME_KEY, profileKey } from '../session/me';

/**
 * MUT-2420 (ADR-785): a business's own billing address, its owners' to read and save. Saving confirms it and may change
 * the country's rules, so `/v1/me` and everything read for the profile are read again.
 */
export const billingDetailsKey = (profileId: string) => profileKey(profileId, 'billingDetails');

export function useBillingDetails(profileId: string, enabled = true) {
  return useQuery({ queryKey: billingDetailsKey(profileId), queryFn: ({ signal }) => api.billingDetails(profileId, signal), enabled, staleTime: 30_000 });
}

export function useSaveBillingDetails(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: SaveBillingDetailsRequest; version: number }) => api.saveBillingDetails(profileId, body, version),
    onSuccess: async (details) => {
      queryClient.setQueryData(billingDetailsKey(profileId), details);
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}
