import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type WrittenOffItem } from '../api/client';
import { profileKey, useMeOrNull } from '../session/me';
import { invalidateIncome } from './incomeQueries';
import { isBucketOff, joined, type BucketPages } from './documentFirstQueries';

/**
 * MUT-1662: won't be paid. The Written off bucket keys under `receivables`, so every income write (`invalidateIncome`)
 * refreshes it; a write-off and its undo also move the Owed figures, which `invalidateIncome` reads again.
 */

const STALE_MS = 15_000;

export const WRITE_OFF_FEATURE = 'write_off';

/** Whether Won't be paid is on (WRITE_OFF, `write_off` in /v1/me features): every write-off surface hides without it. */
export function useWriteOffOn(): boolean {
  return useMeOrNull()?.user.features.includes(WRITE_OFF_FEATURE) === true;
}
const PAGE = 50;

export const writtenOffKey = (profileId: string) => profileKey(profileId, 'receivables', 'written-off');

/** The Written off row and its drawer: per currency the total and count, and the items, newest write-off first. */
export function useWrittenOff(profileId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: writtenOffKey(profileId),
    queryFn: ({ pageParam, signal }) => api.writtenOff(profileId, { limit: PAGE, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (data): BucketPages<WrittenOffItem> => joined<WrittenOffItem>(data.pages),
    staleTime: STALE_MS,
    enabled,
    retry: (failures, error) => !isBucketOff(error) && failures < 2,
  });
}

export function useWriteOff(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ receivableId, date, reason, idempotencyKey }: { receivableId: string; date: string; reason: string; idempotencyKey: string }) =>
      api.writeOffReceivable(profileId, receivableId, { date, ...(reason.trim() ? { reason: reason.trim() } : {}) }, idempotencyKey),
    onSuccess: () => invalidateIncome(queryClient, profileId),
  });
}

export function useUndoWriteOff(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ receivableId, idempotencyKey }: { receivableId: string; idempotencyKey: string }) => api.undoWriteOff(profileId, receivableId, idempotencyKey),
    onSuccess: () => invalidateIncome(queryClient, profileId),
  });
}
