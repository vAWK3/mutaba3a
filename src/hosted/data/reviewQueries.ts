import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type ApproveIncomeInvoicesRequest, type ReceiptDocumentKind, type ReviewItem } from '../api/client';
import { useMeOrNull, profileKey } from '../session/me';
import { directionOfView, kindOfView, type ReviewGroupKey, type ReviewView } from './reviewRows';
import { useCursorList } from './queries';

/**
 * MUT-1491 (epic MUT-1402): To review's reads and writes. The flag is the server's (`review_inbox` in /v1/me features).
 * A write moves rows between the receipts library, the invoice inbox, the books and the
 * unsorted entries, so each refreshes the profile's reads.
 */

const STALE_MS = 15_000;
const PAGE_LIMIT = 50;
/** The most the server confirms in one call; more go in turn. */
const CONFIRM_CHUNK = 50;

export const reviewKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'review', ...rest);

/** Whether this person has To review: signed in, on a server with `review_inbox`. */
export function useReviewInbox(): boolean {
  const me = useMeOrNull();
  return me?.user.features.includes('review_inbox') === true;
}

/**
 * MUT-1630: how many items wait, for the Home pill's dot: zero (so no dot) on Home and on To review itself, where the count
 * is already in view, and wherever the person has no To review.
 */
export function useReviewWaiting(profileId: string | undefined, hide: boolean): number {
  const on = useReviewInbox();
  const counts = useReviewCounts(profileId ?? '', on && profileId !== undefined && !hide);
  return on && !hide ? (counts.data?.total ?? 0) : 0;
}

export function useReview(profileId: string, view: ReviewView, enabled = true) {
  const direction = directionOfView(view);
  const kind = kindOfView(view);
  return useCursorList<ReviewItem>(reviewKey(profileId, 'list', view), (cursor) => api.review(profileId, { limit: PAGE_LIMIT, ...(direction ? { direction } : {}), ...(kind ? { kind } : {}), ...(cursor ? { cursor } : {}) }), undefined, enabled);
}

/** MUT-2135: the newest rows of one Home group, only while the group has any. Under `reviewKey`, so every write refreshes it. */
export const HOME_GROUP_ROWS = 2;
export function useReviewNewest(profileId: string, group: ReviewGroupKey, enabled: boolean) {
  // A group's key is its view's name, so its filters are the view's.
  const direction = directionOfView(group);
  const kind = kindOfView(group);
  return useQuery({
    queryKey: reviewKey(profileId, 'newest', group),
    queryFn: ({ signal }) => api.review(profileId, { limit: HOME_GROUP_ROWS, ...(direction ? { direction } : {}), ...(kind ? { kind } : {}) }, signal),
    enabled,
    staleTime: STALE_MS,
  });
}

export function useReviewCounts(profileId: string, enabled: boolean) {
  return useQuery({ queryKey: reviewKey(profileId, 'counts'), queryFn: ({ signal }) => api.reviewCounts(profileId, signal), enabled, staleTime: STALE_MS });
}

/** After a write: this list and count, and everything the moved records show up in. */
function useRefresh(profileId: string) {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
}

const newKey = () => crypto.randomUUID();

export function useRouteItem(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: ({ item, direction, profileId: toProfile }: { item: ReviewItem; direction?: 'IN' | 'OUT'; profileId?: string }) =>
      api.reviewRoute(profileId, item.id, item.version, toProfile ? { profileId: toProfile } : { direction }, newKey()),
    onSettled: refresh,
  });
}

export function useConfirmItems(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: async (items: ReviewItem[]) => {
      const results: Awaited<ReturnType<typeof api.reviewConfirm>>['results'] = [];
      for (let at = 0; at < items.length; at += CONFIRM_CHUNK) results.push(...(await api.reviewConfirm(profileId, items.slice(at, at + CONFIRM_CHUNK).map((i) => ({ id: i.id, version: i.version })), newKey())).results);
      return { results };
    },
    onSettled: refresh,
  });
}

/** MUT-2793: each day as one daily total, in one request. */
export function useApproveDays(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: (days: NonNullable<ApproveIncomeInvoicesRequest['dailyTotals']>) => api.approveIncomeInvoices(profileId, { dailyTotals: days }, newKey()),
    onSettled: refresh,
  });
}

/** MUT-2793: Undo of the daily totals one Confirm made, one after another. */
export function useUndoDays(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: async (receivableIds: string[]) => {
      for (const id of receivableIds) await api.undoDailyTotal(profileId, id, newKey());
    },
    onSettled: refresh,
  });
}

export function useSetDocumentKind(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: ({ item, documentKind }: { item: ReviewItem; documentKind: ReceiptDocumentKind }) => api.setReceiptDocumentKind(profileId, item.opens.id, item.version, documentKind),
    onSettled: refresh,
  });
}

export function useFileEntry(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: (item: ReviewItem) => api.fileInboxEntry(profileId, item.opens.id, item.direction === 'IN' ? 'IN' : 'OUT', newKey()),
    onSettled: refresh,
  });
}

/** MUT-1365: Remove on a copy that is already in another profile: the receipt is deleted here (the server keeps it 30 days). */
export function useRemoveItem(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: (item: ReviewItem) => api.deleteLibraryReceipt(profileId, item.opens.id),
    onSettled: refresh,
  });
}

/** MUT-2236 (ADR-708): Delete on an agent's waiting expense: the expense goes with its receipts (nothing of it was counted). */
export function useDeleteAgentExpense(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: (item: ReviewItem) => api.deleteExpense(profileId, item.opens.id),
    onSettled: refresh,
  });
}
