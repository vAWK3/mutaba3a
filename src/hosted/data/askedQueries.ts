import { useQuery } from '@tanstack/react-query';
import { api, type HostedProfile } from '../api/client';
import { profileKey, useMeOrNull } from '../session/me';

/**
 * MUT-2690: the requests accountants sent this business. Only where the server says an office may ask it
 * (`document_requests` in `/v1/me`, so the switch is on), and only for an owner or co-owner.
 */
export const ASKED_FEATURE = 'document_requests';
export const askedKey = (profileId: string) => profileKey(profileId, 'asked');
export const askedOneKey = (profileId: string, requestId: string) => profileKey(profileId, 'asked', requestId);

export function useAskedOn(profile: Pick<HostedProfile, 'owned'> | null): boolean {
  const me = useMeOrNull();
  return profile?.owned === true && me?.user.features.includes(ASKED_FEATURE) === true;
}

export function useOwnRequests(profileId: string, enabled: boolean) {
  return useQuery({ queryKey: askedKey(profileId), queryFn: ({ signal }) => api.ownDocumentRequests(profileId, signal), enabled, staleTime: 15_000 });
}

/** One request, asked of Makhzan as it is now; read again whenever the person comes back to the tab (after signing). */
export function useOwnRequest(profileId: string, requestId: string) {
  return useQuery({ queryKey: askedOneKey(profileId, requestId), queryFn: ({ signal }) => api.ownDocumentRequest(profileId, requestId, signal), refetchOnWindowFocus: 'always', staleTime: 15_000 });
}
