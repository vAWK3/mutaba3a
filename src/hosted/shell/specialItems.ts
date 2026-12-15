import type { HostedProfile } from '../api/client';
import { isSubmitter, maySeeExpenseGroups } from '../data/roleAccess';

/**
 * The ✦ Special menu's rows (MUT-1430, ADR-486). The menu is a dropdown, never a page: each row opens a page that
 * already has its own URL. Pure, so the role rules are unit tests. `icon` names a generated icon, `text` the
 * `hosted.special.<text>.name` and `.sub` keys. The accounting file joins when MUT-1162 ships. MUT-1661: Reports is the
 * first row for everyone (it left the chrome corner); it is the account-level Glance, not a page of the open profile,
 * so it has no sub-line and its address is `/reports`.
 */
export type SpecialItemId = 'reports' | 'exchange' | 'allocation' | 'groups';

export interface SpecialItem {
  id: SpecialItemId;
  icon: 'insights' | 'convert' | 'allocation' | 'trip';
}

const SPECIAL_PATH: Record<SpecialItemId, string> = { reports: '/reports', exchange: '/conversions', allocation: '/expenses', groups: '/expenses/groups' };
/** MUT-574: not connected, the allocation row opens the Tax Authority step instead of the check. */
const ALLOCATION_CONNECT_PATH = '/you/invoicing';

export function specialItems(profile: Pick<HostedProfile, 'role' | 'business'>): SpecialItem[] {
  // A firm submitter's portal is Expenses only (DR2): no exchange, and Groups total everyone's spending (D6)
  const items: SpecialItem[] = [{ id: 'reports', icon: 'insights' }];
  if (!isSubmitter(profile)) items.push({ id: 'exchange', icon: 'convert' });
  // MUT-574: the allocation number check, on a business profile (the Tax Authority's numbers are a business's), never a submitter's
  if (!isSubmitter(profile) && profile.business) items.push({ id: 'allocation', icon: 'allocation' });
  if (maySeeExpenseGroups(profile)) items.push({ id: 'groups', icon: 'trip' });
  return items;
}

export function specialPath(profileId: string, id: SpecialItemId, connected = false): string {
  if (id === 'reports') return SPECIAL_PATH.reports;
  if (id === 'allocation' && !connected) return `/p/${profileId}${ALLOCATION_CONNECT_PATH}`;
  return `/p/${profileId}${SPECIAL_PATH[id]}`;
}

/** MUT-574: the allocation row's search: the check drawer on Expenses, or the Tax Authority step. */
export function specialSearch(id: SpecialItemId, connected = false): Record<string, string | boolean> | undefined {
  if (id !== 'allocation') return undefined;
  return connected ? { allocationCheck: true } : { step: 'taxAuthority' };
}
