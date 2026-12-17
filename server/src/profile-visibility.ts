import { isBusinessProfile, memberProfilesOf, ownsProfile, verdictProfilesOf } from './personal-profile.js';
import type { LedgerStore, MembershipRole, Organization, UserRecord } from './repositories/ports.js';

/**
 * MUT-2121 (epic MUT-2120, ADR-638): which profiles a person sees, and which one logging starts in. The one
 * predicate every list, pick, total and count asks (ids and flags only, so the signed-out portal's snapshot user fits).
 */
export type VisibilityUser = Pick<UserRecord, 'id'> & Partial<Pick<UserRecord, 'personalHidden' | 'defaultProfileId'>>;
export interface VisibilityEntry {
  organization: Organization;
  role: MembershipRole;
}

const isOwnPersonal = (userId: string, organization: Pick<Organization, 'personalOwnerUserId'>): boolean => organization.personalOwnerUserId === userId;

/** False only for the person's own Personal profile while they have hidden it; every other profile is visible. */
export function isVisibleProfile(user: VisibilityUser, profile: Pick<Organization, 'personalOwnerUserId'>): boolean {
  return !(user.personalHidden === true && isOwnPersonal(user.id, profile));
}

/** Hiding Personal needs another profile the person owns (a business, created or co-owned), so they are never left with none. */
export function canHidePersonal(userId: string, entries: readonly VisibilityEntry[]): boolean {
  return entries.some(({ organization, role }) => !isOwnPersonal(userId, organization) && ownsProfile(organization, userId, role));
}

/** The default as clients should read it: null when none is stored, the person left or lost that profile, or it is a hidden Personal. */
export function effectiveDefaultProfileId(user: VisibilityUser, entries: readonly VisibilityEntry[]): string | null {
  const id = user.defaultProfileId ?? null;
  return id !== null && entries.some(({ organization }) => organization.id === id && isVisibleProfile(user, organization)) ? id : null;
}

/**
 * The profile a person's entries land on when nothing else says: the default, else `lastUsedId` (the client's own
 * memory: the last entry's profile on the phone, the last opened in a browser), else the first owned business, else
 * Personal, else null. A default or last-used profile counts only while the person is still a member and it is
 * visible. Personal is returned when hidden only if nothing else exists. `entries` are in membership order.
 */
export function resolveLandingProfile(user: VisibilityUser, entries: readonly VisibilityEntry[], lastUsedId: string | null = null): string | null {
  const usable = (id: string | null | undefined) => (id ? entries.find(({ organization }) => organization.id === id && isVisibleProfile(user, organization)) : undefined);
  const chosen = usable(user.defaultProfileId) ?? usable(lastUsedId);
  if (chosen) return chosen.organization.id;
  const business = entries.find(({ organization, role }) => ownsProfile(organization, user.id, role) && isBusinessProfile(organization));
  if (business) return business.organization.id;
  const personal = entries.find(({ organization }) => isOwnPersonal(user.id, organization));
  return personal?.organization.id ?? null;
}

/** The landing profile of a person, from their memberships (server callers: the email intake, MUT-2123). */
export async function landingProfileOf(store: Pick<LedgerStore, 'memberships' | 'organizations'>, user: VisibilityUser, lastUsedId: string | null = null): Promise<string | null> {
  return resolveLandingProfile(user, await memberProfilesOf(store, user.id), lastUsedId);
}

/**
 * MUT-2122: the profiles an aggregate (a total, a count, a cross-profile list) reads: `isVisibleProfile` over the set.
 * When that would leave none (Personal hidden and nothing else left), the set stays whole: a person is never shown nothing.
 */
export function visibleOnly<T>(user: VisibilityUser, items: readonly T[], organizationOf: (item: T) => Pick<Organization, 'personalOwnerUserId'>): T[] {
  if (user.personalHidden !== true) return [...items];
  const shown = items.filter((item) => isVisibleProfile(user, organizationOf(item)));
  return shown.length > 0 ? shown : [...items];
}

/** `visibleOnly` for ids: reads the profiles only while Personal is hidden, so everyone else pays no query. */
export async function visibleProfileIds(store: Pick<LedgerStore, 'organizations'>, user: VisibilityUser, ids: readonly string[]): Promise<string[]> {
  if (user.personalHidden !== true || ids.length === 0) return [...ids];
  const loaded = await Promise.all(ids.map((id) => store.organizations.getById(id)));
  const hiddenIds = new Set(ids.filter((_, i) => loaded[i] && !isVisibleProfile(user, loaded[i]!)));
  const shown = ids.filter((id) => !hiddenIds.has(id));
  return shown.length > 0 ? shown : [...ids];
}

/** The person's visibility fields, for a caller that holds only the id (a job, a source); a missing user reads as not hidden. */
export async function visibilityUserOf(store: Pick<LedgerStore, 'users'>, userId: string): Promise<VisibilityUser> {
  return (await store.users.getById(userId)) ?? { id: userId };
}

/** The profiles Reports' verdict and the monthly summary read (`verdictProfilesOf`), without a hidden Personal. */
export async function visibleVerdictProfilesOf(store: Pick<LedgerStore, 'memberships' | 'organizations'>, user: VisibilityUser) {
  return visibleOnly(user, await verdictProfilesOf(store, user.id), (p) => p.organization);
}
