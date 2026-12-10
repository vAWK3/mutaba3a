import type { Guide, GuideSurface, LocalizedText } from './types';
import type { HelpFeature } from './features';

/**
 * MUT-1243: which guides the Help drawer lists for a feature, and the search over every guide. Pure and shared (the
 * phone's sheet reads the same `features` from the bundle, MUT-1387), so each rule is a unit test.
 */

/** What a person's account can use: the issuing guides show only where invoicing is on (as the empty page's row does). */
export interface HelpGates {
  invoicing: boolean;
}

/** Guides about issuing documents: hidden where invoicing is off. */
export const INVOICING_GUIDE_IDS: readonly string[] = ['issue-first-invoice', 'invoices-issued-elsewhere', 'tax-authority'];

const visible = (guide: Guide, surface: GuideSurface, gates: HelpGates) => guide.surfaces.includes(surface) && (gates.invoicing || !INVOICING_GUIDE_IDS.includes(guide.id));

const byTitle = (language: keyof LocalizedText) => (a: Guide, b: Guide) => lineOf(a.title, language).localeCompare(lineOf(b.title, language), language);

/** A guide's line in a language; Hebrew (and anything missing) falls back to English. */
export const lineOf = (text: LocalizedText, language: string): string => (language === 'ar' ? text.ar : language === 'he' ? (text.he ?? text.en) : text.en);

/** The guides that explain `feature` on `surface`, in the order of their files' ids. */
export function topicsFor(guides: readonly Guide[], feature: HelpFeature, surface: GuideSurface, gates: HelpGates): Guide[] {
  return guides.filter((guide) => visible(guide, surface, gates) && (guide.features ?? []).includes(feature)).sort((a, b) => a.id.localeCompare(b.id));
}

const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟـ]/g;
const HEBREW_POINTS = /[֑-ׇ]/g;
const FINAL_FORMS: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };

/** Lower-case, strip Arabic and Hebrew marks and fold alef/hamza, taa marbuta, alef maqsura and Hebrew final letters, so a typed word finds its spelling variants. */
export function normaliseForSearch(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(ARABIC_MARKS, '')
    .replace(HEBREW_POINTS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ךםןףץ]/g, (letter) => FINAL_FORMS[letter] ?? letter)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every portal guide whose title or lead (in `language`, Hebrew falling back to English) holds every word typed. An empty query is no search. */
export function searchGuides(guides: readonly Guide[], query: string, language: string, surface: GuideSurface, gates: HelpGates): Guide[] {
  const words = normaliseForSearch(query).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  return guides
    .filter((guide) => {
      if (!visible(guide, surface, gates)) return false;
      const haystack = normaliseForSearch(`${lineOf(guide.title, language)} ${lineOf(guide.lead, language)}`);
      return words.every((word) => haystack.includes(word));
    })
    .sort(byTitle(language === 'ar' || language === 'he' ? language : 'en'));
}

/** `help_search_used` reports how many results, never the words. */
export type ResultsBucket = 'none' | 'one' | 'few' | 'many';
export const resultsBucket = (count: number): ResultsBucket => (count === 0 ? 'none' : count === 1 ? 'one' : count <= 5 ? 'few' : 'many');
