import type { Language } from './types';

/**
 * Which languages each surface offers (MUT-686, ADR-354). Hebrew is built behind `VITE_HEBREW_UI` (default off); the
 * production portal build sets it (MUT-1033, server/scripts/deploy.sh); a stored, linked or account `he` counts as absent while the flag is off.
 * The website's home speaks Arabic, Hebrew and English (MUT-2262, ADR-695); its legal pages stay Arabic and English
 * (`LEGAL_LANGUAGES`). The website's Hebrew is not behind the portal's flag.
 */
export type LandingLanguage = 'ar' | 'en' | 'he';
export const LANDING_LANGUAGES: readonly LandingLanguage[] = ['ar', 'he', 'en'];
/** The languages the legal texts and their pages are written in; a Hebrew reader gets the English text (MUT-686 D10). */
export type LegalTextLanguage = 'ar' | 'en';
export const LEGAL_LANGUAGES: readonly LegalTextLanguage[] = ['ar', 'en'];

/**
 * The flag: a build-time constant in a real build (Vite inlines it). Read through a function, not once at import, so a
 * test can switch it with `vi.stubEnv` without reloading React; the functions below also take it as a parameter.
 */
export function hebrewUiEnabled(): boolean {
  return import.meta.env.VITE_HEBREW_UI === 'true';
}
export const hebrewUi: boolean = hebrewUiEnabled();

/** The portal's languages in picker order (Arabic first, ADR-077): ar, he, en with the flag on, else ar, en. */
export function portalLanguagesFor(hebrew: boolean): readonly Language[] {
  return hebrew ? ['ar', 'he', 'en'] : ['ar', 'en'];
}
export const PORTAL_LANGUAGES: readonly Language[] = portalLanguagesFor(hebrewUi);
/** `PORTAL_LANGUAGES` as the flag stands now: what the picker and the link reader use. */
export function portalLanguages(): readonly Language[] {
  return portalLanguagesFor(hebrewUiEnabled());
}

/** A value the portal accepts as a language (stored choice, account hint, `?lang`); anything else is absent. */
export function isPortalLanguage(value: unknown, hebrew: boolean = hebrewUiEnabled()): value is Language {
  return portalLanguagesFor(hebrew).some((language) => language === value);
}

export function isLandingLanguage(value: unknown): value is LandingLanguage {
  return LANDING_LANGUAGES.some((language) => language === value);
}

/** Every language is one the website's home has (MUT-2262); the pages without Hebrew narrow it with `legalLanguageFor`. */
export function landingLanguageOf(language: Language): LandingLanguage {
  return language;
}

/** The language a legal text is written in for a page language: Hebrew reads the English text (MUT-686 D10). */
export function legalLanguageFor(language: Language): LegalTextLanguage {
  return language === 'ar' ? 'ar' : 'en';
}

/**
 * The `?lang` the website hands the portal: the page's language, with Hebrew only where the portal offers it (the
 * flag, MUT-686); a build without it hands English, as before the website had Hebrew.
 */
export function portalHandoffLanguage(language: Language, hebrew: boolean = hebrewUiEnabled()): Language {
  if (language === 'he') return hebrew ? 'he' : 'en';
  return language;
}

/** Each language in its own name and script (MUT-686 D4/D16): fixed strings, never dictionary keys, so a person who cannot read the page can still find theirs. */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = { ar: 'العربية', he: 'עברית', en: 'English' };
/** The short labels of the header switch (ux.md): Hebrew is written in full, `עב` is not a word. */
export const LANGUAGE_SHORT_NAMES: Readonly<Record<Language, string>> = { ar: 'عربي', he: 'עברית', en: 'EN' };

/** Languages written right to left. */
export function isRtlLanguage(language: Language): boolean {
  return language === 'ar' || language === 'he';
}

/**
 * Whether the browser's FIRST preferred language is Hebrew (`he`, or the legacy `iw`), matched on the primary subtag.
 * A second-choice Hebrew never counts: an Arabic browser with Hebrew behind it stays Arabic (ADR-077).
 */
export function browserPrefersHebrew(nav: Pick<Navigator, 'languages' | 'language'> | undefined = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  if (!nav) return false;
  const first = nav.languages?.[0] ?? nav.language;
  if (!first) return false;
  const primary = first.split('-')[0].toLowerCase();
  return primary === 'he' || primary === 'iw';
}

/**
 * The portal's opening language (MUT-686 D3): a link's `?lang`, a choice made in this browser, the last account's
 * locale, a Hebrew browser, then Arabic. Each source counts only if the portal offers it (flag).
 */
export function resolvePortalLanguage(
  sources: { linked?: Language | null; choice?: Language | null; account?: Language | null; browserHebrew?: boolean },
  hebrew: boolean = hebrewUiEnabled(),
): Language {
  const ok = (value: Language | null | undefined): Language | null => (value && isPortalLanguage(value, hebrew) ? value : null);
  return ok(sources.linked) ?? ok(sources.choice) ?? ok(sources.account) ?? (hebrew && sources.browserHebrew ? 'he' : 'ar');
}
