import type { HostedProfile } from '../api/client';
import { SAVINGS_GOALS_FEATURE, usePortalNav } from '../session/features';
import { useMeOrNull } from '../session/me';

/** MUT-2461: goals are You's alone, with the new navigation and the server's `savings_goals`. */
export function useGoalsPlace(profile: Pick<HostedProfile, 'isPersonalDefault'>): boolean {
  const nav = usePortalNav();
  return useMeOrNull()?.user.features.includes(SAVINGS_GOALS_FEATURE) === true && nav && profile.isPersonalDefault;
}
