import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type AllocationCheck, type AllocationCheckRequest, type HostedProfile } from '../api/client';
import { offers } from './jurisdiction';
import { profileKey } from '../session/me';
import { trackAllocationChecked } from '../analytics/allocationAnalytics';
import { expenseKey, invalidateExpenses } from './expenseQueries';

/**
 * MUT-574 (ADR-629): the Tax Authority allocation check. Whether the profile is connected decides every entry point
 * (the ✦ row, Fill, the checks after a save or an approve): not connected, nothing here shows and MUT-557's field is
 * as it was.
 */

/** True only when the profile's Tax Authority connection is live; off (404), signed out, personal, a country without one (never asked) and any error read false. */
export function useTaxAuthorityConnected(profile: Pick<HostedProfile, 'id' | 'business' | 'jurisdiction'> | null | undefined): boolean {
  const enabled = Boolean(profile?.business) && offers(profile, 'CLEARANCE');
  const id = profile?.id ?? '';
  const query = useQuery({
    queryKey: profileKey(id, 'issuing', 'tax-authority'),
    queryFn: ({ signal }) => api.taxAuthorityStatus(id, signal),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
  return enabled && query.data?.state === 'connected';
}

/** A draft check: the number, and what the person has to compare. Keeps nothing. */
export function useAllocationCheck(profileId: string) {
  return useMutation<AllocationCheck, Error, AllocationCheckRequest>({ mutationFn: (body) => api.allocationCheck(profileId, body) });
}

/** The check of a saved expense (the expense keeps the answer): its queries refresh. */
export function useCheckSavedExpense(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ expenseId, entry }: { expenseId: string; entry: 'more' | 'expense' | 'review' }) => api.expenseAllocationCheck(profileId, expenseId, { entry }),
    onSettled: (_answer, _error, { expenseId }) => {
      void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, expenseId) });
      invalidateExpenses(queryClient, profileId);
    },
  });
}

/** The reason a check was refused before it ran, as the portal routes it. */
export type AllocationRefusal = 'not_connected' | 'issuer_details' | 'invalid' | 'off' | null;

export function allocationRefusalOf(error: unknown): AllocationRefusal {
  if (!(error instanceof ApiError)) return null;
  const reason = (error.details as { reason?: unknown } | null)?.reason;
  const code = typeof reason === 'string' ? reason : error.code;
  if (code === 'TAX_AUTHORITY_NOT_CONNECTED') return 'not_connected';
  if (code === 'ISSUER_DETAILS_REQUIRED') return 'issuer_details';
  if (code === 'ALLOCATION_NUMBER_INVALID') return 'invalid';
  if (code === 'TAX_AUTHORITY_OFF') return 'off';
  return null;
}

/** A saved expense is worth checking after a save: it has a number, the profile is connected and no answer is kept. */
export function needsAllocationCheck(expense: { allocationNumber?: string | null; allocationCheck?: unknown }, connected: boolean): boolean {
  return connected && Boolean(expense.allocationNumber) && (expense.allocationCheck ?? null) === null;
}

/**
 * MUT-574 (ADR-629): the check after approving, in To review and in receipt review. Fire and forget: it never blocks or
 * delays the approve, and a refusal (no number 422, not connected 409, off 404) is ignored. Not connected: does nothing.
 */
export function useCheckAfterApprove(profile: Pick<HostedProfile, 'id' | 'business' | 'jurisdiction'> | null | undefined): (expenseId: string) => void {
  const connected = useTaxAuthorityConnected(profile);
  const { mutateAsync } = useCheckSavedExpense(profile?.id ?? '');
  return (expenseId) => {
    if (!connected) return;
    mutateAsync({ expenseId, entry: 'review' })
      .then((answer) => trackAllocationChecked(answer, { entry: 'review', trigger: 'approve' }))
      .catch(() => undefined);
  };
}
