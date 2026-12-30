import type { Me } from '../api/client';

export interface FirstRunTarget {
  to: string;
}

/**
 * Where a person lands after the first sign-in from a signup link (MUT-368, D13): their personal profile's Home.
 * Anywhere a profile is missing, `/` decides (HomeRedirect: the first profile, or the offer to create one).
 */
export function firstRunPath(me: Me): FirstRunTarget {
  const personal = me.profiles.find((profile) => profile.isPersonalDefault);
  return { to: personal ? `/p/${personal.id}` : '/' };
}
