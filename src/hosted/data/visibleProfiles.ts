import type { HostedProfile, Me } from '../api/client';

/**
 * MUT-2122 (epic MUT-2120, ADR-638): the one portal check for "is this profile shown to the person". Mirrors the
 * server's `isVisibleProfile` (server/src/profile-visibility.ts): false only for the person's own Personal while
 * `user.personalHidden`. `/v1/me` still lists a hidden Personal so Show Personal can offer it; every other list, pick
 * and cross-profile read goes through `visibleProfiles`. The signed-out portal has no flag and shows everything.
 */
type Visibility = { user?: Pick<Me['user'], 'personalHidden'> | null };

export function isVisibleProfile(me: Visibility, profile: Pick<HostedProfile, 'isPersonalDefault'>): boolean {
  return !(me.user?.personalHidden === true && profile.isPersonalDefault === true);
}

/** The profiles to list, pick from or total. A hidden Personal that is all there is stays (never an empty list). */
export function visibleProfiles<P extends Pick<HostedProfile, 'isPersonalDefault'>>(me: Visibility, profiles: readonly P[]): P[] {
  const shown = profiles.filter((p) => isVisibleProfile(me, p));
  return shown.length > 0 ? shown : [...profiles];
}
