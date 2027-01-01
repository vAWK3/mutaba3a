import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, type IssuedDocument } from '../api/client';
import { profileKey } from '../session/me';
import { issuedKey } from './issuedQueries';
import { invalidateIncome } from './incomeQueries';

const onInvoiceKey = (profileId: string, documentId: string) => issuedKey(profileId, 'on-invoice', documentId);

/** MUT-2829: money moved on or off an invoice: the invoice as the server answered it, and everything that shows income read again. */
export function moneyMovedOnInvoice(queryClient: QueryClient, profileId: string, invoice: IssuedDocument): void {
  queryClient.setQueryData(issuedKey(profileId, 'doc', invoice.id), invoice);
  void queryClient.invalidateQueries({ queryKey: issuedKey(profileId) });
  for (const scope of ['documents-due', 'directory', 'customer']) void queryClient.invalidateQueries({ queryKey: profileKey(profileId, scope) });
  invalidateIncome(queryClient, profileId);
}

/** MUT-2829: the payments "Same payment" put on this tax invoice that can still be taken off; null asks nothing. */
export function usePaymentsOnInvoice(profileId: string, documentId: string | null) {
  return useQuery({
    queryKey: onInvoiceKey(profileId, documentId ?? ''),
    queryFn: async ({ signal }) => (await api.recordedMoney(profileId, { documentId: documentId! }, signal)).onInvoice,
    enabled: documentId !== null,
    retry: false,
  });
}

export function useTakePaymentOff(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, paymentId }: { documentId: string; paymentId: string }) => api.takePaymentOffInvoice(profileId, documentId, paymentId),
    onSuccess: (invoice) => moneyMovedOnInvoice(queryClient, profileId, invoice),
  });
}
