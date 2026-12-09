import type { HostedProfile } from '../api/client';
import { isSubmitter, maySeeExpenseGroups } from '../data/roleAccess';

/**
 * The ✦ Special menu's rows (MUT-1430, ADR-486). The menu is a dropdown, never a page: each row opens a page that
 * already has its own URL. Pure, so the role rules are unit tests. `icon` names a generated icon, `text` the
 * `hosted.special.<text>.name` and `.sub` keys. The accounting file joins when MUT-1162 ships.
 */
export type SpecialItemId = 'exchange' | 'groups';

export interface SpecialItem {
  id: SpecialItemId;
  icon: 'convert' | 'trip';
}

const SPECIAL_PATH: Record<SpecialItemId, string> = { exchange: '/conversions', groups: '/expenses/groups' };

export function specialItems(profile: Pick<HostedProfile, 'role'>): SpecialItem[] {
  // A firm submitter's portal is Expenses only (DR2): no exchange, and Groups total everyone's spending (D6)
  const items: SpecialItem[] = isSubmitter(profile) ? [] : [{ id: 'exchange', icon: 'convert' }];
  if (maySeeExpenseGroups(profile)) items.push({ id: 'groups', icon: 'trip' });
  return items;
}

export function specialPath(profileId: string, id: SpecialItemId): string {
  return `/p/${profileId}${SPECIAL_PATH[id]}`;
}
