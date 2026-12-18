import type { SavedItemNames } from '../repositories/ports.js';
import { vendorNameKey } from '../vendors/keys.js';

/**
 * MUT-2007 (epic MUT-2005): the keys a saved item is found and de-duplicated by. Names are normalised like a supplier's
 * (Arabic alef forms, taa marbuta, diacritics and tatweel folded; punctuation and case dropped).
 */
export const SAVED_ITEM_LANGUAGES = ['ar', 'en', 'he'] as const;
export type SavedItemLanguage = (typeof SAVED_ITEM_LANGUAGES)[number];

export const SAVED_ITEM_NAME_MAX = 200;

/** A search term as the stored search text is written: normalised, so «فاتوره» finds «فاتورة». */
export function savedItemSearchTerm(raw: string): string {
  return vendorNameKey(raw) || raw.normalize('NFKC').toLowerCase().trim();
}

/** The keys of every name given (empty ones dropped, repeats once). */
export function nameKeysOf(names: SavedItemNames): string[] {
  const keys = SAVED_ITEM_LANGUAGES.flatMap((l) => (names[l] ? [savedItemSearchTerm(names[l]!)] : [])).filter((k) => k !== '');
  return [...new Set(keys)];
}

/** What a search reads: every normalised name and the unit, one per line. */
export function searchTextOf(names: SavedItemNames, unit: string | null): string {
  return [...nameKeysOf(names), ...(unit ? [savedItemSearchTerm(unit)] : [])].join('\n');
}

/** The name a line shows in the document's language, else any name the item has (ar, then en, then he). */
export function nameInLanguage(names: SavedItemNames, language: string): string {
  const own = (SAVED_ITEM_LANGUAGES as readonly string[]).includes(language) ? names[language as SavedItemLanguage] : undefined;
  return own ?? names.ar ?? names.en ?? names.he ?? '';
}
