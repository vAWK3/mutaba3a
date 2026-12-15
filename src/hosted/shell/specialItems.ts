import type { HostedProfile } from '../api/client';
import { isSubmitter, maySeeExpenseGroups } from '../data/roleAccess';

/**
 * The ✦ Special menu's rows (MUT-1430, ADR-486). The menu is a dropdown, never a page: each row opens a page that
 * already has its own URL. Pure, so the role rules are unit tests. `icon` names a generated icon, `text` the
 * `hosted.special.<text>.name` key. The accounting file joins when MUT-1162 ships. MUT-1661: Reports is the first row
 * for everyone (it left the chrome corner); it is the account-level Glance, not a page of the open profile, so its
 * address is `/reports`. MUT-1935 (option A): the rows lost their sub-lines, and the Add tiles above them
 * (`quickEntries.ts`) are the entries, the allocation number check among them.
 */
export type SpecialItemId = 'reports' | 'exchange' | 'groups';

export interface SpecialItem {
  id: SpecialItemId;
  icon: 'insights' | 'convert' | 'trip';
}

const SPECIAL_PATH: Record<SpecialItemId, string> = { reports: '/reports', exchange: '/conversions', groups: '/expenses/groups' };

export function specialItems(profile: Pick<HostedProfile, 'role'>): SpecialItem[] {
  // A firm submitter's portal is Expenses only (DR2): no exchange, and Groups total everyone's spending (D6)
  const items: SpecialItem[] = [{ id: 'reports', icon: 'insights' }];
  if (!isSubmitter(profile)) items.push({ id: 'exchange', icon: 'convert' });
  if (maySeeExpenseGroups(profile)) items.push({ id: 'groups', icon: 'trip' });
  return items;
}

export function specialPath(profileId: string, id: SpecialItemId): string {
  if (id === 'reports') return SPECIAL_PATH.reports;
  return `/p/${profileId}${SPECIAL_PATH[id]}`;
}
