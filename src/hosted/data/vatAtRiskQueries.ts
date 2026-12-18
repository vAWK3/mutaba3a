import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type VatAtRisk } from '../api/client';
import { useIsLocalMode } from '../session/mode';
import { needsReceiptKey } from './bankStatementQueries';

/**
 * MUT-1796 (MUT-1795): the VAT line's read. It keys under Needs receipt, so every write that moves a row off the list
 * (Attach, No receipt, a receipt filed onto it) refetches the figure with the rows and the two never disagree. A failed
 * read, a 404 (the flag is off) and the signed-out local portal show no line, and nothing is retried.
 */
export const vatAtRiskKey = (profileId: string) => [...needsReceiptKey(profileId), 'vat-at-risk'] as const;

/** `profileId` null (an accountant's client book, no profile open): nothing is read. */
export function useVatAtRisk(profileId: string | null) {
  const local = useIsLocalMode();
  return useQuery({
    queryKey: vatAtRiskKey(profileId ?? ''),
    queryFn: ({ signal }) => api.vatAtRisk(profileId!, signal),
    enabled: !local && profileId !== null,
    staleTime: 30_000,
    retry: false,
  });
}

/** Later (POST) and its Undo (DELETE) for one period: a server preference, so every device agrees. */
export function useVatAtRiskLater(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ periodKey, later }: { periodKey: string; later: boolean }) => api.setVatAtRiskLater(profileId, periodKey, later),
    onSuccess: ({ later }) => {
      queryClient.setQueryData<VatAtRisk>(vatAtRiskKey(profileId), (current) => (current ? { ...current, later } : current));
      void queryClient.invalidateQueries({ queryKey: vatAtRiskKey(profileId) });
    },
  });
}
