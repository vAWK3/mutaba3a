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

/** A Partner's links: the server leaves `fixUrl` out for anyone else, and only `https:` pages are opened. */
export function fixUrlOf(item: Pick<MissingItem, 'fixUrl'>): string | null {
  if (!item.fixUrl) return null;
  try {
    return new URL(item.fixUrl).protocol === 'https:' ? item.fixUrl : null;
  } catch {
    return null;
  }
}

/** What stops issuing, in the server's order. */
export const requiredMissing = (items: readonly MissingItem[] | undefined): MissingItem[] => (items ?? []).filter((i) => i.required);

/** The first required item a Partner can fix from a link. */
export const firstFix = (items: readonly MissingItem[] | undefined): MissingItem | null => requiredMissing(items).find((i) => fixUrlOf(i) !== null) ?? null;

/** The page Malafat sends the person back to: the profile's Invoicing (a page of this portal, as the server's `returnTo` expects). */
export const returnToSetup = (profileId: string): string | undefined => (typeof window === 'undefined' ? undefined : `${window.location.origin}${profilePagePath(profileId, profileId, 'invoicing')}`);
