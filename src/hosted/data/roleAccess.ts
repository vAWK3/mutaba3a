import { ownersSectionVisible } from './profileRules';
import type { HostedProfile } from '../api/client';
import { DESTINATIONS } from '../shell/destinations';
import { isProfilePagePath, isYouPath, sectionOf } from '../shell/youRoutes';

/**
 * MUT-305 (ADR-099 decision 2; firm-books plan DR2, approved 2026-10-19): what the portal shows a firm role. The server
 * enforces every rule (403 ROLE_NOT_PERMITTED, own rows only); this file only hides what would be refused, reading
 * GET /v1/me's `role`. A null role is every profile where roles don't apply, and nothing changes there. An OWNER and a
 * BOOKKEEPER see the whole portal (Basel, 2026-11-29: a bookkeeper issues and exports too).
 */

type RoleProfile = Pick<HostedProfile, 'role'>;

export function isSubmitter(profile: RoleProfile): boolean {
  return profile.role === 'SUBMITTER';
}

/**
 * DR2: a submitter's nav is Expenses only. MUT-1430: Firm left the pill for the profile chip's sheet (`maySeeTeamPage`).
 */
export function destinationsFor(profile: RoleProfile): ReadonlyArray<(typeof DESTINATIONS)[number]> {
  if (isSubmitter(profile)) return DESTINATIONS.filter((d) => d.key === 'expenses');
  return DESTINATIONS;
}

/**
 * MUT-1130, MUT-961 (ADR-512): the Team page (Members, Month close, VAT) is for an owner, and read-only for a
 * bookkeeper. A Business owner whose profile has a team (`team`, the owner's `team_access`) is an owner here even
 * where no role applies. The server's role and flag, never a list here.
 */
export function maySeeTeamPage(profile: Pick<HostedProfile, 'role'> & Partial<Pick<HostedProfile, 'team' | 'owned'>>): boolean {
  return profile.role === 'OWNER' || profile.role === 'BOOKKEEPER' || (profile.team === true && profile.owned === true);
}

/**
 * MUT-2618: who has the one Team page. The Team rule above, or a team Malafat manages for anyone who may see who is on
 * it (they read the list there, as they did on the Members section it replaced).
 */
export function maySeeTeam(profile: Parameters<typeof maySeeTeamPage>[0] & Parameters<typeof ownersSectionVisible>[0]): boolean {
  // MUT-2617: the owners are on the Team page, so whoever owns a business that can be co-owned has it too.
  return maySeeTeamPage(profile) || (profile.managedInMalafat === true && maySeeMembers(profile)) || ownersSectionVisible(profile);
}

/** MUT-1130: only an owner invites, re-roles and removes (the server answers 403 ROLE_NOT_PERMITTED to anyone else). */
export function mayManageMembers(profile: RoleProfile): boolean {
  return profile.role === 'OWNER';
}

/**
 * The pages a submitter may open: their Expenses (and its Receipts), and the You page. Not Groups (firm-wide totals).
 * MUT-2542: and Waiting for you, which holds only what came back to them (without the sidebar it sends them on to Expenses).
 */
export function mayOpenPath(profile: RoleProfile, pathname: string): boolean {
  if (!isSubmitter(profile) || isYouPath(pathname) || isProfilePagePath(pathname)) return true;
  if (/^\/p\/[^/]+\/waiting\/?$/.test(pathname)) return true;
  if (sectionOf(pathname) !== 'expenses') return false;
  return pathname.split('/')[4] !== 'groups';
}

/** DR2: where a submitter lands when they open the profile or a page their role doesn't have. */
export function roleLandingPath(profile: Pick<HostedProfile, 'id'>): string {
  return `/p/${profile.id}/expenses`;
}

/** Groups total everyone's expenses in a window; a submitter sees only their own (D6). */
export function maySeeExpenseGroups(profile: RoleProfile): boolean {
  return !isSubmitter(profile);
}

/** MUT-1457: a firm submitter has no Projects row (figures total everyone's entries); their Project field lists every project (AC11, Basel 2026-12-08). */
export function maySeeProjects(profile: RoleProfile): boolean {
  return !isSubmitter(profile);
}

/** Moving a receipt takes it out of the firm; the server refuses a submitter. */
export function mayMoveReceiptsFrom(profile: RoleProfile): boolean {
  return !isSubmitter(profile);
}

/** firm-books.md §4.2 members row: a submitter doesn't see who else is on the firm. */
export function maySeeMembers(profile: RoleProfile): boolean {
  return !isSubmitter(profile);
}

/** R6: the records file is an owner's or a bookkeeper's, never a submitter's. */
export function mayExportRecords(profile: RoleProfile): boolean {
  return !isSubmitter(profile);
}

/** MUT-307 (§4.2 "+ approve"): an owner or a bookkeeper approves and rejects; the server answers 403 to anyone else. */
export function mayApproveExpenses(profile: RoleProfile): boolean {
  return profile.role === 'OWNER' || profile.role === 'BOOKKEEPER';
}

/** MUT-307 (ux §3.2): the To approve tab shows while approval is on, or while rows still wait after it was turned off. */
export function approvalTabVisible(profile: Pick<HostedProfile, 'role' | 'requireApproval'>, waiting: number): boolean {
  return mayApproveExpenses(profile) && (profile.requireApproval === true || waiting > 0);
}

/** MUT-307 (§4.2 own): while approval is on, a submitter's approved row is the firm's: they read it, nothing more. */
export function expenseLockedForRole(profile: Pick<HostedProfile, 'role' | 'requireApproval'>, expense: { approval?: string }): boolean {
  return isSubmitter(profile) && profile.requireApproval === true && (expense.approval ?? 'APPROVED') === 'APPROVED';
}
