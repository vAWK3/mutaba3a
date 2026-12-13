import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type TaxIdentity, type UpdateTaxIdentityRequest } from '../api/client';
import { ME_KEY, profileKey } from '../session/me';
import { setupKey } from './issuingQueries';

/**
 * MUT-1409 (epic MUT-1400, ADR-474): the owner's reads and writes of a business profile's tax identity. The identity is
 * the profile's own, so it lives under the profile's key (a sign-out or a switch drops it with the rest). A write
 * answers with the identity now; `/v1/me` is read again because `taxIdentityState` there says whether setup is whole.
 */

const STALE_MS = 30_000;
export const taxIdentityKey = (profileId: string) => profileKey(profileId, 'taxIdentity');

export function useTaxIdentity(profileId: string, enabled = true) {
  return useQuery({ queryKey: taxIdentityKey(profileId), queryFn: ({ signal }) => api.taxIdentity(profileId, signal), enabled, staleTime: STALE_MS });
}

export function useUpdateTaxIdentity(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: UpdateTaxIdentityRequest; version: number }) => api.updateTaxIdentity(profileId, body, version),
    onSuccess: (identity: TaxIdentity) => {
      queryClient.setQueryData(taxIdentityKey(profileId), identity);
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      // MUT-1856: the setup says whether the tax details still block issuing.
      void queryClient.invalidateQueries({ queryKey: setupKey(profileId) });
    },
  });
}

/** Later: the profile shows LATER until the type is given; the Books check says so (R9). */
export function useTaxIdentityLater(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.taxIdentityLater(profileId),
    onSuccess: (identity: TaxIdentity) => {
      queryClient.setQueryData(taxIdentityKey(profileId), identity);
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}

/** The owner opened Business details: the server clears "Changed by your accountant". The page shows what it read; the next read is clean. */
export function useMarkTaxIdentitySeen(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.taxIdentitySeen(profileId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: taxIdentityKey(profileId) }),
  });
}

/** The full ID number: an audited read, so it is asked for only when the person taps Show. */
export function useRevealIdNumber(profileId: string) {
  return useMutation({ mutationFn: () => api.taxIdentityIdNumber(profileId).then((r) => r.idNumber) });
}
