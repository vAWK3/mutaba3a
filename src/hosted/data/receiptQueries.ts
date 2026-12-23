import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type Query, type QueryClient } from '@tanstack/react-query';
import { ApiError, api, apiErrorReason, type ApproveReceiptRequest, type ExpenseDetail, type ExpenseReceipt, type ReceiptDisposition, type ReceiptListItem } from '../api/client';
import { profileKey } from '../session/me';
import { useCursorList } from './queries';
import { expenseKey, invalidateExpenses } from './expenseQueries';
import { uploadExpenseReceipt, uploadLibraryReceipt } from './receiptUpload';
import { BILLING_KEY } from './billingQueries';
import { useSignedFile } from './signedFile';
import type { ReceiptStatusFilter } from './filters';
import type { ReceiptListFilters } from './receiptFilters';
import { batchIdFor } from './booksCheckBatch';
import { useHeldReceiptIds } from './heldReceiptDelete';

/**
 * The receipts library in the portal (MUT-260 over MUT-255's /v1/receipts): the gallery's pages, the counts that
 * also say whether the library is on (D4, A11), one receipt, its signed originals (D5), library uploads (D9) and
 * approve (D8). Everything keys under `['p', profileId, 'receipts', …]`, so one invalidation refreshes it all.
 */

export const RECEIPT_PAGE_LIMIT = 24;
const COUNTS_STALE_MS = 60_000;
const RECEIPT_STALE_MS = 30_000;

export const receiptsKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'receipts', ...rest);
export const receiptKey = (profileId: string, receiptId: string) => receiptsKey(profileId, 'one', receiptId);

/** A13: the URL's status as the server's filter; `all` sends none. */
export function filingStatusOf(status: ReceiptStatusFilter): 'TO_REVIEW' | 'FILED' | undefined {
  if (status === 'to_review') return 'TO_REVIEW';
  if (status === 'filed') return 'FILED';
  return undefined;
}

/**
 * A page of receipts. `limit` (MUT-657) is in the key as well as the request, so home's short To review strip never
 * shares, or cuts, the gallery's pages.
 */
export function useReceipts(profileId: string, status: ReceiptStatusFilter, limit: number = RECEIPT_PAGE_LIMIT) {
  const filingStatus = filingStatusOf(status);
  const list = useCursorList<ReceiptListItem>(
    receiptsKey(profileId, 'list', status, limit),
    (cursor) => api.listReceipts(profileId, { limit, ...(filingStatus ? { filingStatus } : {}), ...(cursor ? { cursor } : {}) }),
    undefined,
    true,
    listReading.interval,
  );
  useReadSettled(profileId, list.data);
  return list;
}

/**
 * MUT-1334: the gallery's pages under the date filters and sort (MUT-1335), with how many receipts match (`matchingCount`,
 * on the first page). Each filter set caches on its own key, so changing a filter starts a fresh list.
 */
export function useReceiptsPage(profileId: string, status: ReceiptStatusFilter, filters: ReceiptListFilters) {
  const filingStatus = filingStatusOf(status);
  const query = useInfiniteQuery({
    queryKey: receiptsKey(profileId, 'list', status, RECEIPT_PAGE_LIMIT, filters),
    queryFn: ({ pageParam }) => api.listReceipts(profileId, { limit: RECEIPT_PAGE_LIMIT, ...(filingStatus ? { filingStatus } : {}), ...filters, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (data) => ({ items: data.pages.flatMap((page) => page.items), matchingCount: data.pages[0]?.matchingCount ?? null }),
    staleTime: 30_000,
    refetchInterval: listReading.interval,
  });
  useReadSettled(profileId, query.data?.items);
  return query;
}

/** A11: 404 (the library off, or signed out) and 503 (no bucket) both mean "not here", and are never retried. */
export function isLibraryOff(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 503);
}

export type ReceiptsAvailability = 'checking' | 'on' | 'off';

export function useReceiptCounts(profileId: string) {
  const query = useQuery({
    queryKey: receiptsKey(profileId, 'counts'),
    queryFn: () => api.receiptCounts(profileId),
    staleTime: COUNTS_STALE_MS,
    retry: (failures, error) => !isLibraryOff(error) && failures < 2,
  });
  // MUT-430: files being deleted behind an Undo toast are already off the To review count.
  const held = useHeldReceiptIds(profileId).size;
  const data = query.data;
  return held > 0 && data ? { ...query, data: { ...data, toReview: Math.max(0, data.toReview - held) } } : query;
}

/**
 * Whether the library is on for this profile (D4): on once the counts answer, off on a 404 or 503. Any other failure
 * (the network, a 500) keeps the tab: the library is there, only its count is unknown.
 */
export function useReceiptsAvailability(profileId: string): { availability: ReceiptsAvailability; toReview: number | null } {
  const counts = useReceiptCounts(profileId);
  // A refetch that says "off" wins over counts cached from before (the library turned off mid-session).
  if (counts.isError && isLibraryOff(counts.error)) return { availability: 'off', toReview: null };
  if (counts.data) return { availability: 'on', toReview: counts.data.toReview };
  if (counts.isError) return { availability: 'on', toReview: null };
  return { availability: 'checking', toReview: null };
}

/** MUT-441 §4: while the server reads a receipt, its page re-reads it this often, for at most this long. */
export const READING_POLL_MS = 3_000;
export const READING_POLL_MAX_MS = 120_000;

type ReceiptQuery = Query<ExpenseReceipt, Error, ExpenseReceipt, readonly unknown[]>;

/**
 * MUT-441 / MUT-934: poll a query while something in it is still being read, for two minutes from when it was first seen
 * pending (wall clock, not `dataUpdatedAt`: a refetch that fails leaves that where it was, which would never reach the
 * limit; MUT-441 review). The window is kept per query object, so it survives a remount. A pending id not seen before
 * (a new upload) starts a fresh window; a failed refetch or nothing pending stops it.
 */
function boundedPoll<D>(pendingIds: (data: D | undefined) => readonly string[]) {
  type Pollable = { state: { data?: D | undefined; status: string } };
  const since = new WeakMap<object, number>();
  const seen = new WeakMap<object, Set<string>>();
  const timedOut = (query: object): boolean => {
    const at = since.get(query);
    return at !== undefined && Date.now() - at >= READING_POLL_MAX_MS;
  };
  const interval = (query: Pollable): number | false => {
    const ids = pendingIds(query.state.data);
    if (ids.length === 0) {
      since.delete(query);
      seen.delete(query);
      return false;
    }
    const known = seen.get(query) ?? new Set<string>();
    const fresh = ids.some((id) => !known.has(id));
    for (const id of ids) known.add(id);
    seen.set(query, known);
    if (!since.has(query) || fresh) since.set(query, Date.now());
    // A refetch that failed (a 404, or retries used up) stops the polling; the form stays usable as it is.
    if (query.state.status === 'error') return false;
    return timedOut(query) ? false : READING_POLL_MS;
  };
  return { interval, timedOut };
}

const receiptReading = boundedPoll<ExpenseReceipt>((data) => (data?.reading === 'pending' ? [data.id] : []));
const readingTimedOut = (query: ReceiptQuery): boolean => receiptReading.timedOut(query);
const readingPoll = receiptReading.interval;

/** MUT-934: the gallery's lists poll while any loaded card is still reading. */
const listReading = boundedPoll<InfiniteData<{ items: ReceiptListItem[] }>>((data) => data?.pages.flatMap((page) => page.items.filter((item) => item.reading === 'pending').map((item) => item.id)) ?? []);

/**
 * MUT-934: a card that turns from reading to read refreshes that receipt's own query, so an open review page shows the
 * read (the mirror of the review page refreshing the lists).
 */
function useReadSettled(profileId: string, items: readonly ReceiptListItem[] | undefined) {
  const queryClient = useQueryClient();
  const pendingBefore = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!items) return;
    const now = new Set(items.filter((item) => item.reading === 'pending').map((item) => item.id));
    for (const id of pendingBefore.current) {
      if (!now.has(id) && items.some((item) => item.id === id)) void queryClient.invalidateQueries({ queryKey: receiptKey(profileId, id) });
    }
    pendingBefore.current = now;
  }, [items, profileId, queryClient]);
}

/**
 * One receipt. MUT-441: polls while the server reads it (`reading: 'pending'`) and stops two minutes after first
 * seeing that, or once a refetch fails; `readingShown` is false after that too, so the page just shows the form. When
 * the reading ends, the gallery's lists refresh (their cards say "Reading…"). Local mode and unread receipts answer
 * null: no polling.
 */
export function useReceipt(profileId: string, receiptId: string) {
  const queryClient = useQueryClient();
  const key = receiptKey(profileId, receiptId);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const before = queryClient.getQueryData<ExpenseReceipt>(key)?.reading;
      const receipt = await api.getReceipt(profileId, receiptId);
      if (before === 'pending' && receipt.reading !== 'pending') void queryClient.invalidateQueries({ queryKey: receiptsKey(profileId, 'list') });
      return receipt;
    },
    staleTime: RECEIPT_STALE_MS,
    retry: (failures, error) => !(error instanceof ApiError && error.status === 404) && failures < 2,
    refetchInterval: readingPoll,
  });
  const cached = queryClient.getQueryCache().find<ExpenseReceipt>({ queryKey: key, exact: true }) as ReceiptQuery | undefined;
  const readingShown = query.data?.reading === 'pending' && !query.isError && !(cached && readingTimedOut(cached));
  return { ...query, readingShown };
}

/** A3: the receipt as the gallery last listed it (with its linked expense), from any loaded page. */
export function cachedListItem(queryClient: QueryClient, profileId: string, receiptId: string): ReceiptListItem | undefined {
  for (const [, data] of queryClient.getQueriesData<{ pages: { items: ReceiptListItem[] }[] }>({ queryKey: receiptsKey(profileId, 'list') })) {
    const found = data?.pages.flatMap((page) => page.items).find((item) => item.id === receiptId);
    if (found) return found;
  }
  return undefined;
}

/**
 * A receipt's signed original (D5, A12), fetched only while `enabled` (a card in view, the preview open). Used until a
 * minute before it expires; the disposition is part of the key, since an inline URL and an attachment URL differ.
 */
export function useReceiptDownload(profileId: string, receiptId: string, disposition: ReceiptDisposition, enabled = true) {
  return useSignedFile(receiptsKey(profileId, 'download', receiptId, disposition), () => api.libraryReceiptDownload(profileId, receiptId, disposition), enabled);
}

/** MUT-1332: a receipt's server-made thumbnail (signed, inline), fetched only once its card is in view. */
export function useReceiptThumbnail(profileId: string, receiptId: string, enabled = true) {
  return useSignedFile(receiptsKey(profileId, 'download', receiptId, 'thumbnail'), () => api.libraryReceiptDownload(profileId, receiptId, 'inline', 'thumbnail'), enabled);
}

/** MUT-1143: the signed PDF of the email a receipt came from, fetched only while the viewer is open. */
export function useReceiptOriginalEmail(profileId: string, receiptId: string, enabled = true) {
  return useSignedFile(receiptsKey(profileId, 'original-email', receiptId), () => api.libraryReceiptOriginalEmail(profileId, receiptId), enabled);
}

/** The lists, the counts and single receipts; never the signed URLs, which stay valid (re-signing would reload every thumbnail). */
export function invalidateReceipts(queryClient: QueryClient, profileId: string) {
  for (const part of ['list', 'counts', 'one']) void queryClient.invalidateQueries({ queryKey: receiptsKey(profileId, part) });
}

/**
 * A receipt onto an existing expense (MUT-44), from the expense drawer. MUT-491: the upload deletes its PENDING row
 * when it fails (R1), and the Receipts tab's lists and counts refresh with the expense, since a filed receipt shows
 * under Filed and All there (R2).
 */
export function useAddReceipt(profileId: string, expenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadExpenseReceipt(profileId, expenseId, file),
    // Listed at once, so the drawer's "Uploading…" row hands over to the READY one without a gap before the refetch.
    onSuccess: (receipt) => {
      queryClient.setQueryData<ExpenseDetail>(expenseKey(profileId, expenseId), (expense) =>
        expense ? { ...expense, receipts: [...expense.receipts.filter((r) => r.id !== receipt.id), receipt] } : expense,
      );
      // MUT-731 meters, and the pilot's first scan (its milestone, MUT-758).
      void queryClient.invalidateQueries({ queryKey: BILLING_KEY });
    },
    onSettled: () => refreshExpenseReceipts(queryClient, profileId, expenseId),
  });
}

/** MUT-2091: a library receipt deleted from its review drawer (the Books check); the library and the check refresh. */
export function useDeleteLibraryReceipt(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (receiptId: string) => api.deleteLibraryReceipt(profileId, receiptId),
    onSuccess: () => invalidateReceipts(queryClient, profileId),
  });
}

export function useDeleteReceipt(profileId: string, expenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (receiptId: string) => api.deleteReceipt(profileId, expenseId, receiptId),
    onSuccess: () => refreshExpenseReceipts(queryClient, profileId, expenseId),
  });
}

/**
 * MUT-1328: a receipt on `expenseId` onto another expense of the profile, or back to To review (`to: null`). Both
 * expenses, the expense list (its receipt marks) and the library refresh.
 */
export function useRefileReceipt(profileId: string, expenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ receiptId, to }: { receiptId: string; to: string | null }) => api.refileReceipt(profileId, receiptId, to),
    onSuccess: (_receipt, { to }) => {
      refreshExpenseReceipts(queryClient, profileId, expenseId);
      if (to) void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, to) });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'expenses') });
    },
  });
}

function refreshExpenseReceipts(queryClient: QueryClient, profileId: string, expenseId: string) {
  void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, expenseId) });
  invalidateReceipts(queryClient, profileId);
}

export interface PendingUpload {
  key: string;
  name: string;
}

export interface UploadOutcome {
  file: File;
  error: unknown | null;
  /** MUT-574: the receipt the library made, for a caller that goes on with it (the allocation check's Upload). */
  receipt?: ExpenseReceipt;
}

export interface UploadResult {
  outcomes: UploadOutcome[];
  /** MUT-1062: the batch id the files carried, when the drop was a batch (three or more). */
  batchId: string | undefined;
}

/**
 * Files upload one at a time (D9), each shown as an "Uploading…" card until it lands. Resolves with each file's
 * outcome; the list and counts refresh after every success, so a receipt appears under To review as soon as it is in.
 */
export function useUploadReceipts(profileId: string) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PendingUpload[]>([]);

  const upload = async (files: File[]): Promise<UploadResult> => {
    const batchId = batchIdFor(files.length);
    const queued = files.map((file) => ({ file, key: crypto.randomUUID() }));
    setPending((current) => [...current, ...queued.map(({ file, key }) => ({ key, name: file.name }))]);
    const outcomes: UploadOutcome[] = [];
    let refused: ApiError | null = null;
    for (const { file, key } of queued) {
      // A 429 refuses the rest too (the pending cap, or the per-minute budget): they are reported, not sent.
      if (refused) {
        outcomes.push({ file, error: refused });
        setPending((current) => current.filter((p) => p.key !== key));
        continue;
      }
      try {
        const receipt = await uploadLibraryReceipt(profileId, file, key, batchId);
        outcomes.push({ file, error: null, receipt });
        invalidateReceipts(queryClient, profileId);
        // MUT-2150: with To review on, a new upload waits there, so its count moves too.
        void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'review') });
        // MUT-731: a finished scan moves Starter's meter (Home's notice and Billing read it).
        void queryClient.invalidateQueries({ queryKey: BILLING_KEY });
      } catch (error) {
        outcomes.push({ file, error });
        // MUT-731: Starter's 12 scans are used up; the rest would be refused the same way, so none is sent.
        if (error instanceof ApiError && (error.status === 429 || error.code === 'PLAN_LIMIT')) refused = error;
        if (error instanceof ApiError && error.code === 'PLAN_LIMIT') void queryClient.invalidateQueries({ queryKey: BILLING_KEY });
        // A refused start never made a row, but a failed PUT/complete may have left one behind if its delete failed.
        else invalidateReceipts(queryClient, profileId);
      } finally {
        setPending((current) => current.filter((p) => p.key !== key));
      }
    }
    return { outcomes, batchId };
  };

  return { upload, pending, uploading: pending.length > 0 };
}

/** MUT-574: the receipt the allocation check uploaded goes onto the expense Add as expense made. */
export function useFileReceiptOnExpense(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ receiptId, expenseId }: { receiptId: string; expenseId: string }) => api.fileReceipt(profileId, receiptId, expenseId, crypto.randomUUID()),
    onSuccess: (_done, { expenseId }) => refreshExpenseReceipts(queryClient, profileId, expenseId),
  });
}

export function useApproveReceipt(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ receiptId, body, idempotencyKey }: { receiptId: string; body: ApproveReceiptRequest; idempotencyKey: string }) =>
      api.approveReceipt(profileId, receiptId, body, idempotencyKey),
    onSuccess: () => {
      invalidateReceipts(queryClient, profileId);
      invalidateExpenses(queryClient, profileId);
    },
  });
}

/** MUT-503: what a refused move tells the person, in the drawer's banner. */
export type MoveErrorKey = 'lapsed' | 'noAccess' | 'alreadyFiled' | 'fileMissing' | 'notReady' | 'gone' | 'failed';

export function moveErrorOf(error: unknown): MoveErrorKey {
  if (!(error instanceof ApiError)) return 'failed';
  const reason = apiErrorReason(error);
  if (error.code === 'SUBSCRIPTION_LAPSED') return 'lapsed';
  if (reason === 'PROFILE_NOT_FOUND') return 'noAccess';
  if (reason === 'RECEIPT_ALREADY_FILED') return 'alreadyFiled';
  if (reason === 'RECEIPT_FILE_MISSING') return 'fileMissing';
  if (reason === 'ATTACHMENT_NOT_READY') return 'notReady';
  if (error.status === 404) return 'gone';
  return 'failed';
}

/**
 * D8: an answer that can't say whether the move happened — the receipt is no longer here (404), or a first attempt
 * whose answer was lost is still running (409 OPERATION_IN_PROGRESS). The receipt's other profile settles it.
 */
function maybeMoved(error: unknown): boolean {
  return error instanceof ApiError && (apiErrorReason(error) === 'RECEIPT_NOT_FOUND' || error.code === 'OPERATION_IN_PROGRESS');
}

export interface MoveReceiptInput {
  receiptId: string;
  targetProfileId: string;
  idempotencyKey: string;
}

/** MUT-503: move a To-review receipt to another profile; both profiles' receipts refresh, and its cached page goes. */
export function useMoveReceipt(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ receiptId, targetProfileId, idempotencyKey }: MoveReceiptInput) => {
      try {
        return await api.moveReceipt(profileId, receiptId, targetProfileId, idempotencyKey);
      } catch (error) {
        if (!maybeMoved(error)) throw error;
        const there = await api.getReceipt(targetProfileId, receiptId).catch(() => null);
        if (!there) throw error;
        return { receipt: there, fromProfileId: profileId };
      }
    },
    onSuccess: (_result, { receiptId, targetProfileId }) => {
      queryClient.removeQueries({ queryKey: receiptKey(profileId, receiptId) });
      invalidateReceipts(queryClient, profileId);
      invalidateReceipts(queryClient, targetProfileId);
    },
  });
}

export type UploadErrorKey ='tooManyPending' | 'rateLimited' | 'storage' | 'uploadFailed';

/** What a failed library upload tells the person (D9, A4): two different 429s, the bucket down, anything else. */
export function uploadErrorOf(error: unknown): { key: UploadErrorKey; seconds?: number } {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      const reason = (error.details as { reason?: unknown } | null)?.reason;
      if (reason === 'TOO_MANY_PENDING_UPLOADS') return { key: 'tooManyPending' };
      return { key: 'rateLimited', seconds: error.retryAfterSeconds ?? RATE_LIMIT_FALLBACK_SECONDS };
    }
    if (error.status === 503) return { key: 'storage' };
  }
  return { key: 'uploadFailed' };
}

const RATE_LIMIT_FALLBACK_SECONDS = 60;

/** "Next receipt" (D8, A13): the one after this in the loaded To-review list, else the first other one, else none. */
export function nextReceiptId(queue: readonly { id: string }[] | undefined, currentId: string): string | null {
  if (!queue) return null;
  const at = queue.findIndex((item) => item.id === currentId);
  const after = at >= 0 ? queue.slice(at + 1).find((item) => item.id !== currentId) : undefined;
  return (after ?? queue.find((item) => item.id !== currentId))?.id ?? null;
}
