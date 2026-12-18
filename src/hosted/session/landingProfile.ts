import type { HostedProfile } from '../api/client';
import { isVisibleProfile } from '../data/visibleProfiles';

/**
 * MUT-2124 (epic MUT-2120, ADR-638): which profile `/`, `/capture` and `/start/*` open. The portal's form of the server's
 * `resolveLandingProfile` (server/src/profile-visibility.ts): the person's default (`/v1/me` `user.defaultProfileId`),
 * else the profile opened last in this browser, else the first owned business, else Personal. A default or last-used
 * profile counts only while it is still in `/v1/me` and shown. A hidden Personal is returned only when nothing else exists.
 */
export interface LandingMe {
  user: { defaultProfileId?: string | null; personalHidden?: boolean };
  profiles: ReadonlyArray<Pick<HostedProfile, 'id' | 'owned' | 'isPersonalDefault' | 'type'>>;
}

export function resolveLandingProfileId(me: LandingMe, lastUsedId: string | null): string | null {
  const { profiles } = me;
  const visibility = { user: { personalHidden: me.user.personalHidden === true } };
  const usable = (id: string | null | undefined) => (id ? profiles.find((p) => p.id === id && isVisibleProfile(visibility, p)) : undefined);
  const chosen = usable(me.user.defaultProfileId) ?? usable(lastUsedId);
  if (chosen) return chosen.id;
  const business = profiles.find((p) => p.owned && !p.isPersonalDefault && p.type !== 'PERSONAL');
  if (business) return business.id;
  return (profiles.find((p) => p.isPersonalDefault) ?? profiles[0])?.id ?? null;
}

/** Where this browser keeps the last profile opened: `{ owner: <user id>, id }`. A per-viewer convenience; never sent. */
export const LAST_PROFILE_KEY = 'mutaba3a-portal-last-profile';

export function readLastProfile(userId: string): string | null {
  try {
    const raw = localStorage.getItem(LAST_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { owner?: unknown; id?: unknown };
    return parsed.owner === userId && typeof parsed.id === 'string' ? parsed.id : null;
  } catch {
    return null;
  }
}

export function rememberLastProfile(userId: string, profileId: string): void {
  try {
    localStorage.setItem(LAST_PROFILE_KEY, JSON.stringify({ owner: userId, id: profileId }));
  } catch {
    /* storage blocked: the landing falls to the next rule */
  }
}
