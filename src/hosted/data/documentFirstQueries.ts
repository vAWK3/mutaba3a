import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Expense, type WithoutBucketCurrency, type WithoutDocumentItem } from '../api/client';
import { profileKey } from '../session/me';
import { needsReceiptKey } from './bankStatementQueries';
import { booksCheckKey } from './booksCheckQueries';
import { invalidateExpenses } from './expenseQueries';

/**
 * MUT-1652 (ADR-497, epic MUT-1650): the portal's document-first reads and writes. The Without receipt bucket keys under
 * `expenses`, so every expense write (`invalidateExpenses`) refreshes it; the Without document bucket keys under
 * `documents-due`, so Not for invoice, Back and an attached outside invoice refresh it. A 404 or 403 means "not here"
 * (invoicing off, a personal profile, signed out): the row stays hidden and the read is not retried.
 */

const STALE_MS = 15_000;
const BUCKET_PAGE = 50;
/** The server takes at most 500 ids per unwaive (ADR-497 d3); a bigger month's undo goes in turns. */
const UNWAIVE_CHUNK = 500;

export interface BucketPeriod {
  from?: string;
  to?: string;
}

export const withoutReceiptKey = (profileId: string, period: BucketPeriod = {}) => profileKey(profileId, 'expenses', 'without-receipt', period);
export const withoutDocumentKey = (profileId: string, period: BucketPeriod = {}) => profileKey(profileId, 'documents-due', 'without-document', period);

export const isBucketOff = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 403);
const retryUnlessOff = (failures: number, error: unknown) => !isBucketOff(error) && failures < 2;

export interface BucketPages<T> {
  /** Per currency, identical on every page (the server's totals, never summed across currencies). */
  currencies: WithoutBucketCurrency[];
  items: T[];
}

export function joined<T>(pages: ReadonlyArray<{ currencies: WithoutBucketCurrency[]; items: T[] }>): BucketPages<T> {
  return { currencies: pages[0]?.currencies ?? [], items: pages.flatMap((p) => p.items) };
}

const compactPeriod = (period: BucketPeriod): BucketPeriod => ({ ...(period.from ? { from: period.from } : {}), ...(period.to ? { to: period.to } : {}) });

/** D7/D8: expenses marked No receipt that still have none, for the same period as the list. */
export function useWithoutReceipt(profileId: string, period: BucketPeriod, enabled: boolean) {
  const p = compactPeriod(period);
  return useInfiniteQuery({
    queryKey: withoutReceiptKey(profileId, p),
    queryFn: ({ pageParam, signal }) => api.withoutReceipt(profileId, { ...p, limit: BUCKET_PAGE, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (data) => joined<Expense>(data.pages),
    staleTime: STALE_MS,
    enabled,
    retry: retryUnlessOff,
  });
}

/** D9: money received marked not for invoice, with no document. */
export function useWithoutDocument(profileId: string, period: BucketPeriod, enabled: boolean) {
  const p = compactPeriod(period);
  return useInfiniteQuery({
    queryKey: withoutDocumentKey(profileId, p),
    queryFn: ({ pageParam, signal }) => api.withoutDocument(profileId, { ...p, limit: BUCKET_PAGE, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (data) => joined<WithoutDocumentItem>(data.pages),
    staleTime: STALE_MS,
    enabled,
    retry: retryUnlessOff,
  });
}

/** A No receipt mark moves a row between Needs receipt and the bucket: both lists, and the expenses list, read again. */
export function refreshAfterMark(queryClient: ReturnType<typeof useQueryClient>, profileId: string) {
  invalidateExpenses(queryClient, profileId);
  void queryClient.invalidateQueries({ queryKey: needsReceiptKey(profileId) });
  void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId) });
}

/** D6: every row Needs receipt lists under `month` (YYYY-MM) marked No receipt; answers the ids for the undo. */
export function useWaiveNeedsMonth(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (month: string) => api.waiveNeedsReceiptMonth(profileId, month),
    onSettled: () => refreshAfterMark(queryClient, profileId),
  });
}

/** MUT-2767: chosen Needs receipt rows marked Without receipt, one or up to 500 together; answers the ids for the undo. */
export function useWaiveReceipts(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]): Promise<{ ids: string[] }> => {
      const [only] = ids;
      if (only === undefined || ids.length > 1) return api.waiveReceipts(profileId, ids);
      await api.setReceiptWaived(profileId, only, true);
      return { ids };
    },
    onSettled: () => refreshAfterMark(queryClient, profileId),
  });
}

/** The undo of the month mark, and a bucket row's Needs a receipt: the mark comes off these ids. */
export function useUnwaiveReceipts(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const changed: string[] = [];
      for (let i = 0; i < ids.length; i += UNWAIVE_CHUNK) changed.push(...(await api.unwaiveReceipts(profileId, ids.slice(i, i + UNWAIVE_CHUNK))).ids);
      return { ids: changed };
    },
    onSettled: () => refreshAfterMark(queryClient, profileId),
  });
}
