import type { HostedProfile } from '../api/client';
import { DESTINATIONS } from '../shell/destinations';
import { isYouPath, sectionOf } from '../shell/youRoutes';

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
 * DR2: a submitter's nav is Expenses only. MUT-1130 (DR1): Firm is the owner's and the bookkeeper's, on a profile where
 * roles apply; everywhere else the pill is as it was.
 */
export function destinationsFor(profile: RoleProfile): ReadonlyArray<(typeof DESTINATIONS)[number]> {
  if (isSubmitter(profile)) return DESTINATIONS.filter((d) => d.key === 'spent');
  return maySeeFirmPage(profile) ? DESTINATIONS : DESTINATIONS.filter((d) => d.key !== 'firm');
}

/** MUT-1130: the Firm page (Members) is for an owner, and read-only for a bookkeeper. The server's role, never a list here. */
export function maySeeFirmPage(profile: RoleProfile): boolean {
  return profile.role === 'OWNER' || profile.role === 'BOOKKEEPER';
}

/** MUT-1130: only an owner invites, re-roles and removes (the server answers 403 ROLE_NOT_PERMITTED to anyone else). */
export function mayManageMembers(profile: RoleProfile): boolean {
  return profile.role === 'OWNER';
}

/** The pages a submitter may open: their Expenses (and its Receipts), and the You page. Not Groups (firm-wide totals). */
export function mayOpenPath(profile: RoleProfile, pathname: string): boolean {
  if (!isSubmitter(profile) || isYouPath(pathname)) return true;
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
