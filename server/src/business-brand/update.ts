import type { BrandLocale, BusinessBrandInput, BusinessBrandLocaleRecord, BusinessBrandRecord } from '../repositories/ports.js';
import { BRAND_LOCALES } from './defaults.js';
import type { UpdateBusinessBrandRequest } from './schemas.js';

/** MUT-1883: an empty string is no value, as the issuer routes store them. */
const blank = (v: string | null | undefined): string | null => (v?.trim() ? v.trim() : null);

/** A field left out keeps its value; null (or empty) clears it. */
const merged = (patch: string | null | undefined, current: string | null): string | null => (patch === undefined ? current : blank(patch));

function mergeLocales(current: readonly BusinessBrandLocaleRecord[], patch: UpdateBusinessBrandRequest['locales']): BusinessBrandLocaleRecord[] {
  if (!patch) return current.map((l) => ({ ...l })).sort((a, b) => a.locale.localeCompare(b.locale));
  return BRAND_LOCALES.flatMap((locale: BrandLocale) => {
    const before = current.find((l) => l.locale === locale) ?? { locale, firmName: null, address: null, tagline: null };
    const sent = patch[locale];
    if (sent === null) return [];
    const after = sent === undefined ? before : { locale, firmName: merged(sent.firmName, before.firmName), address: merged(sent.address, before.address), tagline: merged(sent.tagline, before.tagline) };
    // A language with nothing in it is no row.
    return after.firmName || after.address || after.tagline ? [after] : [];
  }).sort((a, b) => a.locale.localeCompare(b.locale));
}

/**
 * The brand PUT /v1/business-brand writes: `current` (or the defaults) with the patch over it, and the names of the
 * top-level fields that changed (for the audit row; an unchanged save changes nothing but the version).
 */
export function applyBrandPatch(current: BusinessBrandRecord, patch: UpdateBusinessBrandRequest): { brand: BusinessBrandInput; changed: string[] } {
  const brand: BusinessBrandInput = {
    organizationId: current.organizationId,
    brandColor: patch.brandColor === undefined ? current.brandColor : patch.brandColor === null ? null : patch.brandColor.toLowerCase(),
    documentLanguages: patch.documentLanguages ? [...patch.documentLanguages] : [...current.documentLanguages],
    socialLinks: {
      linkedin: merged(patch.socialLinks?.linkedin, current.socialLinks.linkedin),
      instagram: merged(patch.socialLinks?.instagram, current.socialLinks.instagram),
      facebook: merged(patch.socialLinks?.facebook, current.socialLinks.facebook),
      x: merged(patch.socialLinks?.x, current.socialLinks.x),
    },
    replyToEmail: merged(patch.replyToEmail, current.replyToEmail),
    disclaimer: merged(patch.disclaimer, current.disclaimer),
    pageLayout: { ...current.pageLayout },
    locales: mergeLocales(current.locales, patch.locales),
  };
  const fields = ['brandColor', 'documentLanguages', 'socialLinks', 'replyToEmail', 'disclaimer', 'locales'] as const;
  const before = { ...current, locales: [...current.locales].sort((a, b) => a.locale.localeCompare(b.locale)) };
  const changed = fields.filter((f) => JSON.stringify(brand[f]) !== JSON.stringify(before[f]));
  return { brand, changed };
}
