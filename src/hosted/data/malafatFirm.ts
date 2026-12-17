import type { HostedProfile, IssuingSetup } from '../api/client';
import { profilePagePath } from '../shell/youRoutes';

/**
 * MUT-727 (epic MUT-713, ADR-513): a firm Malafat syncs issues documents (when the server's MALAFAT_FIRM_ISSUING is on)
 * and its invoicing setup is managed in Malafat. The server decides everything; this file only says who may ask and
 * reads what it answers: Partners (OWNER) and Bookkeepers issue, Submitters never, and a 404 means the switch is off.
 */
export type MalafatFirmProfile = Pick<HostedProfile, 'managedInMalafat' | 'writerOfRecord'>;
export type MissingItem = NonNullable<IssuingSetup['missingItems']>[number];
export type MissingItemName = MissingItem['item'];

/** A firm Malafat syncs the members of, or writes the books of. */
export function onMalafatFirm(profile: Partial<MalafatFirmProfile> | null | undefined): boolean {
  return profile?.managedInMalafat === true || profile?.writerOfRecord === 'MALAFAT';
}

/** The firm roles that issue (the server's FIRM_ROLE_MATRIX row `issuing`): a Partner and a Bookkeeper. */
export function issuingRole(profile: Pick<HostedProfile, 'role'>): boolean {
  return profile.role === 'OWNER' || profile.role === 'BOOKKEEPER';
}

/** Whether to ask the server about issuing on a Malafat firm: only for the roles that issue. */
export function mayAskOnMalafatFirm(profile: Partial<MalafatFirmProfile> & Pick<HostedProfile, 'role'>): boolean {
  return onMalafatFirm(profile) && issuingRole(profile);
}

/** The setup says Malafat manages it (read-only here). */
export const isManagedInMalafat = (setup: Pick<IssuingSetup, 'managedBy'> | null | undefined): boolean => setup?.managedBy === 'MALAFAT';

/** MUT-1883: the item is fixed in MTB3A (branding, Business details), not in Malafat. Absent `fixIn` (an older API) is Malafat's. */
export const fixedInMtb3a = (item: Pick<MissingItem, 'fixIn'>): boolean => item.fixIn === 'MTB3A';

/** A Partner's Malafat links: the server leaves `fixUrl` out for anyone else, and only `https:` pages are opened. An MTB3A item has none. */
export function fixUrlOf(item: Pick<MissingItem, 'fixUrl'> & Partial<Pick<MissingItem, 'fixIn'>>): string | null {
  if (!item.fixUrl || item.fixIn === 'MTB3A') return null;
  try {
    return new URL(item.fixUrl).protocol === 'https:' ? item.fixUrl : null;
  } catch {
    return null;
  }
}

/**
 * MUT-1883: where an MTB3A item is fixed, under the profile's settings page: Business details, or the brand editor's tab.
 * The server's own table (issuing/malafat-brand.ts MTB3A_PAGE); used when its `fixUrl` is absent (no portal origin there).
 */
const MTB3A_PAGE: Partial<Record<MissingItemName, { section: 'business' | 'brand'; tab?: 'identity' | 'documents' }>> = {
  firmName: { section: 'business' },
  address: { section: 'business' },
  taxIdentity: { section: 'business' },
  vatId: { section: 'business' },
  dealerType: { section: 'business' },
  contact: { section: 'brand', tab: 'identity' },
  footer: { section: 'brand', tab: 'documents' },
};

/** An in-app page: a path inside a profile and its search. */
export interface AppFix {
  to: string;
  search: Record<string, string>;
}

/**
 * MUT-1883: the portal page an MTB3A item opens, for every role that sees it, in this tab with the router. The server's
 * `fixUrl` names it with its portal origin, which is dropped (the page is ours wherever the portal runs); without one the
 * page is built from the item. Null for a Malafat item.
 */
export function appFixOf(item: Pick<MissingItem, 'item' | 'fixIn' | 'fixUrl'>, profileId: string): AppFix | null {
  if (!fixedInMtb3a(item)) return null;
  if (item.fixUrl) {
    try {
      const url = new URL(item.fixUrl, 'https://portal.invalid');
      if (url.pathname.startsWith('/p/')) return { to: url.pathname, search: Object.fromEntries(url.searchParams) };
    } catch {
      // A malformed link falls back to the page the item names
    }
  }
  const page = MTB3A_PAGE[item.item];
  if (!page) return null;
  return { to: profilePagePath(profileId, profileId, page.section), search: page.tab ? { tab: page.tab } : {} };
}

/** The address an in-app fix opens, for an `href`. */
export const hrefOfAppFix = (fix: AppFix): string => {
  const query = new URLSearchParams(fix.search).toString();
  return query ? `${fix.to}?${query}` : fix.to;
};

/** Whether the person has somewhere to fix the item: every MTB3A item, a Malafat item only with a Partner's link. */
export const fixable = (item: MissingItem): boolean => fixedInMtb3a(item) || fixUrlOf(item) !== null;

/** What stops issuing, in the server's order. */
export const requiredMissing = (items: readonly MissingItem[] | undefined): MissingItem[] => (items ?? []).filter((i) => i.required);

/** The first required item the person can fix from a link. */
export const firstFix = (items: readonly MissingItem[] | undefined): MissingItem | null => requiredMissing(items).find(fixable) ?? null;

/** The page Malafat sends the person back to: the profile's Invoicing (a page of this portal, as the server's `returnTo` expects). */
export const returnToSetup = (profileId: string): string | undefined => (typeof window === 'undefined' ? undefined : `${window.location.origin}${profilePagePath(profileId, profileId, 'invoicing')}`);
