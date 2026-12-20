import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type HostedProfile, type InvoiceCopies, type InvoiceCopyEmail, type Me } from '../api/client';
import { useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { inboxMayShow, incomeInvoicesKey, isInboxOff } from './incomeInvoiceQueries';

/**
 * MUT-1297 (ADR-458): the profile's address for invoice copies (/v1/invoice-copies). Asked only where `/v1/me` names
 * `invoice_copies` and the inbox may show; a 403 or 404 afterwards (the switch turned off, the person lost the inbox)
 * means "not here", never retried. Keys under the inbox's, so its invalidations refresh these too.
 */

export const INVOICE_COPIES_FEATURE = 'invoice_copies';
export const invoiceCopiesKey = (profileId: string, ...rest: unknown[]) => incomeInvoicesKey(profileId, 'copies', ...rest);
const STALE_MS = 30_000;

const retryUnlessOff = (failures: number, error: unknown) => !isInboxOff(error) && failures < 1;

export function copiesMayShow(me: Pick<Me, 'user'> | null, profile: Pick<HostedProfile, 'type' | 'owned' | 'writerOfRecord' | 'managedInMalafat'> & Partial<Pick<HostedProfile, 'moneyInMtb3a'>>, local: boolean): boolean {
  return inboxMayShow(me, profile, local) && me !== null && me.user.features.includes(INVOICE_COPIES_FEATURE);
}

export function useCopiesMayShow(profile: HostedProfile): boolean {
  return copiesMayShow(useMeOrNull(), profile, useIsLocalMode());
}

export function useInvoiceCopies(profileId: string, enabled: boolean) {
  return useQuery({
    queryKey: invoiceCopiesKey(profileId),
    queryFn: () => api.invoiceCopies(profileId),
    staleTime: STALE_MS,
    enabled,
    retry: retryUnlessOff,
  });
}

/** Recent emails: only while the drawer is open. */
export function useInvoiceCopyEmails(profileId: string, open: boolean) {
  return useQuery({
    queryKey: invoiceCopiesKey(profileId, 'emails'),
    queryFn: () => api.invoiceCopyEmails(profileId),
    staleTime: STALE_MS,
    enabled: open,
    retry: retryUnlessOff,
  });
}

/** On or off. The cached address flips at once and rolls back when the server refuses. */
export function useSetInvoiceCopiesEnabled(profileId: string) {
  const queryClient = useQueryClient();
  const key = invoiceCopiesKey(profileId);
  return useMutation({
    mutationFn: (enabled: boolean) => api.setInvoiceCopiesEnabled(profileId, enabled),
    onMutate: async (enabled) => {
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      const before = queryClient.getQueryData<InvoiceCopies>(key);
      if (before) queryClient.setQueryData<InvoiceCopies>(key, { ...before, enabled });
      return { before };
    },
    onError: (_error, _enabled, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before);
    },
    onSuccess: (data) => queryClient.setQueryData(key, data),
  });
}

/** A new address, on; the caller holds the attempt's Idempotency-Key so a retry answers the same one. */
export function useReplaceInvoiceCopiesAddress(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (idempotencyKey: string) => api.replaceInvoiceCopiesAddress(profileId, idempotencyKey),
    onSuccess: (data) => queryClient.setQueryData(invoiceCopiesKey(profileId), data),
  });
}

/** The status chip's tone (DESIGN.md roles): to review mint, duplicate and not accepted rose, held butter. */
export type CopyEmailTone = 'ok' | 'error' | 'warn' | 'neutral';
export function copyEmailToneOf(outcome: InvoiceCopyEmail['outcome']): CopyEmailTone {
  switch (outcome) {
    case 'to_review':
      return 'ok';
    case 'duplicate':
    case 'not_accepted':
      return 'error';
    case 'held':
      return 'warn';
    default:
      return 'neutral';
  }
}
