import type { HostedProfile } from '../api/client';
import { BUDGET_FEATURE } from '../pages/budget/budgetRules';
import { LEDGER_FEATURE } from '../data/ledgerFeature';
import { isSubmitter, maySeeExpenseGroups, maySeeProjects } from '../data/roleAccess';
import { EXPENSE_EVENTS_FEATURE, PROJECTS_FEATURE } from '../session/features';

/**
 * The ✦ Special menu's rows (MUT-1430, ADR-486). The menu is a dropdown, never a page: each row opens a page that
 * already has its own URL. Pure, so the role rules are unit tests. `icon` names a generated icon, `text` the
 * `hosted.special.<text>.name` key. The accounting file joins when MUT-1162 ships. MUT-1661: Reports is the first row
 * for everyone (it left the chrome corner); it is the account-level Glance, not a page of the open profile, so its
 * address is `/reports`. MUT-1935 (option A): the rows lost their sub-lines, and the Add tiles above them
 * (`quickEntries.ts`) are the entries, the allocation number check among them.
 */
export type SpecialItemId = 'reports' | 'budget' | 'ledger' | 'exchange' | 'groups' | 'matters' | 'projects' | 'events';

export interface SpecialItem {
  id: SpecialItemId;
  icon: 'insights' | 'budget' | 'ledger' | 'convert' | 'trip' | 'matter';
}

const SPECIAL_PATH: Record<SpecialItemId, string> = { reports: '/reports', budget: '/budget', ledger: '/ledger', exchange: '/conversions', groups: '/expenses/groups', matters: '/matters', projects: '/projects', events: '/events' };

export function specialItems(profile: Pick<HostedProfile, 'role'> & Partial<Pick<HostedProfile, 'matters'>>, features: readonly string[] = []): SpecialItem[] {
  // A firm submitter's portal is Expenses only (DR2): no exchange, and Groups total everyone's spending (D6)
  const items: SpecialItem[] = [{ id: 'reports', icon: 'insights' }];
  // MUT-1518 (ADR-743): budgets, for everyone who reads the profile's money
  if (!isSubmitter(profile) && features.includes(BUDGET_FEATURE)) items.push({ id: 'budget', icon: 'budget' });
  // MUT-1288: the firm's books are its Bookkeeper's; an owner is never shown them (ADR-564 G3)
  if (profile.role === 'BOOKKEEPER' && features.includes(LEDGER_FEATURE)) items.push({ id: 'ledger', icon: 'ledger' });
  if (!isSubmitter(profile)) items.push({ id: 'exchange', icon: 'convert' });
  // MUT-2612 (ADR-792): Malafat's matters, only where the profile has them
  if (profile.matters && !isSubmitter(profile)) items.push({ id: 'matters', icon: 'matter' });
  // MUT-1457 (ADR-475): with projects_v2 on, Projects (the matter folder icon) takes a row of its own
  if (features.includes(PROJECTS_FEATURE) && maySeeProjects(profile)) items.push({ id: 'projects', icon: 'matter' });
  // MUT-2472 (MUT-2470): Events, after Projects, or where Groups was with projects_v2 off. An older server names no
  // `expense_events`: the row stays Groups, unless projects_v2 is on (its Groups pages then have nowhere to go).
  if (maySeeExpenseGroups(profile)) {
    if (features.includes(EXPENSE_EVENTS_FEATURE)) items.push({ id: 'events', icon: 'trip' });
    else if (!features.includes(PROJECTS_FEATURE)) items.push({ id: 'groups', icon: 'trip' });
  }
  return items;
}

export function specialPath(profileId: string, id: SpecialItemId): string {
  if (id === 'reports') return SPECIAL_PATH.reports;
  return `/p/${profileId}${SPECIAL_PATH[id]}`;
}
