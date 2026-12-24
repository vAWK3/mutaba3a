import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { ME_KEY, profileKey } from '../session/me';
import { invalidateExpenses } from './expenseQueries';

/** MUT-312 (firm-books §9, ux §3.3): Firm › Month close's server state, under the profile's keys. */

export const monthCloseKey = (profileId: string) => profileKey(profileId, 'month-close');

export function useMonthClose(profileId: string, enabled = true, fresh = false) {
  return useQuery({ queryKey: monthCloseKey(profileId), queryFn: ({ signal }) => api.monthClose(profileId, signal), enabled, retry: false, ...(fresh ? { refetchOnMount: 'always' as const } : {}) });
}

function useRefresh(profileId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: monthCloseKey(profileId) });
    // /v1/me carries closedThroughMonth: lists mark closed months and the drawers name a refusal's month from it.
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
    invalidateExpenses(queryClient, profileId);
  };
}

export function useCloseMonth(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: (month: string) => api.closeMonth(profileId, month),
    onSuccess: () => void trackPortal('month_closed', {}),
    onSettled: refresh,
  });
}

export function useReopenMonth(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: ({ month, reason }: { month: string; reason: string }) => api.reopenMonth(profileId, month, reason),
    onSuccess: () => void trackPortal('month_reopened', {}),
    onSettled: refresh,
  });
}
