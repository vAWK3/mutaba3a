import type { HostedProfile } from '../api/client';
import { useWritableFor } from '../session/me';

/**
 * MUT-1260: whether the member may issue documents and cancel a payment request on the profile: its owners and a
 * bookkeeper (the server's `canIssueOn`). A submitter never does. Settings screens keep `profile.owned`.
 */
export function canIssueOn(profile: Pick<HostedProfile, 'owned' | 'role'>): boolean {
  return profile.owned === true || profile.role === 'BOOKKEEPER';
}

/** `canIssueOn`, and the profile's plan is open to writes. */
export function useCanIssue(profile: Pick<HostedProfile, 'billing' | 'owned' | 'role'>): boolean {
  return useWritableFor(profile) && canIssueOn(profile);
}
