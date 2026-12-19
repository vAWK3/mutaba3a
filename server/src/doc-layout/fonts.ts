import type { PdfFontFamily } from '../pdf/fonts.js';
import type { FontFamily } from '../business-brand/page-layout.js';

/**
 * MUT-2106 (ADR-700 d3): each font family as a per-language chain over the fonts `pdf/fonts.ts` registers (no new
 * files). Arabic is always Thmanyah (ADR-261 d3); numbers stay IBM Plex (the look kit puts PlexLatin first for them).
 * Every chain passes the word-for-word extraction gate.
 */
export type LayoutLanguage = 'ar' | 'he' | 'en';

export interface FontChains {
  head: readonly PdfFontFamily[];
  body: readonly PdfFontFamily[];
}

export const FAMILY_CHAINS: Readonly<Record<FontFamily, Record<LayoutLanguage, readonly PdfFontFamily[]>>> = Object.freeze({
  Sans: { he: ['Assistant', 'ThmanyahSans'], ar: ['ThmanyahSans', 'Assistant'], en: ['Assistant', 'ThmanyahSans'] },
  Serif: { he: ['FrankRuhl', 'ThmanyahSerif'], ar: ['ThmanyahSerif', 'FrankRuhl'], en: ['FrankRuhl', 'ThmanyahSerif'] },
  Plex: { he: ['PlexHebrew', 'ThmanyahSans'], ar: ['ThmanyahSans', 'PlexHebrew'], en: ['PlexLatin', 'PlexHebrew', 'ThmanyahSans'] },
});

/** The body and heading chains a layout's two families print in, for one language. */
export function chainsFor(families: { body: FontFamily; heading: FontFamily }, language: LayoutLanguage): FontChains {
  return { head: FAMILY_CHAINS[families.heading][language], body: FAMILY_CHAINS[families.body][language] };
}
