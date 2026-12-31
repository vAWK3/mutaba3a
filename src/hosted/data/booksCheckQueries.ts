import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiError, api, apiErrorReason, type BooksCheckBatch, type BooksCheckFinding, type BooksCheckLatest, type BooksCheckWindow, type HostedProfile, type ResolveBooksCheckFindingRequest } from '../api/client';
import { profileKey, useMeOrNull } from '../session/me';
import { isSubmitter } from './roleAccess';
import { invalidateExpenses } from './expenseQueries';
import { invalidateReceipts } from './receiptQueries';
import { summaryOf, totalOf } from './booksCheckRules';

/**
 * The books check in the portal (MUT-1062 over MUT-1060/1061/1094/1219). One query holds the report; a fix removes its
 * rows at once and the refetch settles the rest. Fix all and Undo are single calls, each with one Idempotency-Key per
 * attempt. Keys are under `['p', profileId, 'books-check', …]`, so one invalidation refreshes the page, the tab's count
 * and Home's line together.
 */

const LATEST_STALE_MS = 30_000;
/** While a check runs the page asks again this often. */
export const RUNNING_POLL_MS = 1_500;
/** A batch is asked about this often while its reads are going. */
export const BATCH_POLL_MS = 3_000;

export const booksCheckKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'books-check', ...rest);

/** The report's own refusals: the switch is off (404) or the role has none (403). Never retried, never an error line. */
export function isBooksCheckOff(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || (error.status === 403 && error.code === 'ROLE_NOT_PERMITTED'));
}

export type BooksCheckAccess = 'full' | 'counts';

/** The person-level switch and plan (`Me.booksCheck`); null = off. Per profile the report's own answer wins. */
export function useBooksCheckAccess(): BooksCheckAccess | null {
  return useMeOrNull()?.booksCheck?.access ?? null;
}

/** Whether this profile offers the entry points: the switch is on, the person is not a firm's submitter, and the data is on the server. */
export function useBooksCheckEnabled(profile: Pick<HostedProfile, 'role'>): boolean {
  const access = useBooksCheckAccess();
  return access !== null && !isSubmitter(profile);
}

/** Home's count, the tabs' counts and the reminder always read this period, whatever the person chose (MUT-1654, D11). */
export const COUNT_WINDOW: BooksCheckWindow = 'M3';

/**
 * The report. No `window` = the person's remembered period (the page); a count passes COUNT_WINDOW. Both keys sit under
 * `[…, 'latest']`, so one invalidation refreshes them together.
 */
export function useBooksCheckLatest(profileId: string, enabled = true, window?: BooksCheckWindow) {
  return useQuery({
    queryKey: window ? booksCheckKey(profileId, 'latest', window) : booksCheckKey(profileId, 'latest'),
    queryFn: ({ signal }) => api.booksCheckLatest(profileId, signal, window),
    enabled,
    staleTime: LATEST_STALE_MS,
    // A running check shows its report as it lands.
    refetchInterval: (query) => (query.state.data?.running ? RUNNING_POLL_MS : false),
  });
}

/** What the tab, Home and the strip show: the open findings that need the person, or the teaser's total. Null while unknown or off. */
export function useBooksCheckCount(profileId: string, enabled: boolean): number | null {
  const latest = useBooksCheckLatest(profileId, enabled, COUNT_WINDOW);
  return needCountOf(latest.data);
}

export function needCountOf(latest: BooksCheckLatest | undefined): number | null {
  if (!latest) return null;
  if (latest.access === 'counts') return latest.run?.counts ? totalOf(latest.run.counts.byRule) : null;
  return summaryOf(latest.findings ?? []).need;
}

/** One poll of a batch: asked every few seconds while it reads, then once more it is done or never was one. */
export function useBooksCheckBatch(profileId: string, batchId: string | null) {
  return useQuery({
    queryKey: booksCheckKey(profileId, 'batch', batchId),
    queryFn: ({ signal }) => api.booksCheckBatch(profileId, batchId!, signal),
    enabled: batchId !== null,
    retry: false,
    refetchInterval: (query) => (query.state.data?.state === 'reading' ? BATCH_POLL_MS : false),
  });
}

export function batchDoneOrNone(batch: BooksCheckBatch | undefined): boolean {
  return batch?.state === 'done' || batch?.state === 'none';
}

/** What a fix changed: the library, the expenses and the report itself. */
export function refreshAfterFix(queryClient: QueryClient, profileId: string) {
  invalidateReceipts(queryClient, profileId);
  invalidateExpenses(queryClient, profileId);
  void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId, 'latest') });
}

/** One key per attempt of one intent; a success ends the attempt, so a retry after a lost answer replays. */
function useAttemptKeys() {
  const keys = useRef(new Map<string, string>());
  return {
    keyFor: (intent: string) => {
      let key = keys.current.get(intent);
      if (!key) {
        key = crypto.randomUUID();
        keys.current.set(intent, key);
      }
      return key;
    },
    done: (intent: string) => keys.current.delete(intent),
  };
}

/** The refusal's reason for a row: `CHANGED` (its records moved) or `NOT_OPEN` (done already; the row leaves). */
export type StaleReason = 'CHANGED' | 'NOT_OPEN';
export function staleReasonOf(error: unknown): StaleReason | null {
  if (!(error instanceof ApiError) || error.code !== 'BOOKS_CHECK_STALE') return null;
  return apiErrorReason(error) === 'CHANGED' ? 'CHANGED' : 'NOT_OPEN';
}

function withoutFinding(latest: BooksCheckLatest | undefined, ids: ReadonlySet<string>): BooksCheckLatest | undefined {
  if (!latest?.findings) return latest;
  return { ...latest, findings: latest.findings.filter((f) => !ids.has(f.id)) };
}

/** Takes the rows out of the cached report at once, so the list and the counts move in the same frame. */
export function dropFromReport(queryClient: QueryClient, profileId: string, ids: readonly string[]) {
  queryClient.setQueriesData<BooksCheckLatest>({ queryKey: booksCheckKey(profileId, 'latest') }, (latest) => withoutFinding(latest, new Set(ids)));
}

/**
 * The person's period (MUT-1654, D11): the server remembers it, so every device and every client's books open on it.
 * A change is one PATCH, then the report is asked again; `pending` is what to show while it goes.
 */
export function useBooksCheckWindow(profileId: string, onChanged?: (window: BooksCheckWindow) => void) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (window: BooksCheckWindow) => api.setBooksCheckWindow(window),
    onSuccess: (_stored, window) => {
      onChanged?.(window);
      void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId, 'latest') });
    },
  });
  return { change: change.mutate, pending: change.isPending ? change.variables : null };
}

export function useRunBooksCheck(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.booksCheckRun(profileId),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId, 'latest') }),
  });
}

/** What a fix, Ignore or Restore needs of a finding: its id (MUT-2117: a To review item carries only that and its action). */
export type FindingRef = Pick<BooksCheckFinding, 'id'> & Partial<Pick<BooksCheckFinding, 'otherProfile'>>;

export interface ApplyInput {
  finding: FindingRef;
  /** A SUGGESTED match filed onto another of its candidates. */
  expenseId?: string;
  /** MUT-1365 (R8): the side of the pair to keep; the copy on the other side is deleted. */
  keepIn?: 'here' | 'other';
  /** MUT-2091 (R2): receipts the person took out of the group before filing it. */
  excludeReceiptIds?: string[];
}

/** What an R8 delete changed in the other profile too: its report (the pair is gone there as well), receipts and expenses. */
function refreshOtherProfile(queryClient: QueryClient, finding: FindingRef) {
  const other = finding.otherProfile?.id;
  if (!other) return;
  void queryClient.invalidateQueries({ queryKey: booksCheckKey(other, 'latest') });
  invalidateReceipts(queryClient, other);
  invalidateExpenses(queryClient, other);
}

const applyKey = ({ finding, expenseId, keepIn, excludeReceiptIds }: ApplyInput) => `apply:${finding.id}:${expenseId ?? keepIn ?? excludeReceiptIds?.join(',') ?? ''}`;

function applyBody({ expenseId, keepIn, excludeReceiptIds }: ApplyInput) {
  if (keepIn) return { keepIn };
  if (expenseId) return { expenseId };
  if (excludeReceiptIds && excludeReceiptIds.length > 0) return { excludeReceiptIds };
  return undefined;
}

export function useApplyFinding(profileId: string) {
  const queryClient = useQueryClient();
  const attempts = useAttemptKeys();
  return useMutation({
    mutationFn: (input: ApplyInput) => api.booksCheckApply(profileId, input.finding.id, attempts.keyFor(applyKey(input)), applyBody(input)),
    onSuccess: (_applied, input) => {
      const { finding } = input;
      attempts.done(applyKey(input));
      dropFromReport(queryClient, profileId, [finding.id]);
      refreshAfterFix(queryClient, profileId);
      refreshOtherProfile(queryClient, finding);
    },
  });
}

export interface ResolveInput {
  finding: FindingRef;
  body: ResolveBooksCheckFindingRequest;
}
const resolveKey = ({ finding, body }: ResolveInput) => `resolve:${finding.id}:${JSON.stringify(body)}`;

/** MUT-2819: the comparison's one save. Other choices are another intent, so they get their own key. */
export function useResolveFinding(profileId: string) {
  const queryClient = useQueryClient();
  const attempts = useAttemptKeys();
  return useMutation({
    mutationFn: (input: ResolveInput) => api.booksCheckResolve(profileId, input.finding.id, input.body, attempts.keyFor(resolveKey(input))),
    onSuccess: (_resolved, input) => {
      attempts.done(resolveKey(input));
      dropFromReport(queryClient, profileId, [input.finding.id]);
      refreshAfterFix(queryClient, profileId);
    },
  });
}

export function useDismissFinding(profileId: string) {
  const queryClient = useQueryClient();
  const attempts = useAttemptKeys();
  return useMutation({
    mutationFn: (finding: FindingRef) => api.booksCheckDismiss(profileId, finding.id, attempts.keyFor(`dismiss:${finding.id}`)),
    onSuccess: (_done, finding) => {
      attempts.done(`dismiss:${finding.id}`);
      dropFromReport(queryClient, profileId, [finding.id]);
      void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId, 'latest') });
      // An R8 pair is dismissed in both profiles' reports.
      if (finding.otherProfile) void queryClient.invalidateQueries({ queryKey: booksCheckKey(finding.otherProfile.id, 'latest') });
    },
  });
}

export function useRestoreFinding(profileId: string) {
  const queryClient = useQueryClient();
  const attempts = useAttemptKeys();
  return useMutation({
    mutationFn: (finding: FindingRef) => api.booksCheckRestore(profileId, finding.id, attempts.keyFor(`restore:${finding.id}`)),
    onSuccess: (_done, finding) => {
      attempts.done(`restore:${finding.id}`);
      void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId, 'latest') });
      if (finding.otherProfile) void queryClient.invalidateQueries({ queryKey: booksCheckKey(finding.otherProfile.id, 'latest') });
    },
  });
}

/** A finding id; an R8 pair also names its other profile, whose report and lists change with the undo. */
type UndoInput = string | { findingId: string; otherProfileId?: string };

/**
 * Undo of one applied fix. The server marks the finding UNDONE, so the row comes back through a new check (under 3 s):
 * the page shows the last report with its spinner meanwhile.
 */
export function useUndoFinding(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: UndoInput) => {
      const findingId = typeof input === 'string' ? input : input.findingId;
      const undone = await api.booksCheckUndo(profileId, findingId, crypto.randomUUID());
      if (undone.undone) await api.booksCheckRun(profileId);
      return undone;
    },
    onSettled: (_undone, _error, input) => {
      const otherProfileId = typeof input === 'string' ? undefined : input.otherProfileId;
      refreshAfterFix(queryClient, profileId);
      // An undone R8 delete restored a copy in the other profile: its report and lists refetch.
      if (otherProfileId) {
        void queryClient.invalidateQueries({ queryKey: booksCheckKey(otherProfileId, 'latest') });
        invalidateReceipts(queryClient, otherProfileId);
        invalidateExpenses(queryClient, otherProfileId);
      }
    },
  });
}

export function useFixAll(profileId: string) {
  const queryClient = useQueryClient();
  const attempts = useAttemptKeys();
  return useMutation({
    mutationFn: (runId: string) => api.booksCheckFixAll(profileId, runId, attempts.keyFor(`fix-all:${runId}`)),
    onSuccess: (result, runId) => {
      attempts.done(`fix-all:${runId}`);
      dropFromReport(queryClient, profileId, result.applied.map((a) => a.finding.id));
      refreshAfterFix(queryClient, profileId);
    },
  });
}

export function useUndoFixAll(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (fixAllId: string) => {
      const undone = await api.booksCheckFixAllUndo(profileId, fixAllId, crypto.randomUUID());
      if (undone.undone.length > 0) await api.booksCheckRun(profileId);
      return undone;
    },
    onSettled: () => refreshAfterFix(queryClient, profileId),
  });
}
