import type { HostedProfile } from '../api/client';
import { destinationsFor, isSubmitter, maySeeTeamPage } from '../data/roleAccess';
import { destinationOf } from './destinations';

/**
 * MUT-1389 (Model 2, AC3): where picking a profile in the chip's sheet goes. The section the person is in is kept when
 * the target profile has it: `/p/A/expenses` → `/p/B/expenses`. Pure, so every rule is a unit test.
 * - Only the section's own list is kept, never a record or a sub-page: a client id from one profile means nothing in
 *   another, so `/p/A/clients/<id>` lands on `/p/B/clients`.
 * - A section the target profile does not offer (Firm on a profile with no Firm, anything but Expenses for a firm
 *   submitter) lands on its home, as does home itself, the You pages, the Glance and every page outside a profile.
 * Replaces MUT-657 E-3's "always home".
 */
const PROFILE_SEGMENT = 'p';
const SECTION_SEGMENT_INDEX = 3; // '' / 'p' / ':id' / section
/** Reports has no destination (its own corner icon) but every profile has one; a submitter's role has no Reports page. */
const REPORTS = 'reports';
const CONVERSIONS = 'conversions';
const FIRM = 'firm';

export function switchTarget(pathname: string, targetId: string, target: Pick<HostedProfile, 'role'>): string {
  const home = `/p/${targetId}`;
  const segments = pathname.split(/[?#]/)[0].split('/');
  if (segments[1] !== PROFILE_SEGMENT) return home;
  const section = segments[SECTION_SEGMENT_INDEX];
  if (!section) return home;
  return isOffered(section, target) ? `${home}/${section}` : home;
}

/** MUT-1430: Reports, Currency exchange (✦ menu) and Firm (chip sheet) light no destination but each has its own rule. */
function isOffered(section: string, target: Pick<HostedProfile, 'role'> & Partial<Pick<HostedProfile, 'team' | 'owned'>>): boolean {
  if (section === REPORTS || section === CONVERSIONS) return !isSubmitter(target);
  if (section === FIRM) return maySeeTeamPage(target);
  return destinationsFor(target).some((d) => d.key === destinationOf(`/p/_/${section}`));
}
