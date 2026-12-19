import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type PayMethodInput } from '../api/client';
import { profileKey } from '../session/me';

/**
 * MUT-2277 (epic MUT-2274): the portal's ways-to-pay hooks. The business's set is one ordered list with a version (PUT
 * is a replace, If-Match); a customer's own choice is its own read. A write refreshes both.
 */
export const payMethodsKey = (profileId: string) => profileKey(profileId, 'pay-methods');
const customerKey = (profileId: string, customerId: string) => profileKey(profileId, 'pay-methods', 'customer', customerId);
const STALE_MS = 30_000;

export function usePayMethods(profileId: string, enabled = true) {
  return useQuery({ queryKey: payMethodsKey(profileId), queryFn: ({ signal }) => api.payMethods(profileId, signal), enabled, staleTime: STALE_MS, retry: false });
}

export function usePutPayMethods(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ version, methods }: { version: number; methods: PayMethodInput[] }) => api.putPayMethods(profileId, version, { methods }),
    onSuccess: (list) => {
      queryClient.setQueryData(payMethodsKey(profileId), list);
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'pay-methods', 'customer') });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: payMethodsKey(profileId) }),
  });
}

export function useCustomerPayMethods(profileId: string, customerId: string, enabled = true) {
  return useQuery({ queryKey: customerKey(profileId, customerId), queryFn: ({ signal }) => api.customerPayMethods(profileId, customerId, signal), enabled, staleTime: STALE_MS, retry: false });
}

export function useSetCustomerPayMethods(profileId: string, customerId: string) {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: customerKey(profileId, customerId) });
  const put = useMutation({ mutationFn: (ids: string[]) => api.putCustomerPayMethods(profileId, customerId, ids), onSuccess: refresh });
  const clear = useMutation({ mutationFn: () => api.clearCustomerPayMethods(profileId, customerId), onSuccess: refresh });
  return { put, clear };
}
