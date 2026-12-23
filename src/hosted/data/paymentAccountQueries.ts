import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type CreatePaymentAccountRequest, type UpdatePaymentAccountRequest } from '../api/client';
import { profileKey } from '../session/me';
import { invalidateStatementSchedule } from './statementScheduleQueries';

/** MUT-1472/1473: the profile's cards and bank accounts, and how a vendor was paid last. */
const STALE_MS = 30_000;
export const paymentAccountsKey = (profileId: string) => profileKey(profileId, 'payment-accounts');

export function usePaymentAccounts(profileId: string, enabled = true) {
  return useQuery({ queryKey: paymentAccountsKey(profileId), queryFn: () => api.paymentAccounts(profileId), select: (data) => data.items, enabled, staleTime: STALE_MS });
}

/** MUT-2252: the settings section's list, removed accounts included (the server lists them only on request). The key sits under `paymentAccountsKey`, so every write refreshes it. */
export function useAllPaymentAccounts(profileId: string) {
  return useQuery({ queryKey: [...paymentAccountsKey(profileId), 'with-removed'], queryFn: () => api.paymentAccounts(profileId, { includeArchived: true }), select: (data) => data.items, staleTime: STALE_MS });
}

export function useCreatePaymentAccount(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: CreatePaymentAccountRequest; idempotencyKey: string }) => api.createPaymentAccount(profileId, body, idempotencyKey),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentAccountsKey(profileId) });
      invalidateStatementSchedule(queryClient, profileId);
    },
  });
}

export function useUpdatePaymentAccount(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ accountId, body, version }: { accountId: string; body: UpdatePaymentAccountRequest; version: number }) => api.updatePaymentAccount(profileId, accountId, body, version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentAccountsKey(profileId) });
      invalidateStatementSchedule(queryClient, profileId);
    },
  });
}

/** "As last time": the vendor's newest payment answer and account; off until the vendor is a saved one. */
export function useVendorLastPayment(profileId: string, vendorId: string | null) {
  return useQuery({ queryKey: profileKey(profileId, 'vendor-last-payment', vendorId ?? ''), queryFn: () => api.vendorLastPayment(profileId, vendorId ?? ''), enabled: Boolean(vendorId), staleTime: STALE_MS });
}
