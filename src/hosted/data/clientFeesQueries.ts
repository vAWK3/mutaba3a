import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Schemas } from '../api/client';
import { profileKey } from '../session/me';
import { CLIENT_BOOKS_KEY } from './clientBooksQueries';

/**
 * MUT-1730 (epic MUT-1368): Bill clients' reads and writes (MUT-1726's customer link, MUT-1727's fee and charges).
 * The events are the server's (client_customer_linked, client_fee_set, client_fee_billed, client_charge_added); the
 * portal sends none. A 404 on billing means CLIENT_FEES is off or the person has no office: no Fees tab.
 */
export const CLIENT_BILLING_KEY = ['clientBilling'] as const;
const STALE_MS = 30_000;

/** The billing table; `off` once the server answers 404 (the tab stays away, never an error). */
export function useClientBilling(enabled: boolean) {
  const query = useQuery({
    queryKey: CLIENT_BILLING_KEY,
    enabled,
    retry: false,
    staleTime: STALE_MS,
    queryFn: ({ signal }) => api.clientBilling(signal).catch((error: unknown) => (error instanceof ApiError && error.status === 404 ? null : Promise.reject(error))),
  });
  return { query, off: query.data === null };
}

function useRefreshBilling() {
  const queryClient = useQueryClient();
  return (officeProfileId?: string) => {
    void queryClient.invalidateQueries({ queryKey: CLIENT_BILLING_KEY });
    void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY });
    if (officeProfileId) void queryClient.invalidateQueries({ queryKey: profileKey(officeProfileId, 'directory', 'customers') });
  };
}

/** PUT /v1/clients/{id}/customer-link: a customer of the office, or null to unlink. */
export function useSetCustomerLink() {
  const refresh = useRefreshBilling();
  return useMutation({
    mutationFn: ({ profileId, customerId }: { profileId: string; customerId: string | null; officeProfileId?: string }) => api.setClientCustomerLink(profileId, customerId),
    onSettled: (_done, _error, vars) => refresh(vars.officeProfileId),
  });
}

/** PUT /v1/clients/{id}/fee: set (a price change ends the old fee and starts a new one on the server) or end it. */
export function useSetClientFee() {
  const refresh = useRefreshBilling();
  return useMutation({
    mutationFn: ({ profileId, body }: { profileId: string; body: Schemas['SetClientFeeRequest'] }) => api.setClientFee(profileId, body),
    onSettled: () => refresh(),
  });
}

/** POST /v1/clients/{id}/charges: a one-off service, owed to the office. */
export function useAddClientCharge() {
  const refresh = useRefreshBilling();
  return useMutation({
    mutationFn: ({ profileId, body, idempotencyKey }: { profileId: string; body: Schemas['AddClientChargeRequest']; idempotencyKey: string }) => api.addClientCharge(profileId, body, idempotencyKey),
    onSettled: () => refresh(),
  });
}
