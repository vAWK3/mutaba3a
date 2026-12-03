import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '../api/client';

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
