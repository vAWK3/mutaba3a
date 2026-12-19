import type { BrandLocale, BrandPageLayout, BrandSocialLinks, BusinessBrandRecord } from '../repositories/ports.js';

/**
 * MUT-1883 (ADR-542, D3): the business profile's brand before its first save. The page layout is Malafat's own default
 * (A4, margins 2.5 / 2.5 / 2.0 / 2.0 cm, Noto Sans, 11 pt, line height 1.6, STANDARD headings): stored and returned so
 * Malafat reads one profile. MTB3A prints its own layout until an owner saves one (`pageLayoutCustomised`, MUT-2298).
 */
export const DEFAULT_PAGE_LAYOUT: Readonly<BrandPageLayout> = Object.freeze({
  pageSize: 'A4',
  marginTop: 2.5,
  marginBottom: 2.5,
  marginLeft: 2.0,
  marginRight: 2.0,
  bodyFont: 'Noto Sans',
  headingFont: 'Noto Sans',
  baseFontSize: 11,
  lineHeight: 1.6,
  headingScale: 'STANDARD',
});

export const NO_SOCIAL_LINKS: Readonly<BrandSocialLinks> = Object.freeze({ linkedin: null, instagram: null, facebook: null, x: null });

export const BRAND_LOCALES: readonly BrandLocale[] = ['ar', 'he', 'en'];

const isBrandLocale = (v: string | null | undefined): v is BrandLocale => (BRAND_LOCALES as readonly string[]).includes(v ?? '');

/** The brand a profile without a row reads: its documents' default language (else Arabic, ADR-077), and no extras. */
export function defaultBusinessBrand(organizationId: string, defaultLanguage: string | null): BusinessBrandRecord {
  return {
    organizationId,
    brandColor: null,
    documentLanguages: [isBrandLocale(defaultLanguage) ? defaultLanguage : 'ar'],
    socialLinks: { ...NO_SOCIAL_LINKS },
    replyToEmail: null,
    disclaimer: null,
    pageLayout: { ...DEFAULT_PAGE_LAYOUT },
    pageLayoutCustomised: false,
    locales: [],
    version: 0,
    updatedAt: null,
  };
}

/** A stored page layout over the defaults, so a row written before a key existed reads whole. */
export function pageLayoutOf(stored: unknown): BrandPageLayout {
  return { ...DEFAULT_PAGE_LAYOUT, ...(stored && typeof stored === 'object' ? (stored as Partial<BrandPageLayout>) : {}) };
}

export function socialLinksOf(stored: unknown): BrandSocialLinks {
  return { ...NO_SOCIAL_LINKS, ...(stored && typeof stored === 'object' ? (stored as Partial<BrandSocialLinks>) : {}) };
}
