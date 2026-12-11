import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type CreateExpenseCategoryRequest, type CreateExpenseRequest, type UpdateExpenseCategoryRequest, type Expense, type ExpenseListItem, type UpdateExpenseRequest } from '../api/client';
import { SCAN_POLL_MS, useCursorList } from './queries';
import { profileKey } from '../session/me';
import type { ExpenseFilters } from './filters';
import { invalidateGroups } from './expenseGroupQueries';
import { useLanguage } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';

/**
 * The portal's expense query and mutation hooks (MUT-44), in their own file
 * rather than queries.ts: that file's own comment says nothing in it mutates
 * or is placed in the cache ahead of the server — true of every hook there
 * until now. Expenses are the portal's first write. Lives under `data/`, not
 * a `hooks/` directory — that path segment is lint-banned from `src/hosted/**`
 * (it means the *local app's* hooks, hosted-portal.md §8, but the rule
 * matches on the literal segment name, not which hooks they are).
 * `useCursorList` is reused from queries.ts (exported for exactly this)
 * rather than duplicated.
 */

const PAGE_LIMIT = 50;
const STALE_MS = 30_000;

/**
 * `documentsOnly` (MUT-1652, MUT-1650 D1): a business profile's Expenses list shows only expenses with their receipt or
 * bill (`receipt=with`); the rest live in Needs receipt or the Without receipt row.
 */
export function useExpenses(profileId: string, filters: ExpenseFilters, documentsOnly = false) {
  // Keyed on exactly these five fields, not the caller's `filters` object as a
  // whole: ExpensesList passes its full ExpensesPageSearch (list filters *and*
  // the drawer's ?expense=/?newExpense= state), and keying on that would make
  // opening or closing the drawer look like a filter change — a fresh
  // useInfiniteQuery entry with no cached data, so a visible reload of the
  // list underneath for a value this call never even sends to the server.
  const key = {
    currency: filters.currency,
    categoryId: filters.categoryId,
    customerId: filters.customerId,
    from: filters.from,
    to: filters.to,
    anchor: filters.anchor,
    ...(documentsOnly ? { receipt: 'with' as const } : {}),
  };
  // The anchor starts the first page only (MUT-91); later pages follow its nextCursor.
  const { anchor, ...listFilters } = key;
  return useCursorList<ExpenseListItem>(profileKey(profileId, 'expenses', key), (cursor) =>
    api.expenses(profileId, { limit: PAGE_LIMIT, ...listFilters, ...(cursor ? { cursor } : { anchor }) }),
  );
}

export const expenseKey = (profileId: string, expenseId: string) => profileKey(profileId, 'expense', expenseId);

export function useExpense(profileId: string, expenseId: string) {
  return useQuery({
    queryKey: expenseKey(profileId, expenseId),
    queryFn: () => api.expense(profileId, expenseId),
    enabled: Boolean(expenseId),
    staleTime: STALE_MS,
    // MUT-56: a receipt reads "Checking…" for up to about 2 minutes after upload; look again until it settles.
    refetchInterval: (query) => (query.state.data?.receipts?.some((r) => r.scanStatus === 'PENDING') ? SCAN_POLL_MS : false),
  });
}

/**
 * MUT-464: a profile's categories in one portal language (the server names seeded ones in it), archived ones too
 * when `withArchived`. Under `profileKey(profileId, 'expense-categories')`, so invalidating that refreshes every one.
 */
export function expenseCategoriesKey(profileId: string, language: Language, withArchived = false) {
  return withArchived ? profileKey(profileId, 'expense-categories', 'with-archived', language) : profileKey(profileId, 'expense-categories', language);
}

export function useExpenseCategories(profileId: string) {
  const { language } = useLanguage();
  return useQuery({
    queryKey: expenseCategoriesKey(profileId, language),
    queryFn: () => api.expenseCategories(profileId),
    select: (data) => data.items,
    staleTime: STALE_MS,
  });
}

/** MUT-964: every category, archived too, each with its live expense count: the category editor's list. */
export function useAllExpenseCategories(profileId: string) {
  const { language } = useLanguage();
  return useQuery({
    queryKey: expenseCategoriesKey(profileId, language, true),
    queryFn: () => api.expenseCategories(profileId, { includeArchived: 'true' }),
    select: (data) => data.items,
    staleTime: STALE_MS,
  });
}

/** MUT-964: a new category; the attempt's key makes a retry after a timeout replay instead of adding twice. */
export function useCreateExpenseCategory(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: CreateExpenseCategoryRequest; idempotencyKey: string }) => api.createExpenseCategory(profileId, body, idempotencyKey),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'expense-categories') }),
  });
}

/** MUT-964: rename, archive or restore one category. */
export function useUpdateExpenseCategory(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ categoryId, body, version }: { categoryId: string; body: UpdateExpenseCategoryRequest; version: string }) => api.updateExpenseCategory(profileId, categoryId, body, version),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'expense-categories') });
      // A renamed category shows its new name on every expense row.
      queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'expenses') });
    },
  });
}

/**
 * MUT-254: the profile's vendors matching what was typed (`q` empty: the most recently used). The previous answer stays
 * up while the next one loads, so the list doesn't blink between keystrokes.
 */
export function useVendorSuggestions(profileId: string, q: string) {
  return useQuery({
    queryKey: profileKey(profileId, 'vendors', q),
    // The answer carries its own query, so the picker can tell a suggestion's `exact` is about what is typed now.
    queryFn: async () => ({ q, items: (await api.vendors(profileId, q ? { q, limit: 10 } : { limit: 10 })).items }),
    placeholderData: (previous) => previous,
    staleTime: STALE_MS,
  });
}

/** MUT-1486: the VAT period the profile files for now, for the Date filter's VAT period preset; null while it files none. */
export function useExpenseVatPeriod(profileId: string) {
  return useQuery({ queryKey: profileKey(profileId, 'vat-period-now'), queryFn: ({ signal }) => api.expenseVatPeriod(profileId, signal), select: (d) => d.period, staleTime: 5 * 60_000, retry: false });
}

export function invalidateExpenses(queryClient: ReturnType<typeof useQueryClient>, profileId: string) {
  queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'expenses') });
  // MUT-964: the category editor's counts.
  queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'expense-categories') });
  // MUT-254: a save may have created a vendor or moved its default category.
  queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'vendors') });
  queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'summary', 'expenses') });
  // MUT-175: Reports' spent figures and history
  queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'summary', 'activity') });
  // MUT-268: an expense's date, amount, category or very existence moves it in or out of groups (membership is computed when read).
  void invalidateGroups(queryClient, profileId);
}

export function useCreateExpense(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    // MUT-133 D5: the key comes from the drawer's attempt (data/attemptKey.ts), so a retry after a
    // timeout that actually landed replays instead of recording the expense twice.
    // MUT-628: `keepalive` is the save confirmation's held request going out as the tab closes.
    mutationFn: ({ body, idempotencyKey, keepalive }: { body: CreateExpenseRequest; idempotencyKey: string; keepalive?: boolean }) => api.createExpense(profileId, body, idempotencyKey, keepalive),
    onSuccess: () => invalidateExpenses(queryClient, profileId),
  });
}

export function useUpdateExpense(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ expenseId, body, version }: { expenseId: string; body: UpdateExpenseRequest; version: string }) =>
      api.updateExpense(profileId, expenseId, body, version),
    onSuccess: (_result: Expense, { expenseId }) => {
      invalidateExpenses(queryClient, profileId);
      queryClient.invalidateQueries({ queryKey: expenseKey(profileId, expenseId) });
    },
  });
}

export function useDeleteExpense(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (expenseId: string) => api.deleteExpense(profileId, expenseId),
    onSuccess: () => invalidateExpenses(queryClient, profileId),
  });
}
