import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { api, ApiError, type ReceiptDisposition } from '../api/client';
import { ME_KEY, profileKey } from '../session/me';
import { DESK_PAGE, feedBounds, feedKinds, firstDay, lastDay, type KindFilter, type Period } from '../pages/client-books/clientBooksRules';
import { useCursorList } from './queries';
import { expenseCategoriesKey } from './expenseQueries';

/**
 * MUT-562: the Client books desk's reads (MUT-575's routes). The list is the accountant's own (`['clientBooks']`, no
 * profile); everything about one client lives under that client's profile key, so the "no longer shared" state can
 * drop it all at once. Every client read is read-only: there is no write here but Remove on an ended row.
 */

export const CLIENT_BOOKS_KEY = ['clientBooks'] as const;
const STALE_MS = 30_000;
/** A signed URL is fetched again this long before it expires (receiptQueries' margin). */
const URL_MARGIN_MS = 60_000;

export function useClientBooks() {
  return useQuery({ queryKey: CLIENT_BOOKS_KEY, queryFn: ({ signal }) => api.clientBooks(signal), staleTime: STALE_MS });
}

/** Remove an ended client from the list (MUT-575: it sets dismissedAt; the owner sees nothing change). */
export function useRemoveClientBook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (profileId: string) => api.removeClientBook(profileId),
    onSuccess: (_, profileId) => {
      queryClient.removeQueries({ queryKey: profileKey(profileId) });
      void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY });
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}

/** One client's entries for a period and type, newest money date first, a page of 100 at a time. */
export function useClientEntries(profileId: string, period: Period, kind: KindFilter | undefined) {
  const bounds = feedBounds(period);
  const kinds = feedKinds(kind);
  return useCursorList(profileKey(profileId, 'clientBooks', 'entries', { ...bounds, kinds }), (cursor) =>
    api.profileEntries(profileId, { ...bounds, kinds, limit: DESK_PAGE, cursor }),
  );
}

/** The period's totals per currency (`/v1/summaries/activity`, whole months). */
export function useClientTotals(profileId: string, period: Period) {
  const from = firstDay(period.from);
  const to = lastDay(period.to);
  return useQuery({
    queryKey: profileKey(profileId, 'clientBooks', 'totals', from, to),
    queryFn: () => api.activitySummary(profileId, { from, to, bucket: 'month' }),
    staleTime: STALE_MS,
  });
}

/** Category names (archived too), in the portal's language, for the table's Category column. */
export function useClientCategories(profileId: string) {
  const { language } = useLanguage();
  return useQuery({
    queryKey: expenseCategoriesKey(profileId, language, true),
    queryFn: () => api.expenseCategories(profileId, { includeArchived: 'true' }),
    staleTime: STALE_MS,
    select: (page) => new Map(page.items.map((category) => [category.id, category.name])),
  });
}

/** An expense with its receipts, for the receipt pane. */
export function useClientExpense(profileId: string, expenseId: string | undefined) {
  return useQuery({
    queryKey: profileKey(profileId, 'clientBooks', 'expense', expenseId),
    queryFn: () => api.expense(profileId, expenseId!),
    enabled: expenseId !== undefined,
    staleTime: STALE_MS,
  });
}

/** A receipt's signed URL; `inline` previews (MUT-575 S4), `attachment` saves. Fetched again before it expires. */
export function useClientReceiptUrl(profileId: string, expenseId: string, receiptId: string, disposition: ReceiptDisposition, enabled = true) {
  return useQuery({
    queryKey: profileKey(profileId, 'clientBooks', 'receiptUrl', expenseId, receiptId, disposition),
    queryFn: () => api.expenseReceiptDownload(profileId, expenseId, receiptId, disposition),
    enabled,
    staleTime: (query) => {
      const expiresAt = query.state.data?.expiresAt;
      return expiresAt ? Math.max(0, new Date(expiresAt).getTime() - Date.now() - URL_MARGIN_MS) : 0;
    },
  });
}

/** A client read answering 404: the owner stopped sharing (or is closing their account) since the page opened. */
export function isClientGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** Forget everything about a client that ended mid-session, and ask the list and /v1/me again (the row turns faded). */
export function useForgetClient() {
  const queryClient = useQueryClient();
  return useCallback(
    (profileId: string) => {
      queryClient.removeQueries({ queryKey: profileKey(profileId), type: 'inactive' });
      void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY });
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
    [queryClient],
  );
}

/** MUT-762: the accountant's phone note for a client; the desk re-reads so the row shows it. */
export function useSetClientContactPhone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ profileId, contactPhone }: { profileId: string; contactPhone: string | null }) => api.setClientContactPhone(profileId, contactPhone),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY }),
  });
}

/**
 * MUT-762: a client's issued invoices in the period, read-only. The server answers only where the owner holds the
 * `invoicing` feature (404, or 403 for a profile that does not): that is "no Invoices part", never an error on screen.
 */
export function useClientInvoices(profileId: string, period: Period) {
  return useQuery({
    queryKey: profileKey(profileId, 'clientBook', 'invoices', period.from, period.to),
    queryFn: async ({ signal }) => {
      try {
        return { available: true as const, items: (await api.issuedDocuments(profileId, { from: firstDay(period.from), to: lastDay(period.to) }, signal)).items };
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return { available: false as const, items: [] };
        throw error;
      }
    },
    staleTime: STALE_MS,
    retry: false,
  });
}

/**
 * MUT-799 (TD-390): what a firm client owes, per currency, read-only. The server answers only for a firm profile (409), and
 * an accountant without the grant or the plan gets a refusal: that is "no We owe part", never an error on screen.
 */
export function useClientPayables(profileId: string) {
  return useQuery({
    queryKey: profileKey(profileId, 'clientBook', 'payables'),
    queryFn: async () => {
      try {
        return { available: true as const, summary: await api.payablesSummary(profileId) };
      } catch {
        return { available: false as const, summary: null };
      }
    },
    staleTime: STALE_MS,
    retry: false,
  });
}

export function useClientInvoice(profileId: string, documentId: string) {
  return useQuery({
    queryKey: profileKey(profileId, 'clientBook', 'invoice', documentId),
    queryFn: ({ signal }) => api.issuedDocument(profileId, documentId, signal),
    retry: false,
  });
}

/**
 * MUT-1408 (AC 4): a typed full ID number (8 or 9 digits) that no loaded row holds: the server's digest match over the
 * accountant's own readable books. Asked once per number (the server limits 30 a minute); a miss or a failure is not retried.
 */
export function useClientIdLookup(idNumber: string | null) {
  return useQuery({
    queryKey: [...CLIENT_BOOKS_KEY, 'idLookup', idNumber],
    queryFn: ({ signal }) => api.clientBooksWithId(idNumber!, signal),
    enabled: idNumber !== null,
    staleTime: STALE_MS,
    retry: false,
  });
}
