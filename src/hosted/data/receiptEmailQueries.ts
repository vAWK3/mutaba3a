import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type ReceiptEmail } from '../api/client';

/**
 * Receipts by email (MUT-1075): the address, the senders and this month's count, and Recent emails. The server answers
 * 404 where the feature is off for the person (the flag, or no grant at stage 2): that is "not here", never retried,
 * and the strip, the row and the drawer simply don't render.
 */
export const RECEIPT_EMAIL_KEY = ['receipt-email'] as const;
export const receiptEmailKey = (profileId: string | undefined) => [...RECEIPT_EMAIL_KEY, 'state', profileId ?? 'own'] as const;
export const receiptEmailArrivalsKey = [...RECEIPT_EMAIL_KEY, 'arrivals'] as const;

const STALE_MS = 30_000;

export function isReceiptEmailOff(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

const retryUnlessOff = (failures: number, error: unknown) => !isReceiptEmailOff(error) && failures < 2;

export function useReceiptEmail(profileId?: string, enabled = true) {
  return useQuery({
    queryKey: receiptEmailKey(profileId),
    queryFn: ({ signal }) => api.receiptEmail(profileId, signal),
    staleTime: STALE_MS,
    enabled,
    retry: retryUnlessOff,
  });
}

export function useReceiptEmailArrivals(enabled = true) {
  return useQuery({
    queryKey: receiptEmailArrivalsKey,
    queryFn: ({ signal }) => api.receiptEmailArrivals(signal),
    staleTime: STALE_MS,
    enabled,
    retry: retryUnlessOff,
  });
}

/** One refresh after any change to the addresses. */
export function useInvalidateReceiptEmail(): () => Promise<void> {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: RECEIPT_EMAIL_KEY });
}

/** MUT-1077: dismissing the first-run card is the server's, so every device collapses it to the line; the cached state flips at once. */
export function useDismissEmailIntro() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.receiptEmailIntroSeen(),
    onMutate: () => {
      queryClient.setQueriesData<ReceiptEmail>({ queryKey: [...RECEIPT_EMAIL_KEY, 'state'] }, (old) => (old ? { ...old, introSeen: true } : old));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: RECEIPT_EMAIL_KEY }),
  });
}

/** MUT-1141: the account's switch. The cached state flips at once and rolls back when the server refuses. */
export function useSetReceiptEmailEnabled() {
  const queryClient = useQueryClient();
  const stateKey = [...RECEIPT_EMAIL_KEY, 'state'];
  return useMutation({
    mutationFn: (enabled: boolean) => api.setReceiptEmailEnabled(enabled),
    onMutate: async (enabled) => {
      await queryClient.cancelQueries({ queryKey: stateKey });
      const before = queryClient.getQueriesData<ReceiptEmail>({ queryKey: stateKey });
      queryClient.setQueriesData<ReceiptEmail>({ queryKey: stateKey }, (old) => (old ? { ...old, enabled } : old));
      return { before };
    },
    onError: (_error, _enabled, context) => {
      for (const [key, value] of context?.before ?? []) queryClient.setQueryData(key, value);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: RECEIPT_EMAIL_KEY }),
  });
}
