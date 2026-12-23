import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { api, ApiError, type Schemas } from '../api/client';
import { profileKey, useMeOrNull } from '../session/me';

/** MUT-1518 (ADR-743): the budget's reads and writes. The server owns the rules and every figure; a 404 means it is off. */
const budgetKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'budgets', ...rest);
const retry = (count: number, error: unknown) => !(error instanceof ApiError && error.status < 500) && count < 2;

/** Whether /v1/me names budgets for this person (the server's BUDGET, or their own grant). */
export function useBudgetOn(): boolean {
  return useMeOrNull()?.user.features.includes('budget') === true;
}

export function useBudgets(profileId: string, enabled = true) {
  return useQuery({ queryKey: budgetKey(profileId, 'list'), queryFn: () => api.budgets(profileId), enabled, retry });
}

export function useBudget(profileId: string, budgetId: string | null) {
  return useQuery({ queryKey: budgetKey(profileId, 'one', budgetId), queryFn: () => api.budget(profileId, budgetId!), enabled: budgetId !== null, retry });
}

export function useBudgetMonth(profileId: string, budgetId: string | null, month: string) {
  return useQuery({ queryKey: budgetKey(profileId, 'month', budgetId, month), queryFn: () => api.budgetMonth(profileId, budgetId!, month), enabled: budgetId !== null, retry, staleTime: 0 });
}

export function useBudgetGlimpse(profileId: string, month: string, enabled: boolean) {
  return useQuery({ queryKey: budgetKey(profileId, 'glimpse', month), queryFn: () => api.budgetGlimpse(profileId, month), enabled, retry, staleTime: 0 });
}

export function useBudgetLine(profileId: string, lineId: string | null) {
  return useQuery({ queryKey: budgetKey(profileId, 'line', lineId), queryFn: () => api.budgetLine(profileId, lineId!), enabled: lineId !== null, retry, staleTime: 0 });
}

/** The builder's two reads, together: what the records suggest, and what is left to ask. Read once per opening. */
export function useBudgetStart(profileId: string, year: number) {
  const { language } = useLanguage();
  return useQuery({
    queryKey: budgetKey(profileId, 'start', year, language),
    queryFn: async () => {
      // The questions first: their read seeds a new profile's categories, which the suggestions name.
      const { sets } = await api.budgetQuestionSets(profileId);
      return { sets, ...(await api.budgetSuggestions(profileId, year)) };
    },
    retry,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function useBudgetMutations(profileId: string) {
  const queryClient = useQueryClient();
  // A transfer shows on the person's other profile too, so every profile's budgets are read again.
  const refresh = () => queryClient.invalidateQueries({ predicate: (q) => q.queryKey.includes('budgets') });
  // Not awaited: a caller's own onSuccess (close the drawer, the toast, the event) must run before the page redraws and unmounts it.
  const done = () => void refresh();
  return {
    create: useMutation({ mutationFn: (v: { body: Schemas['CreateBudgetRequest']; key: string }) => api.createBudget(profileId, v.body, v.key), onSuccess: done }),
    remove: useMutation({ mutationFn: (budgetId: string) => api.deleteBudget(profileId, budgetId), onSuccess: done }),
    approve: useMutation({ mutationFn: (v: { budgetId: string; version: number }) => api.approveBudget(profileId, v.budgetId, v.version) }),
    unapprove: useMutation({ mutationFn: (v: { budgetId: string; version: number }) => api.unapproveBudget(profileId, v.budgetId, v.version) }),
    addLines: useMutation({ mutationFn: (v: { budgetId: string; lines: Schemas['NewBudgetLine'][]; key: string }) => api.addBudgetLines(profileId, v.budgetId, { lines: v.lines }, v.key), onSuccess: done }),
    updateLine: useMutation({ mutationFn: (v: { lineId: string; version: number; body: Schemas['BudgetLinePatch'] }) => api.updateBudgetLine(profileId, v.lineId, v.version, v.body), onSuccess: done }),
    removeLines: useMutation({ mutationFn: (lineIds: string[]) => api.removeBudgetLines(profileId, lineIds), onSuccess: done }),
    restoreLines: useMutation({ mutationFn: (lineIds: string[]) => api.restoreBudgetLines(profileId, lineIds), onSuccess: done }),
    refresh,
  };
}

export function useFiscalYear(profileId: string, enabled: boolean) {
  return useQuery({ queryKey: budgetKey(profileId, 'fiscal-year'), queryFn: () => api.fiscalYear(profileId), enabled, retry });
}

export function useSetFiscalYear(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (startMonth: number) => api.setFiscalYear(profileId, { startMonth }), onSuccess: () => queryClient.invalidateQueries({ queryKey: budgetKey(profileId) }) });
}
