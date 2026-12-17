import type { BusinessBrand, HostedProfile, IssuingSetup } from '../../api/client';
import { fixedInMtb3a, onMalafatFirm, requiredMissing } from '../../data/malafatFirm';

/**
 * MUT-1883 (ADR-542, layout B): the business's Branding page, one record edited in MTB3A for every business profile
 * (Malafat reads it). Malafat's tabs: Identity · Documents · Mail · Invoicing. Pure, so every rule is a unit test.
 */
export const BRAND_TABS = ['identity', 'documents', 'mail', 'invoicing'] as const;
export type BrandTab = (typeof BRAND_TABS)[number];
export const isBrandTab = (value: unknown): value is BrandTab => typeof value === 'string' && (BRAND_TABS as readonly string[]).includes(value);

/** The page's `?tab=`: a known tab survives, anything else is dropped (the page opens on Identity). */
export function parseBrandTabSearch(raw: Record<string, unknown>): { tab?: BrandTab } {
  return isBrandTab(raw.tab) ? { tab: raw.tab } : {};
}

export type BrandLanguage = BusinessBrand['documentLanguages'][number];
export const BRAND_LANGUAGES: readonly BrandLanguage[] = ['ar', 'he', 'en'];

type RecommendedItem = NonNullable<BusinessBrand['tiers']['next']>;

/** The tab each recommended item is set on, and the words that name it (existing labels where they exist). */
const NEXT_OF: Readonly<Record<RecommendedItem, { tab: BrandTab; label: string }>> = {
  logo: { tab: 'identity', label: 'hosted.malafat.item.logo' },
  brandColor: { tab: 'identity', label: 'hosted.branding.brandColor' },
  languages: { tab: 'identity', label: 'hosted.branding.languages' },
  signature: { tab: 'documents', label: 'hosted.malafat.item.signature' },
  stamp: { tab: 'documents', label: 'hosted.malafat.item.stamp' },
  letterhead: { tab: 'documents', label: 'hosted.invoicing.defaults.style' },
};

/** The one suggestion above the tabs (tier 2, in the server's order), or null. */
export function nextSuggestion(tiers: BusinessBrand['tiers']): { item: RecommendedItem; tab: BrandTab; label: string } | null {
  return tiers.next ? { item: tiers.next, ...NEXT_OF[tiers.next] } : null;
}

/**
 * Which tabs carry the missing dot: an essential (tier 1: name, type, number, address, a phone or an email) is Identity's;
 * Invoicing's is what the setup still lacks to issue that is not the business's own (the numbering answer, Malafat's items).
 */
export function tabsMissing(brand: Pick<BusinessBrand, 'tiers'>, setup: Pick<IssuingSetup, 'missing' | 'missingItems'> | undefined): ReadonlySet<BrandTab> {
  const tabs = new Set<BrandTab>();
  if (brand.tiers.essential.length > 0) tabs.add('identity');
  if (setup && (setup.missing.includes('NUMBERING') || requiredMissing(setup.missingItems).some((item) => !fixedInMtb3a(item)))) tabs.add('invoicing');
  return tabs;
}

/** Who edits the branding: the profile's owners, which on a Malafat firm are its Partners; a Bookkeeper reads it. */
export function brandEditable(profile: Pick<HostedProfile, 'owned' | 'role' | 'managedInMalafat' | 'writerOfRecord'>): boolean {
  if (onMalafatFirm(profile)) return profile.role === 'OWNER';
  return profile.owned === true;
}

/** `#rrggbb`, the only colour the server takes: six hex digits, with or without `#`, any case, read lower case. Null when it isn't one. */
export function normalizeHex(value: string): string | null {
  const bare = value.trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(bare) ? `#${bare.toLowerCase()}` : null;
}

/** A social link as the server takes it (https only): a bare `linkedin.com/in/x` gains `https://`. Null when it can't be one. */
export function normalizeHttps(value: string): string | null {
  const typed = value.trim();
  if (!typed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === 'https:' && url.hostname.includes('.') ? url.toString() : null;
  } catch {
    return null;
  }
}

/** The fields of `after` that differ from `before` (blank counts as none), for the save body and the `brand_saved` count. */
export function changedFields<T extends Record<string, string>>(before: T, after: T): Array<keyof T> {
  return (Object.keys(after) as Array<keyof T>).filter((key) => (before[key] ?? '').trim() !== (after[key] ?? '').trim());
}

/** A blank field is sent as null (the server clears it). */
export const orNull = (value: string): string | null => value.trim() || null;
