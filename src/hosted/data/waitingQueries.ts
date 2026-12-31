import { useQuery } from '@tanstack/react-query';
import { ApiError, api, type Schemas } from '../api/client';
import { usePortalNav } from '../session/features';
import { profileKey } from '../session/me';

/**
 * MUT-2542 (ADR-758): everything that waits on the person, from one server read. The page, the sidebar's count and the
 * next item all use it, so they cannot disagree. Any write that goes through re-reads it (`queryClient.ts`), whichever
 * page the person finished the item on.
 */
export type Waiting = Schemas['Waiting'];
export type WaitingGroup = Waiting['groups'][number];
export type WaitingItem = Schemas['WaitingItem'];
export type WaitingSource = WaitingGroup['source'];

/** MUT-2767: To issue, To attach or Needs receipt, whole. */
export type WaitingSection = Schemas['WaitingSection'];

const STALE_MS = 15_000;

/** The last part of both keys: what a finished write looks for. */
export const WAITING_KEY = 'waiting-for-you';
export const waitingKey = (profileId: string) => profileKey(profileId, WAITING_KEY);
export const DESK_WAITING_KEY = ['desk', WAITING_KEY] as const;

/** Whether this person has Waiting for you: the sidebar is on for them. Otherwise To review stays as it was. */
export function useWaitingOn(): boolean {
  return usePortalNav();
}

export function useWaitingList(profileId: string, enabled = true) {
  return useQuery({ queryKey: waitingKey(profileId), queryFn: ({ signal }) => api.waiting(profileId, signal), enabled, staleTime: STALE_MS });
}

/** Under the list's own key, so whatever re-reads the list re-reads the open section too. */
export const waitingSectionKey = (profileId: string, source: WaitingSection['source']) => [...waitingKey(profileId), 'section', source] as const;

export function useWaitingSection(profileId: string, source: WaitingSection['source'] | null) {
  return useQuery({ queryKey: waitingSectionKey(profileId, source ?? 'to_issue'), queryFn: ({ signal }) => api.waitingSection(profileId, source ?? 'to_issue', signal), enabled: source !== null, staleTime: STALE_MS });
}

/** Null where the server has accountant access off (404). */
export function useDeskWaitingList(enabled = true) {
  return useQuery({
    queryKey: DESK_WAITING_KEY,
    queryFn: async ({ signal }): Promise<Waiting | null> => {
      try {
        return await api.clientsWaiting(signal);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    enabled,
    staleTime: STALE_MS,
  });
}
