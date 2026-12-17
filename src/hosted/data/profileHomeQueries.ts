import { useQuery } from '@tanstack/react-query';
import { api, type HostedProfile } from '../api/client';
import { isSubmitter } from './roleAccess';
import { profileKey, useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';

/**
 * MUT-2145 (epic MUT-2131): the business Home. A signed-in member of a business or firm profile, where the server has
 * `business_home` on (`/v1/me` features); never a submitter (the server refuses), never on this device, never a personal
 * profile. Everyone else keeps today's page.
 */
export const BUSINESS_HOME_FEATURE = 'business_home';
const STALE_MS = 15_000;

export const homeReadKey = (profileId: string) => profileKey(profileId, 'home-read');

export function useBusinessHome(profile: Pick<HostedProfile, 'business' | 'role'>): boolean {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  return !local && me?.user.features.includes(BUSINESS_HOME_FEATURE) === true && profile.business === true && !isSubmitter(profile);
}

/** Home's one read: documents, supplier documents, customers and the statements, each with its own `status`. Under the profile's key, so a write refreshes it. */
export function useProfileHome(profileId: string, enabled: boolean) {
  return useQuery({
    queryKey: homeReadKey(profileId),
    queryFn: ({ signal }) => api.profileHome(profileId, signal),
    enabled,
    staleTime: STALE_MS,
  });
}
