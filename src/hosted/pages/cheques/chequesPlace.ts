import type { HostedProfile } from '../../api/client';
import { useChequesOn } from '../../data/chequeQueries';
import { isSubmitter } from '../../data/roleAccess';
import { usePortalNav } from '../../session/features';

/**
 * MUT-2549: whether this profile has the Cheques page of the new navigation: the portal_nav switch and the person's
 * `cheques` switch, on a business the role sees whole (a submitter's sidebar is Expenses only; a personal profile has no
 * Cheques place). False = the two To clear lists stay where they were.
 */
export function useChequesPlace(profile: Pick<HostedProfile, 'business' | 'role'>): boolean {
  const nav = usePortalNav();
  const cheques = useChequesOn();
  return nav && cheques && profile.business && !isSubmitter(profile);
}
