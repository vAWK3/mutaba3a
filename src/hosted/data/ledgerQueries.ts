import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type LedgerAccountCard, type LedgerBalanceSheet, type LedgerDoor, type LedgerManualEntry, type LedgerMapping, type LedgerProfitAndLoss, type LedgerReportQuery, type LedgerTrialBalance } from '../api/client';
import { profileKey } from '../session/me';
import { useCursorList } from './queries';

/**
 * MUT-1288 (epic MUT-1277): the books' hooks, one set for both doors. Keys start with `['p', profileId]` like every portal
 * query. Any posting, mapping or close may move every figure, so each write refetches all of the profile's ledger.
 */
const STALE_MS = 30_000;
/** While the history is being brought in. Stops by itself when the tab is hidden. */
const REPLAY_POLL_MS = 2_000;

const key = (door: LedgerDoor, ...rest: unknown[]) => profileKey(door.profileId, 'ledger', door.kind, ...rest);

export const useLedgerBooks = (door: LedgerDoor, enabled = true) =>
  useQuery({ enabled, queryKey: key(door, 'books'), queryFn: ({ signal }) => api.ledgerBooks(door, signal), staleTime: STALE_MS, retry: false, refetchInterval: (query) => (query.state.data?.books?.status === 'REPLAYING' && query.state.data.replay?.status !== 'FAILED' ? REPLAY_POLL_MS : false) });

export const useBooksPreview = (door: LedgerDoor, enabled: boolean) => useQuery({ enabled, queryKey: key(door, 'preview'), queryFn: ({ signal }) => api.ledgerBooksPreview(door, signal), staleTime: STALE_MS });

export const useLedgerAccounts = (door: LedgerDoor) => useQuery({ queryKey: key(door, 'accounts'), queryFn: ({ signal }) => api.ledgerAccounts(door, signal), staleTime: STALE_MS });
export const useLedgerMappings = (door: LedgerDoor) => useQuery({ queryKey: key(door, 'mappings'), queryFn: ({ signal }) => api.ledgerMappings(door, signal), staleTime: STALE_MS });
export const useHeldEvents = (door: LedgerDoor) => useQuery({ queryKey: key(door, 'held'), queryFn: ({ signal }) => api.ledgerHeldEvents(door, signal), staleTime: STALE_MS });
export const useLedgerYears = (door: LedgerDoor) => useQuery({ queryKey: key(door, 'years'), queryFn: ({ signal }) => api.ledgerYears(door, signal), staleTime: STALE_MS });
export const useLedgerEntry = (door: LedgerDoor, id: string | undefined) => useQuery({ enabled: id !== undefined, queryKey: key(door, 'entry', id ?? ''), queryFn: ({ signal }) => api.ledgerEntry(door, id as string, signal), staleTime: STALE_MS });

export const useTrialBalance = (door: LedgerDoor, query: LedgerReportQuery) => useQuery({ queryKey: key(door, 'report', 'trial-balance', query), queryFn: ({ signal }) => api.ledgerReport<LedgerTrialBalance>(door, 'trial-balance', query, signal), staleTime: STALE_MS });
export const useProfitAndLoss = (door: LedgerDoor, query: LedgerReportQuery) => useQuery({ queryKey: key(door, 'report', 'profit-and-loss', query), queryFn: ({ signal }) => api.ledgerReport<LedgerProfitAndLoss>(door, 'profit-and-loss', query, signal), staleTime: STALE_MS });
export const useBalanceSheet = (door: LedgerDoor, query: LedgerReportQuery) => useQuery({ queryKey: key(door, 'report', 'balance-sheet', query), queryFn: ({ signal }) => api.ledgerReport<LedgerBalanceSheet>(door, 'balance-sheet', query, signal), staleTime: STALE_MS });

/** An account's card, a page at a time: the opening and closing balances are each page's own, from the server. */
export function useAccountCard(door: LedgerDoor, accountId: string | undefined, query: LedgerReportQuery) {
  const lines = useCursorList(key(door, 'report', 'account-card', accountId ?? '', query, 'lines'), (cursor) => api.ledgerReport<LedgerAccountCard>(door, 'account-card', { ...query, accountId, cursor, limit: '100' }), undefined, accountId !== undefined);
  const head = useQuery({
    enabled: accountId !== undefined,
    queryKey: key(door, 'report', 'account-card', accountId ?? '', query, 'head'),
    queryFn: ({ signal }) => api.ledgerReport<LedgerAccountCard>(door, 'account-card', { ...query, accountId, limit: '1' }, signal),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
  });
  return { lines, head };
}

export const JOURNAL_PAGE = 100;
export const useJournal = (door: LedgerDoor, range: { from: string; to: string }) => useCursorList(key(door, 'journal', range), (cursor) => api.ledgerEntries(door, { ...range, cursor, limit: JOURNAL_PAGE }));

export function useRefetchLedger(door: LedgerDoor) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: key(door) });
}

function useLedgerWrite<Input, Output>(door: LedgerDoor, write: (input: Input) => Promise<Output>) {
  const refetch = useRefetchLedger(door);
  return useMutation({ mutationFn: write, onSettled: () => void refetch() });
}
export const useOpenBooks = (door: LedgerDoor) => useLedgerWrite(door, () => api.openLedgerBooks(door));
export const usePutMapping = (door: LedgerDoor) => useLedgerWrite(door, (mapping: { kind: LedgerMapping['kind']; key: string; accountId: string | null; version: number }) => api.putLedgerMapping(door, mapping));
export const usePostEntry = (door: LedgerDoor) => useLedgerWrite(door, ({ entry, key: attempt }: { entry: LedgerManualEntry; key: string }) => api.postLedgerEntry(door, entry, attempt));
export const useReverseEntry = (door: LedgerDoor) => useLedgerWrite(door, ({ id, key: attempt }: { id: string; key: string }) => api.reverseLedgerEntry(door, id, attempt));
export const useCloseYear = (door: LedgerDoor) => useLedgerWrite(door, (year: number) => api.closeLedgerYear(door, year));
export const useReopenYear = (door: LedgerDoor) => useLedgerWrite(door, ({ year, reason }: { year: number; reason: string }) => api.reopenLedgerYear(door, year, reason));
