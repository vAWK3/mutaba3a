import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Schemas } from '../api/client';
import { profileKey } from '../session/me';
import type { RepeatSchedule } from './repeatRules';

/** MUT-2219: the schedules' reads and writes. A 404 means REPEAT_DOCUMENTS is off. */
const repeatKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'repeat-schedules', ...rest);

export function useRepeatSchedules(profileId: string, customerId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: repeatKey(profileId, customerId ?? ''),
    queryFn: ({ signal }) => api.repeatSchedules(profileId, customerId ? { customerId } : {}, signal),
    enabled: enabled && Boolean(customerId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    staleTime: 30_000,
  });
}

/** The schedule of THIS document (set from it), not every schedule of its customer and type. */
export function useDocumentRepeat(profileId: string, documentId: string, enabled = true) {
  return useQuery({
    queryKey: repeatKey(profileId, 'document', documentId),
    queryFn: ({ signal }) => api.documentRepeat(profileId, documentId, signal),
    enabled,
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    staleTime: 30_000,
  });
}

export function useRepeatMutations(profileId: string) {
  const queryClient = useQueryClient();
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: repeatKey(profileId) });
    void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'documents-due') });
  };
  return {
    create: useMutation({ mutationFn: (body: Schemas['CreateRepeatScheduleRequest']) => api.createRepeatSchedule(profileId, body), onSuccess: done }),
    change: useMutation({ mutationFn: (v: { schedule: RepeatSchedule; body: Schemas['PatchRepeatScheduleRequest'] }) => api.changeRepeatSchedule(profileId, v.schedule, v.body), onSuccess: done }),
    action: useMutation({ mutationFn: (v: { id: string; action: 'pause' | 'resume' | 'end' }) => api.repeatAction(profileId, v.id, v.action), onSuccess: done }),
    skip: useMutation({ mutationFn: (v: { id: string; date: string }) => api.skipRepeatDate(profileId, v.id, v.date), onSuccess: done }),
  };
}
