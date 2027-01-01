import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, apiErrorReason, type BusinessBill, type BusinessPackName } from '../api/client';
import { billNavigation, billPageUrl, trackBillOpened } from '../pages/profile/billPage';
import { ME_KEY } from '../session/me';
import { BILLING_KEY } from './billingQueries';

/** MUT-2630 / MUT-2634: each business's plan, meters and packs. Null: businesses aren't billed one by one. */
export const businessBillsQuery = queryOptions({
  queryKey: [...BILLING_KEY, 'businesses'] as const,
  queryFn: ({ signal }) => api.billingBusinesses({ signal }),
  staleTime: 30_000,
  retry: false,
});

/** Nobody pays for the business yet, or there is no card: both are done on its bill page. */
const ON_THE_BILL_PAGE: ReadonlySet<string> = new Set(['NO_PAYER', 'NO_PAYMENT_METHOD']);

function toBillPage(profileId: string, error: Error) {
  if (!(error instanceof ApiError) || !ON_THE_BILL_PAGE.has(apiErrorReason(error) ?? '')) return;
  trackBillOpened();
  billNavigation.assign(billPageUrl(profileId));
}

export function usePackPreview(profileId: string) {
  return useMutation({
    mutationFn: ({ pack, quantity }: { pack: BusinessPackName; quantity: number }) => api.previewPack(profileId, pack, quantity),
    onError: (error: Error) => toBillPage(profileId, error),
  });
}

/** `quantity` 0 removes the pack (from next month). */
export function useChangePack(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ pack, quantity, carriedMinor }: { pack: BusinessPackName; quantity: number; carriedMinor?: number | undefined }) => (quantity === 0 ? api.removePack(profileId, pack) : api.putPack(profileId, pack, quantity, carriedMinor)),
    onSuccess: (bill: BusinessBill) =>
      queryClient.setQueryData(businessBillsQuery.queryKey, (old) => (old ? { ...old, items: old.items.map((b) => (b.profileId === bill.profileId ? bill : b)) } : old)),
    onError: (error: Error) => toBillPage(profileId, error),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: businessBillsQuery.queryKey });
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}
