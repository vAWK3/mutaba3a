import { useRef } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  ApiError,
  api,
  apiErrorReason,
  type ApproveIncomeInvoiceResult,
  type ApproveIncomeInvoicesRequest,
  type HostedProfile,
  type IncomeInvoice,
  type IncomeInvoiceDailyGroup,
  type IncomeInvoiceListStatus,
  type IncomeInvoicePage,
  type Me,
  type ReceiptDisposition,
  type UpdateIncomeInvoiceRequest,
} from '../api/client';
import { profileKey, useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { BILLING_KEY } from './billingQueries';
import { issuesElsewhere } from './issuingQueries';
import { invalidateIncome } from './incomeQueries';
import { invalidateReceipts } from './receiptQueries';
import { useSignedFile } from './signedFile';

/**
 * MUT-509: Income › Invoices over MUT-507's inbox (/v1/income-invoices). Whether the tab shows (the counts answer,
 * as the receipts library's), the views' lists with the day totals, one item, its signed original, and the writes.
 * Everything keys under `['p', profileId, 'income-invoices', …]`, so one invalidation refreshes it all.
 */

export const INVOICE_INBOX_FEATURE = 'invoice_inbox';
export const incomeInvoicesKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'income-invoices', ...rest);
const COUNTS_STALE_MS = 60_000;
const COUNTS_RETRY_MS = 300;
const ITEM_STALE_MS = 30_000;

export type InvoiceView = 'to-review' | 'registered' | 'all';
export const INVOICE_VIEWS: readonly InvoiceView[] = ['to-review', 'registered', 'all'];

/** Each view as the server's status, and how it pages: To review loads the whole inbox (5 × 100) at once. */
const VIEW_LOADING: Record<InvoiceView, { status: IncomeInvoiceListStatus; limit: number; pages: number }> = {
  'to-review': { status: 'TO_REVIEW', limit: 100, pages: 5 },
  registered: { status: 'APPROVED', limit: 50, pages: 1 },
  all: { status: 'ALL', limit: 50, pages: 1 },
};

/**
 * Whether the person could have the inbox here, before asking (AC1, 1a): signed in, `/v1/me` names the feature, and
 * the profile is a Business profile they own or co-own that Malafat doesn't manage, unless the operator switched MTB3A to own
 * its money (MUT-1899, ADR-662 d7: `moneyInMtb3a`). The counts call settles the rest.
 */
export function inboxMayShow(me: Pick<Me, 'user'> | null, profile: Pick<HostedProfile, 'type' | 'owned' | 'writerOfRecord' | 'managedInMalafat'> & Partial<Pick<HostedProfile, 'moneyInMtb3a'>>, local: boolean): boolean {
  if (local || !me || !me.user.features.includes(INVOICE_INBOX_FEATURE)) return false;
  const malafatManages = profile.managedInMalafat && profile.moneyInMtb3a !== true;
  return profile.type === 'BUSINESS' && profile.owned === true && profile.writerOfRecord !== 'MALAFAT' && !malafatManages;
}

/** 403 (not an owner's Business profile), 404 (the switch off, or signed out) and 503 mean "not here"; never retried. */
export function isInboxOff(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404 || error.status === 503);
}

export function useIncomeInvoiceCounts(profileId: string, enabled: boolean) {
  return useQuery({
    queryKey: incomeInvoicesKey(profileId, 'counts'),
    queryFn: () => api.incomeInvoiceCounts(profileId),
    staleTime: COUNTS_STALE_MS,
    enabled,
    retry: (failures, error) => !isInboxOff(error) && failures < 1,
    retryDelay: COUNTS_RETRY_MS,
  });
}

export type InboxAvailability = 'checking' | 'on' | 'off';

type InboxState = { availability: InboxAvailability; toReview: number | null };

function inboxStateOf(mayShow: boolean, counts: ReturnType<typeof useIncomeInvoiceCounts>): InboxState {
  if (!mayShow) return { availability: 'off', toReview: null };
  // A refetch that says "off" wins over counts cached from before (the switch turned off mid-session).
  if (counts.isError && isInboxOff(counts.error)) return { availability: 'off', toReview: null };
  if (counts.data) return { availability: 'on', toReview: counts.data.toReview };
  if (counts.isError) return { availability: 'on', toReview: null };
  return { availability: 'checking', toReview: null };
}

/** Whether Income shows the Invoices tab, with its To-review count (null when the count is unknown). */
export function useInvoiceInboxAvailability(profile: HostedProfile): InboxState {
  const mayShow = inboxMayShow(useMeOrNull(), profile, useIsLocalMode());
  return inboxStateOf(mayShow, useIncomeInvoiceCounts(profile.id, mayShow));
}

/**
 * MUT-1296 (ADR-457): the inbox for the places that lead with it only while the profile issues its invoices in
 * another system (the pill's Income, Home's group). Never asked otherwise, so they add no counts call; the same
 * cached counts as Income's tabs.
 */
export function useInboxWhileElsewhere(profile: HostedProfile | null): InboxState {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  const mayShow = profile !== null && issuesElsewhere(profile) && inboxMayShow(me, profile, local);
  return inboxStateOf(mayShow, useIncomeInvoiceCounts(profile?.id ?? '', mayShow));
}

/** While something is read or scanned the list looks again this often, then slower, and stops after five minutes. */
export const INBOX_POLL_MS = 3_000;
export const INBOX_POLL_SLOW_MS = 10_000;
export const INBOX_POLL_SLOW_AFTER_MS = 30_000;
export const INBOX_POLL_MAX_MS = 300_000;

const isBusy = (item: IncomeInvoice) => item.reading === 'pending' || item.scanStatus === 'PENDING';

/** The wall-clock poll schedule from when the busy spell began: 3 s, 10 s after 30 s, none after 5 min. */
export function pollIntervalOf(busySince: number | null, now: number): number | false {
  if (busySince === null) return false;
  const elapsed = now - busySince;
  if (elapsed >= INBOX_POLL_MAX_MS) return false;
  return elapsed >= INBOX_POLL_SLOW_AFTER_MS ? INBOX_POLL_SLOW_MS : INBOX_POLL_MS;
}

export interface InvoiceListData {
  items: IncomeInvoice[];
  dailyGroups: IncomeInvoiceDailyGroup[];
}

async function loadChunk(profileId: string, view: InvoiceView, cursor: string | undefined): Promise<IncomeInvoicePage> {
  const { status, limit, pages } = VIEW_LOADING[view];
  const items: IncomeInvoice[] = [];
  const groups = new Map<string, IncomeInvoiceDailyGroup>();
  let next: string | null | undefined = cursor;
  for (let i = 0; i < pages; i += 1) {
    const page = await api.incomeInvoices(profileId, { status, limit, ...(next ? { cursor: next } : {}) });
    items.push(...page.items);
    for (const group of page.dailyGroups) groups.set(group.key, group);
    next = page.nextCursor;
    if (!next) break;
  }
  return { items, dailyGroups: [...groups.values()], nextCursor: next ?? null };
}

/**
 * One view's list. To review loads every page up to 500 items at once (the filters, the day totals and Approve
 * checked work on the whole inbox); Registered and All page by 50. While an item is read or scanned the list polls
 * (`pollIntervalOf`); when a reading ends, the counts are asked again.
 */
export function useIncomeInvoiceList(profileId: string, view: InvoiceView, enabled = true) {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: incomeInvoicesKey(profileId, 'list', view),
    queryFn: async ({ pageParam }: { pageParam: string | undefined }): Promise<IncomeInvoicePage> => {
      const before = busyIds(queryClient, profileId, view);
      const chunk = await loadChunk(profileId, view, pageParam);
      if (before.size > 0 && chunk.items.some((item) => before.has(item.id) && !isBusy(item))) {
        void queryClient.invalidateQueries({ queryKey: incomeInvoicesKey(profileId, 'counts') });
      }
      return chunk;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    refetchInterval: listPoll,
  });
  const data: InvoiceListData | undefined = query.data
    ? { items: query.data.pages.flatMap((page) => page.items), dailyGroups: mergeGroups(query.data.pages) }
    : undefined;
  return { ...query, list: data };
}

/** The part of the list's query the poll reads (structural: the infinite query's own type is not exported). */
interface ListQuery {
  state: { data?: { pages: IncomeInvoicePage[] }; status: string };
}

/** When each list was first seen busy, on the wall clock, so the five minutes survive a remount (the receipts rule). */
const busySince = new WeakMap<ListQuery, number>();

function listPoll(query: ListQuery): number | false {
  const busy = query.state.data?.pages.some((page) => page.items.some(isBusy)) ?? false;
  if (!busy || query.state.status === 'error') {
    busySince.delete(query);
    return false;
  }
  if (!busySince.has(query)) busySince.set(query, Date.now());
  return pollIntervalOf(busySince.get(query)!, Date.now());
}

function mergeGroups(pages: IncomeInvoicePage[]): IncomeInvoiceDailyGroup[] {
  const groups = new Map<string, IncomeInvoiceDailyGroup>();
  for (const page of pages) for (const group of page.dailyGroups) groups.set(group.key, group);
  return [...groups.values()];
}

function busyIds(queryClient: QueryClient, profileId: string, view: InvoiceView): Set<string> {
  const data = queryClient.getQueryData<{ pages: IncomeInvoicePage[] }>(incomeInvoicesKey(profileId, 'list', view));
  return new Set(data?.pages.flatMap((page) => page.items.filter(isBusy).map((item) => item.id)) ?? []);
}

/** One item, fresh candidates and all; polls while it is read, as a receipt does. */
export function useIncomeInvoice(profileId: string, id: string | null) {
  return useQuery({
    queryKey: incomeInvoicesKey(profileId, 'one', id),
    queryFn: () => api.incomeInvoice(profileId, id!),
    enabled: id !== null,
    staleTime: ITEM_STALE_MS,
    retry: (failures, error) => !(error instanceof ApiError && error.status === 404) && failures < 2,
    refetchInterval: (q) => (q.state.data && isBusy(q.state.data) && q.state.status !== 'error' ? INBOX_POLL_MS : false),
  });
}

export type FileState = 'ready' | 'loading' | 'checking' | 'removed' | 'failed';

/** An item's signed original, only while `enabled`; 422 ATTACHMENT_NOT_READY is "checking", 404 "removed". */
export function useIncomeInvoiceFile(profileId: string, id: string, disposition: ReceiptDisposition, enabled = true) {
  const file = useSignedFile(incomeInvoicesKey(profileId, 'file', id, disposition), () => api.incomeInvoiceFile(profileId, id, disposition), enabled);
  return { ...file, state: fileStateOf(file) };
}

export function fileStateOf(file: { data?: unknown; isError: boolean; error: unknown }): FileState {
  if (file.data) return 'ready';
  if (!file.isError) return 'loading';
  if (file.error instanceof ApiError && file.error.status === 404) return 'removed';
  if (file.error instanceof ApiError && apiErrorReason(file.error) === 'ATTACHMENT_NOT_READY') return 'checking';
  return 'failed';
}

/** The lists, the counts and single items; not the signed URLs, which stay valid. */
export function invalidateIncomeInvoices(queryClient: QueryClient, profileId: string) {
  for (const part of ['list', 'counts', 'one']) void queryClient.invalidateQueries({ queryKey: incomeInvoicesKey(profileId, part) });
}

/** After an approval: the inbox, every income figure, the Document column, To issue and the scan meter. */
function invalidateAfterApproval(queryClient: QueryClient, profileId: string) {
  invalidateIncomeInvoices(queryClient, profileId);
  invalidateIncome(queryClient, profileId);
  for (const part of ['external-invoices', 'documents-due'] as const) void queryClient.invalidateQueries({ queryKey: profileKey(profileId, part) });
  void queryClient.invalidateQueries({ queryKey: BILLING_KEY });
}

/** The answer replaces the item wherever it is cached: its own query and any list page holding it. */
function storeItem(queryClient: QueryClient, profileId: string, item: IncomeInvoice) {
  queryClient.setQueryData(incomeInvoicesKey(profileId, 'one', item.id), item);
  queryClient.setQueriesData<{ pages: IncomeInvoicePage[]; pageParams: unknown[] }>({ queryKey: incomeInvoicesKey(profileId, 'list') }, (data) =>
    data ? { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.map((x) => (x.id === item.id ? item : x)) })) } : data,
  );
}

/** A changed value no longer matches what the person read (409 VERSION_MISMATCH, or 412). */
export function isStale(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 412 || apiErrorReason(error) === 'VERSION_MISMATCH');
}

/** A cell's correction (If-Match the version read). A stale answer refetches the item and the list. */
export function usePatchIncomeInvoice(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ item, patch }: { item: IncomeInvoice; patch: UpdateIncomeInvoiceRequest }) => api.updateIncomeInvoice(profileId, item.id, patch, item.version),
    onSuccess: (item) => storeItem(queryClient, profileId, item),
    onError: (error) => {
      if (isStale(error) || (error instanceof ApiError && error.status === 409)) invalidateIncomeInvoices(queryClient, profileId);
    },
  });
}

export interface ApproveRun {
  requests: ApproveIncomeInvoicesRequest[];
  moves: string[];
  onProgress?: (done: number, total: number) => void;
}

export interface ApproveRunResult {
  results: ApproveIncomeInvoiceResult[];
  moved: { id: string; receiptId: string }[];
  /** The request that failed outright (network, 5xx), after which nothing more was sent. */
  error: unknown | null;
}

const idsOf = (request: ApproveIncomeInvoicesRequest) => (request.items?.length ?? 0) + (request.dailyTotals ?? []).reduce((n, d) => n + d.ids.length, 0);

/**
 * Approve checked (and the drawer's one approval): the requests one after another, each with its own Idempotency-Key
 * that a retry of the same body reuses; then the moves to Receipts. Stops at a request that fails outright.
 */
export function useApproveIncomeInvoices(profileId: string) {
  const queryClient = useQueryClient();
  const keys = useRef(new Map<string, string>());
  const keyFor = (body: unknown) => {
    const serialized = JSON.stringify(body);
    const known = keys.current.get(serialized);
    if (known) return known;
    const key = crypto.randomUUID();
    keys.current.set(serialized, key);
    return key;
  };
  return useMutation({
    mutationFn: async ({ requests, moves, onProgress }: ApproveRun): Promise<ApproveRunResult> => {
      const total = requests.reduce((n, r) => n + idsOf(r), 0) + moves.length;
      const results: ApproveIncomeInvoiceResult[] = [];
      const moved: ApproveRunResult['moved'] = [];
      let done = 0;
      try {
        for (const request of requests) {
          const answer = await api.approveIncomeInvoices(profileId, request, keyFor(request));
          keys.current.delete(JSON.stringify(request));
          results.push(...answer.results);
          done += idsOf(request);
          onProgress?.(done, total);
        }
        for (const id of moves) {
          const body = { move: id };
          const answer = await api.moveIncomeInvoiceToReceipts(profileId, id, keyFor(body));
          keys.current.delete(JSON.stringify(body));
          moved.push({ id, receiptId: answer.receiptId });
          done += 1;
          onProgress?.(done, total);
        }
      } catch (error) {
        return { results, moved, error };
      }
      return { results, moved, error: null };
    },
    onSettled: (result) => {
      invalidateAfterApproval(queryClient, profileId);
      if (result && result.moved.length > 0) invalidateReceipts(queryClient, profileId);
    },
  });
}

export function useDiscardIncomeInvoice(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) => api.discardIncomeInvoice(profileId, id, idempotencyKey),
    onSettled: () => invalidateIncomeInvoices(queryClient, profileId),
  });
}

export function useMoveIncomeInvoice(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) => api.moveIncomeInvoiceToReceipts(profileId, id, idempotencyKey),
    onSettled: () => {
      invalidateIncomeInvoices(queryClient, profileId);
      invalidateReceipts(queryClient, profileId);
    },
  });
}
