import type { HostedProfile } from '../api/client';

/**
 * MUT-2031 (ADR-644): the portal's one definition of a business profile, the twin of the server's `isBusinessProfile`
 * (`personal-profile.ts`) and the phone's `isBusinessBooks`. A profile typed Business, or a firm Malafat syncs: that firm has
 * no owner, and the type column is tied to the owner (CHECK), so its type is null while the server still says `business: true`.
 * Read this, never `type === 'BUSINESS'` alone (a Malafat firm would read as personal). A Personal profile keeps its own
 * words and rules: no document requirement, no `backing`, no VAT mode.
 */
export const isBusinessProfile = (profile: Pick<HostedProfile, 'type' | 'business'> | null | undefined): boolean =>
  profile?.type === 'BUSINESS' || (profile?.type == null && profile?.business === true);
