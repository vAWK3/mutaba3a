/**
 * The You page's paths (MUT-425; MUT-1389 removed the Profiles tab and added Help): `/p/:id/you/account`, `/you/notifications`,
 * `/you/app`, `/you/help`, and the same without a profile (`/you/…`, for a person with no profile or on one they lost). Pure, so every rule is a unit test.
 *
 * A profile switch from the page keeps the section the person came from (eng review D3): the links into the page
 * carry it as `?from=<section>`, the part tabs and the drawers keep it, and only a known section survives the parse.
 * The You island also carries `?back=<path>`, the exact page it was opened from, so its second press returns there
 * (MUT-426 D7). Only the island reads it: a profile switch keeps the section, never the record.
 */

/**
 * The You page's parts. `end` is the second screen of Account (Sign out and Close my account): its own route, under
 * the Account tab, and not a tab of its own.
 */
export const YOU_PARTS = ['account', 'notifications', 'app', 'help', 'get-started', 'end'] as const;
export type YouPart = (typeof YOU_PARTS)[number];

/**
 * The profile's sections, by their first path segment after `/p/:id` (home is the bare path). Reports is one too:
 * every profile has its own. MUT-657: Owed's overview is `/owed`.
 */
export const SECTION_SEGMENTS = ['owed', 'clients', 'receivables', 'payments', 'documents', 'expenses', 'conversions', 'reports'] as const;
export type SectionSegment = (typeof SECTION_SEGMENTS)[number];

/**
 * MUT-1577 (ADR-49x): Settings, one list behind the You island, replaces the You tabs. `/p/:id/settings[/<group>]` and
 * `/settings[/<group>]` without a profile. The old `/you/<part>` paths redirect here (`legacyYouRedirect`). `youPath` now
 * returns the Settings address of the part's group, so every link that used the You tabs lands in the right group.
 */
export const SETTINGS_GROUPS = ['security', 'plan', 'notifications', 'privacy', 'ways', 'about', 'help', 'get-started', 'end'] as const;
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];
export const isSettingsGroup = (value: unknown): value is SettingsGroup => typeof value === 'string' && (SETTINGS_GROUPS as readonly string[]).includes(value);
const SETTINGS_SEGMENT = 'settings';

/** Where a legacy You part lands: its group, or the Settings list itself (the old App tab was Language and preferences). */
const PART_GROUP: Record<YouPart, SettingsGroup | null> = { account: 'security', notifications: 'notifications', app: null, help: 'help', 'get-started': 'get-started', end: 'end' };

export function settingsPath(profileId: string | null, group?: SettingsGroup | null): string {
  const base = profileId ? `/p/${profileId}/${SETTINGS_SEGMENT}` : `/${SETTINGS_SEGMENT}`;
  return group ? `${base}/${group}` : base;
}

/** The Settings address a legacy `/you/<part>` path redirects to (its search is kept by the caller). */
export function legacyYouRedirect(profileId: string | null, part: YouPart): string {
  return settingsPath(profileId, PART_GROUP[part]);
}

export function isSettingsPath(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  return segments[0] === SETTINGS_SEGMENT || (segments[0] === 'p' && segments[2] === SETTINGS_SEGMENT);
}

const SECTION_SEGMENT_INDEX = 3; // '' / 'p' / ':id' / section
const YOU_SEGMENT = 'you';
const PART_SUFFIX: Record<YouPart, string> = { account: '/account', notifications: '/notifications', app: '/app', help: '/help', 'get-started': '/get-started', end: '/account/end' };

function isSection(value: unknown): value is SectionSegment {
  return typeof value === 'string' && (SECTION_SEGMENTS as readonly string[]).includes(value);
}

/** The section a path is in, or undefined for home, the You page and anything unknown. */
export function sectionOf(pathname: string): SectionSegment | undefined {
  const segment = pathname.split('/')[SECTION_SEGMENT_INDEX];
  return isSection(segment) ? segment : undefined;
}

export function isYouPath(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  return segments[0] === YOU_SEGMENT || (segments[0] === 'p' && segments[2] === YOU_SEGMENT) || isSettingsPath(pathname);
}

/** Legacy You path of a part (what the redirect routes answer to). Links use `youPath`, which is the Settings address. */
export function legacyYouPath(profileId: string | null, part: YouPart): string {
  const base = profileId ? `/p/${profileId}/${YOU_SEGMENT}` : `/${YOU_SEGMENT}`;
  return `${base}${PART_SUFFIX[part]}`;
}

export function youPath(profileId: string | null, part: YouPart): string {
  return legacyYouRedirect(profileId, part);
}

export interface YouSearch {
  from?: SectionSegment;
  back?: string;
}

/**
 * A page inside a profile, path only: `/p/<id>` then a known section and its own segments. No query, hash, dot
 * segment, backslash or second slash can pass, so `back` never leaves the portal or reaches the You page (D7).
 */
const BACK_PATH = /^\/p\/([\w-]+)(?:\/([a-z]+)(?:\/[\w-]+)*)?$/;

export function backOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = BACK_PATH.exec(value);
  if (!match) return undefined;
  const section = match[2];
  return section === undefined || isSection(section) ? value : undefined;
}

export function parseYouSearch(raw: Record<string, unknown>): YouSearch {
  const back = backOf(raw.back);
  return { ...(isSection(raw.from) ? { from: raw.from } : {}), ...(back ? { back } : {}) };
}

/** A section's own page in a profile, or the profile's home without one. */
export function sectionPath(profileId: string, from: SectionSegment | undefined): string {
  return from ? `/p/${profileId}/${from}` : `/p/${profileId}`;
}

/** The old Profiles tab's addresses (`/you`, `/you/profiles`): the profile chip's sheet holds them now (MUT-1389). */
export const LEGACY_PROFILES_SEGMENT = 'profiles';

/** The profile's home with the chip's sheet open (`?profiles=1`): where the old You › Profiles links go (MUT-1389). */
export function profileSheetPath(profileId: string): { to: string; search: { profiles: 1 } } {
  return { to: `/p/${profileId}`, search: { profiles: 1 } };
}

/** Where the island's second press leaves the You page for: the exact page in this profile, else the kept section. */
export function islandTarget(profileId: string | null, search: YouSearch): string {
  if (!profileId) return '/';
  if (search.back?.split('/')[2] === profileId) return search.back;
  return sectionPath(profileId, search.from);
}

/**
 * MUT-1657 (You area, ux R1/R5): one page per profile, outside You. `/p/:id/profiles/:profileId[/:section]`: `:id` is the
 * work profile (where the chrome returns), `:profileId` the profile whose settings these are; opening another profile's
 * page never switches the work profile (MUT-1530 D6). The chip is hidden here (`isProfilePagePath`). MUT-1883: `brand`, the business's branding.
 */
export const PROFILE_SECTIONS = ['details', 'papers', 'brand', 'accountant', 'invoicing', 'employees', 'categories', 'accounts', 'import', 'export'] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];
export const isProfileSection = (value: unknown): value is ProfileSection => typeof value === 'string' && (PROFILE_SECTIONS as readonly string[]).includes(value);
const PROFILE_PAGE_SEGMENT = 'profiles';

/**
 * Sections that moved; their old addresses still open what replaced them. MUT-2618: Members became the Team page.
 * MUT-2617: Owners are on the Team page too, and Business details is part of Details (which keeps the address's search).
 */
export function movedSectionPath(workId: string, profileId: string, segment: string | undefined): string | null {
  if (segment === 'members' || segment === 'owners') return `/p/${profileId}/firm`;
  return segment === 'business' ? profilePagePath(workId, profileId, 'details') : null;
}

export function profilePagePath(workId: string, profileId: string, section?: ProfileSection | null): string {
  const base = `/p/${workId}/${PROFILE_PAGE_SEGMENT}/${profileId}`;
  return section ? `${base}/${section}` : base;
}

export function isProfilePagePath(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  return segments[0] === 'p' && segments[2] === PROFILE_PAGE_SEGMENT && segments.length >= 4;
}
