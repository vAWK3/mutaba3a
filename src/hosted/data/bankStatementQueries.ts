import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, apiErrorReason, type StatementChoicesRequest, type StatementListItem, type StatementRead, type UpdateStatementReadRequest } from '../api/client';
import { profileKey } from '../session/me';
import { useAttemptKey } from './attemptKey';
import { invalidateExpenses } from './expenseQueries';
import { uploadExpenseReceipt } from './receiptUpload';
import { fetchAllNeedsReceipt } from './needsReceiptPages';
import { applyOptimistic } from './statementReview';
import { useSignedFile } from './signedFile';
import { invalidateStatementSchedule } from './statementScheduleQueries';

/**
 * MUT-793/794 (epic MUT-790): the portal's bank-statement hooks. Everything keys under `['p', profileId, 'bank-statements', …]`
 * (and `needs-receipt`), so one invalidation refreshes a list. The list answering is how the portal learns the server
 * has statements on (a 404 means BANK_STATEMENTS is off, a 403 that this role has none): the Statements tab and the Home
 * links exist only then (ux.md F7). On for every language, Hebrew included (Basel, 2026-12-11; the Hebrew
 * strings ship as drafted).
 */

const LIST_STALE_MS = 15_000;
/** The read is looked at this often while the server reads it (ux.md F2). */
export const STATEMENT_POLL_MS = 2_000;
/** After Confirm, Undo is offered this long; the server decides by the entries' state, never by the clock. */
export const UNDO_WINDOW_MS = 30_000;

export const statementsKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'bank-statements', ...rest);
export const needsReceiptKey = (profileId: string) => profileKey(profileId, 'needs-receipt');

const isOffError = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 403 || error.status === 503);

export function useStatementList(profileId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: statementsKey(profileId, 'list'),
    queryFn: () => api.statements(profileId),
    select: (data) => data.items,
    staleTime: LIST_STALE_MS,
    retry: (failures, error) => !isOffError(error) && failures < 2,
    refetchInterval: (query) => (query.state.data?.items.some((item) => item.status === 'PENDING') ? STATEMENT_POLL_MS : false),
  });
}

export type StatementsAvailability = 'checking' | 'on' | 'off';

/** A read waiting for the person: read, with rows, not yet confirmed. */
export function toReviewOf(items: readonly StatementListItem[]): StatementListItem[] {
  return items.filter((item) => (item.status === 'DONE' || item.status === 'REVIEW') && (item.rows ?? 0) > 0);
}

export function useStatementsAvailability(profileId: string, enabled = true): { availability: StatementsAvailability; toReview: StatementListItem[] } {
  const list = useStatementList(profileId, enabled);
  if (list.isError && isOffError(list.error)) return { availability: 'off', toReview: [] };
  if (list.data) return { availability: 'on', toReview: toReviewOf(list.data) };
  if (list.isError) return { availability: 'on', toReview: [] };
  return { availability: 'checking', toReview: [] };
}

export function useStatement(profileId: string, readId: string) {
  return useQuery({
    queryKey: statementsKey(profileId, 'one', readId),
    queryFn: () => api.statement(profileId, readId),
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: (failures, error) => !(error instanceof ApiError && error.status === 404) && failures < 2,
    refetchInterval: (query) => (query.state.data?.status === 'PENDING' && query.state.status !== 'error' ? STATEMENT_POLL_MS : false),
  });
}

/** MUT-2550: a confirmed statement's rows, each with the record it became. */
export function useStatementRows(profileId: string, readId: string) {
  return useQuery({
    queryKey: statementsKey(profileId, 'rows', readId),
    queryFn: () => api.statementRows(profileId, readId),
    select: (data) => data.rows,
    staleTime: 0,
  });
}

/** MUT-1473: link the statement to one of the profile's accounts, or add the suggested one and link it. */
export function useLinkStatementAccount(profileId: string, readId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateStatementReadRequest) => api.updateStatementRead(profileId, readId, body),
    onSuccess: (read) => {
      queryClient.setQueryData(statementsKey(profileId, 'one', readId), read);
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'payment-accounts') });
      invalidateStatementSchedule(queryClient, profileId);
    },
  });
}

export function useUploadStatement(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, accountId }: { file: File; accountId?: string | undefined }) => api.uploadStatement(profileId, file, accountId),
    onSuccess: (read) => {
      queryClient.setQueryData(statementsKey(profileId, 'one', read.id), read);
      void queryClient.invalidateQueries({ queryKey: statementsKey(profileId, 'list') });
      invalidateStatementSchedule(queryClient, profileId);
    },
  });
}

/**
 * The person's choices, saved row by row as they make them (AC4). Each change shows at once and goes to the server in
 * order, one request at a time, each with the version the last answer gave. A 409 VERSION_MISMATCH (another device saved)
 * reloads the read and sends the person's change again on top of it, so their last change is the one kept.
 */
export function useSaveChoices(profileId: string, readId: string) {
  const queryClient = useQueryClient();
  const key = statementsKey(profileId, 'one', readId);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  return useMutation({
    mutationFn: (items: StatementChoicesRequest['choices']) => {
      const current = queryClient.getQueryData<StatementRead>(key);
      if (current) queryClient.setQueryData<StatementRead>(key, applyOptimistic(current, items, new Date().toISOString()));
      waiting.current += 1;
      const put = (version: number) => api.saveStatementChoices(profileId, readId, { choices: [...items] }, version);
      const send = async () => {
        const version = queryClient.getQueryData<StatementRead>(key)?.version ?? 0;
        try {
          return await put(version);
        } catch (error) {
          if (error instanceof ApiError && error.status === 409 && apiErrorReason(error) === 'VERSION_MISMATCH') {
            const fresh = await api.statement(profileId, readId);
            return put(fresh.version);
          }
          throw error;
        }
      };
      const run = chain.current.then(send, send);
      chain.current = run.catch(() => undefined);
      return run.finally(() => {
        waiting.current -= 1;
      });
    },
    onSuccess: (read) => {
      // Later changes still waiting have only been shown: keep their rows, take the new version.
      if (waiting.current > 0) {
        queryClient.setQueryData<StatementRead>(key, (old) => (old ? { ...old, version: read.version, status: read.status } : read));
      } else {
        queryClient.setQueryData(key, read);
        void queryClient.invalidateQueries({ queryKey: statementsKey(profileId, 'list') });
      }
    },
    onError: () => {
      // Whatever was shown but refused: back to what the server holds.
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });
}

function invalidateAfterBooksChange(queryClient: ReturnType<typeof useQueryClient>, profileId: string) {
  invalidateExpenses(queryClient, profileId);
  void queryClient.invalidateQueries({ queryKey: statementsKey(profileId, 'list') });
  void queryClient.invalidateQueries({ queryKey: needsReceiptKey(profileId) });
  invalidateStatementSchedule(queryClient, profileId);
  // Income made here shows in To issue and Received.
  void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'documents-due') });
  void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'payments') });
}

/** MUT-1391: what Claude sent lands in several profiles at once and leaves To review and Home in each: every profile's reads are asked again. */
const invalidateEveryProfile = (queryClient: ReturnType<typeof useQueryClient>) => void queryClient.invalidateQueries({ queryKey: ['p'] });

export function useConfirmStatement(profileId: string, readId: string, fromClaude = false) {
  const queryClient = useQueryClient();
  const attempt = useAttemptKey();
  return useMutation({
    mutationFn: () => api.confirmStatement(profileId, readId, attempt.keyFor(readId)),
    onSuccess: () => {
      attempt.succeeded();
      invalidateAfterBooksChange(queryClient, profileId);
      void queryClient.invalidateQueries({ queryKey: statementsKey(profileId, 'one', readId) });
      if (fromClaude) invalidateEveryProfile(queryClient);
    },
    onError: (error) => {
      // MUT-2558: a refusal is final for its key (the server answers it again): the next Confirm is a new attempt, on the rows as they are now.
      if (!(error instanceof ApiError) || error.status < 400 || error.status >= 500) return;
      attempt.succeeded();
      void queryClient.invalidateQueries({ queryKey: statementsKey(profileId, 'one', readId) });
    },
  });
}

export function useUndoStatement(profileId: string, readId: string, fromClaude = false) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.undoStatement(profileId, readId, crypto.randomUUID()),
    onSuccess: (read) => {
      queryClient.setQueryData(statementsKey(profileId, 'one', readId), read);
      invalidateAfterBooksChange(queryClient, profileId);
      if (fromClaude) invalidateEveryProfile(queryClient);
    },
  });
}

export function useDeleteStatement(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (readId: string) => api.deleteStatement(profileId, readId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: statementsKey(profileId) });
      invalidateStatementSchedule(queryClient, profileId);
    },
  });
}

/** MUT-794: the expenses a statement made that still lack a receipt, by statement month, and the income that lacks an invoice (MUT-1402: every page; the counts are the server's totals). */
export function useNeedsReceipt(profileId: string, enabled = true, filter: { vendorId?: string; from?: string; to?: string } = {}) {
  return useQuery({
    // MUT-1486: the server narrows by supplier and date, so a narrowed read is its own entry (every write still invalidates the prefix).
    queryKey: [...needsReceiptKey(profileId), filter],
    queryFn: () => fetchAllNeedsReceipt((cursor) => api.needsReceipt(profileId, cursor, filter)),
    enabled,
    staleTime: LIST_STALE_MS,
    retry: (failures, error) => !isOffError(error) && failures < 2,
  });
}

/** Attach a file to the existing expense (MUT-436 path): it leaves the list because the server's query drops it, no new entry. */
export function useAttachReceipt(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ expenseId, file }: { expenseId: string; file: File }) => uploadExpenseReceipt(profileId, expenseId, file),
    onSuccess: () => {
      invalidateExpenses(queryClient, profileId);
      void queryClient.invalidateQueries({ queryKey: needsReceiptKey(profileId) });
    },
  });
}

export function useWaiveReceipt(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ expenseId, waived }: { expenseId: string; waived: boolean }) => api.setReceiptWaived(profileId, expenseId, waived),
    // MUT-1652: the mark also moves the row into (or out of) the Without receipt bucket, which keys under the expenses.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: needsReceiptKey(profileId) });
      invalidateExpenses(queryClient, profileId);
    },
  });
}

/**
 * MUT-1496: a statement's first page as a small image (signed, 300 s), fetched only while `enabled` (the card is in view).
 * A 404 (FILE_GONE, THUMBNAIL_UNAVAILABLE) ends the query with no data: the caller shows its plain tile.
 */
export function useStatementThumbnail(profileId: string, readId: string, enabled = true) {
  return useSignedFile(statementsKey(profileId, 'thumbnail', readId), () => api.statementThumbnail(profileId, readId), enabled);
}

/** MUT-1496: the original file in a new tab. The tab opens at the click (a popup blocker allows that) and is pointed at the signed link when it arrives. */
export function useOpenStatementFile(profileId: string) {
  return useMutation({
    mutationFn: async (readId: string) => {
      const tab = window.open('', '_blank');
      if (tab) tab.opener = null;
      try {
        const link = await api.statementFile(profileId, readId, 'inline');
        if (tab) tab.location.href = link.url;
        else window.location.assign(link.url);
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
  });
}
