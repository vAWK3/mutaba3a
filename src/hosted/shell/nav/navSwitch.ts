import type { HostedProfile } from '../../api/client';
import { maySeeTeamPage } from '../../data/roleAccess';
import { placeOf, placePath, placesFor, navKindOf } from '../places';

/**
 * MUT-2540: where picking another profile in the switcher goes. The place stays: `/p/A/budget` → `/p/B/budget`. A record
 * belongs to one profile, so its page falls back to the place's own list (`/p/A/projects/x` → `/p/B/projects`), and a
 * place the other profile does not have falls back to its Home. The person's Settings are the same whichever is open.
 */
type Target = Pick<HostedProfile, 'id' | 'role' | 'type' | 'isPersonalDefault'> & Partial<Pick<HostedProfile, 'team' | 'owned'>>;

/** Pages inside a place that are not one record, so the other profile has the same one. */
const SAME_PAGE: ReadonlySet<string> = new Set(['documents', 'check', 'price-list']);

export function navSwitchTarget(pathname: string, target: Target, features: readonly string[]): string {
  const home = `/p/${target.id}`;
  const segments = pathname.split(/[?#]/)[0].split('/').filter(Boolean);
  const inProfile = segments[0] === 'p';
  const rest = inProfile ? segments.slice(2) : segments;
  if (rest[0] === 'settings') return `${home}/${rest.slice(0, 2).join('/')}`;
  const id = placeOf(pathname);
  if (id === null) return home;
  const place = placesFor({ profile: target, features }).flatMap((section) => section.places).find((candidate) => candidate.id === id);
  if (!place) return home;
  if (rest[0] === 'firm') return maySeeTeamPage(target) ? `${home}/${rest.join('/')}` : placePath(target.id, place);
  // The same page of the other business's own settings; it says so itself when that business has no such section
  if (rest[0] === 'profiles' && navKindOf(target) === 'business') return [home, 'profiles', target.id, ...rest.slice(2, 3)].join('/');
  if (inProfile && SAME_PAGE.has(rest[0] ?? '') && rest.length === 1) return `${home}/${rest[0]}`;
  return placePath(target.id, place);
}
