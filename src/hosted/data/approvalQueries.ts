import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Expense } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { ME_KEY, profileKey } from '../session/me';
import { closedMonthOf } from './closeRules';
import { expenseKey, invalidateExpenses } from './expenseQueries';

/**
 * MUT-307 (firm-books §5, ux §3.2): the To approve queue, a decision, and the owner's switch. The queue is the first
 * page of GET /v1/expenses?approval=PENDING (oldest first on screen); its length is the tab's and Home's count.
 */

const QUEUE_LIMIT = 100;

export const approvalQueueKey = (profileId: string) => profileKey(profileId, 'expenses', 'approval-queue');

export function usePendingExpenses(profileId: string, enabled: boolean) {
  return useQuery({
    queryKey: approvalQueueKey(profileId),
    queryFn: ({ signal }) => api.expenses(profileId, { approval: 'PENDING', limit: QUEUE_LIMIT }, signal),
    // Oldest first: the person works down the queue in the order the money was spent.
    select: (page): Expense[] => [...page.items].reverse(),
    enabled,
    staleTime: 15_000,
  });
}

export function useDecideExpense(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ expense, decision, reason }: { expense: Expense; decision: 'APPROVED' | 'REJECTED'; reason?: string }) =>
      api.decideExpense(profileId, expense.id, { decision, ...(reason !== undefined ? { reason } : {}) }, String(expense.version)),
    onSuccess: (_saved, { expense, decision }) => {
      void trackPortal('expense_decided', { decision: decision === 'APPROVED' ? 'approved' : 'rejected' });
      void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, expense.id) });
    },
    // Decided or refused (stale, already decided), the queue and every total read the server again.
    onSettled: () => invalidateExpenses(queryClient, profileId),
  });
}

/** MUT-2767: several approved together, one after the other. One decided or changed meanwhile is passed over; a closed month stops nothing else and is named. */
export function useApproveExpenses(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (expenses: readonly Expense[]) => {
      let approved = 0;
      let closedMonth: string | null = null;
      let passed = false;
      for (const expense of expenses) {
        try {
          await api.decideExpense(profileId, expense.id, { decision: 'APPROVED' }, String(expense.version));
          approved += 1;
          void trackPortal('expense_decided', { decision: 'approved' });
        } catch (error) {
          const month = closedMonthOf(error);
          if (month) closedMonth = month;
          else if (error instanceof ApiError && error.code === 'CONFLICT') passed = true;
          else throw error;
        }
      }
      return { approved, closedMonth, passed };
    },
    onSettled: () => invalidateExpenses(queryClient, profileId),
  });
}

export function useSetFirmApproval(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requireApproval: boolean) => api.setFirmApproval(profileId, requireApproval),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      void queryClient.invalidateQueries({ queryKey: approvalQueueKey(profileId) });
    },
  });
}
