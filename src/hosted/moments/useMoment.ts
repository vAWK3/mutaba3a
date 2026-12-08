import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { NextMoment } from './momentStore';
import type { MomentSlot } from './portalMoments';

/** What the portal tells the arbiter about this moment of the visit. */
export interface MomentRequest {
  /** Client-detected moments that are due and drawable now. */
  candidates: readonly string[];
  /** Portal-surface moments this page cannot draw now. */
  exclude: readonly string[];
  entry: 'app' | 'deeplink';
  /** The profile the page is under, for a profile-scoped moment (MUT-609); absent on a page outside any profile. */
  profileId?: string | null;
}

/**
 * MUT-1226 (ADR-443): `GET /v1/me/moments/next` for one slot. The answer holds for the whole visit (the same slot,
 * candidates and exclusions ask the same question), so nothing refetches on focus or mount.
 */
export function momentQuery(slot: MomentSlot, request: MomentRequest) {
  return {
    queryKey: ['moment', slot, request.entry, request.candidates.join(','), request.exclude.join(','), request.profileId ?? ''] as const,
    queryFn: ({ signal }: { signal?: AbortSignal }) => api.nextMoment({ slot, ...request }, signal),
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  };
}

/** The moment the arbiter would show in `slot`, or null (none due, the budget spent, a failed read). */
export function useMoment(slot: MomentSlot, request: MomentRequest, enabled: boolean): { moment: NextMoment | null; pending: boolean } {
  const query = useQuery({ ...momentQuery(slot, request), enabled });
  return { moment: query.data?.moment ?? null, pending: enabled && query.isPending };
}
