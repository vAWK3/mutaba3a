/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState, useCallback, useMemo, type ReactNode } from 'react';
import type { Language } from './types';
import { isLandingLanguage, landingLanguageOf, type LandingLanguage } from './languages';
import { I18nProvider, createTranslator, detectSystemLanguage, useT, type Dictionary, type TranslationVars } from './core';
import enTranslations from './translations/en';
import arTranslations from './translations/ar';
import heTranslations from './translations/he';

export { useLanguage, useT, useDirection, getLocale, DEFAULT_LANGUAGE } from './core';

/**
 * The website's dictionaries (MUT-2262, ADR-695). Hebrew holds the home's strings only (the legal texts have none), so
 * a key it lacks reads as the key, with the console warning; no page that renders in Hebrew uses a key it lacks.
 */
const translations: Record<LandingLanguage, Dictionary> = {
  en: enTranslations,
  ar: arTranslations,
  he: heTranslations,
};

/** The language last used, shared by the landing and the app; written only when a person chooses (MUT-209). */
export const LANGUAGE_STORAGE_KEY = 'mutaba3a-language';
/**
 * Set only when a person picks a language (the switch, Settings), never by detection (MUT-202). A surface
 * with its own default trusts the stored language only alongside this mark: before it existed, the
 * landing and the app stored whatever they detected, so a stored value alone is not a choice.
 */
export const LANGUAGE_CHOSEN_KEY = 'mutaba3a-language-chosen';

/** Storage can throw (blocked cookies, some private modes); the language must still render. */
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice holds for this visit only
  }
}

interface InitialLanguage {
  language: LandingLanguage;
  /** Whether the language is stored on mount: always without a default (the app), only a real choice with one. */
  chosen: boolean;
}

function initialLanguage(defaultLanguage: LandingLanguage | undefined, pathLanguage: LandingLanguage | undefined, offered?: readonly LandingLanguage[]): InitialLanguage {
  // MUT-691 (D2): a URL that names its language wins over a stored choice and is never stored
  if (pathLanguage !== undefined) return { language: pathLanguage, chosen: false };
  if (typeof window === 'undefined') return { language: defaultLanguage ?? 'en', chosen: false };
  const value = readStorage(LANGUAGE_STORAGE_KEY);
  const stored = isLandingLanguage(value) && (offered === undefined || offered.includes(value)) ? value : null;
  if (defaultLanguage === undefined) return { language: stored ?? detectSystemLanguage(), chosen: true };
  const madeByAPerson = stored !== null && readStorage(LANGUAGE_CHOSEN_KEY) !== null;
  return madeByAPerson ? { language: stored, chosen: true } : { language: defaultLanguage, chosen: false };
}

/** The language a `LanguageProvider` opens in on this device; the website hydrates only when it is the prerendered one (MUT-1043). */
export function startingLanguage(defaultLanguage: LandingLanguage | undefined, pathLanguage: LandingLanguage | undefined, offered?: readonly LandingLanguage[]): LandingLanguage {
  return initialLanguage(defaultLanguage, pathLanguage, offered).language;
}

// Provider Props
interface LanguageProviderProps {
  children: ReactNode;
  /**
   * The language to open in unless a person chose one, instead of the
   * system's (MUT-202: the marketing site opens in Arabic). It is a default,
   * not a preference: nothing is stored until someone chooses, so it never
   * changes the language of another surface that shares the key (the web
   * app), and a language some surface stored by detection does not beat it.
   */
  defaultLanguage?: LandingLanguage;
  /** The languages this page is written in (default: all). A stored choice outside them is not used: Hebrew on /privacy opens the default (MUT-2262). */
  languages?: readonly LandingLanguage[];
  /**
   * The language the page's URL names (the website's `/en/…`, MUT-691 D2). It wins over a stored choice
   * and is not stored; a person's switch afterwards is stored as usual.
   */
  pathLanguage?: LandingLanguage;
}

/**
 * LanguageProvider - Provides language context to the entire app
 *
 * Features:
 * - Opens in `defaultLanguage` (every surface passes Arabic since MUT-209); without one, the system language
 * - Persists language choice to localStorage (a defaultLanguage only once someone chooses)
 * - Updates <html> lang and dir attributes (via I18nProvider)
 * - Provides t() function for translations with interpolation
 */
export function LanguageProvider({ children, defaultLanguage, languages, pathLanguage }: LanguageProviderProps) {
  const [initial] = useState(() => initialLanguage(defaultLanguage, pathLanguage, languages));
  const [language, setLanguageState] = useState<LandingLanguage>(initial.language);
  const [chosen, setChosen] = useState(initial.chosen);

  useEffect(() => {
    if (chosen) writeStorage(LANGUAGE_STORAGE_KEY, language);
  }, [language, chosen]);

  const setLanguage = useCallback((lang: Language) => {
    writeStorage(LANGUAGE_CHOSEN_KEY, '1');
    setChosen(true);
    setLanguageState(landingLanguageOf(lang));
  }, []);

  return (
    <I18nProvider translations={translations} language={language} setLanguage={setLanguage}>
      {children}
    </I18nProvider>
  );
}

/**
 * `t` for a text that names its own language (a /terms or /privacy `?lang` link, MUT-356):
 * that language's strings, or the page's `t` when it names none. Reads the dictionaries
 * only, so the page's language and the stored choice stay as they are.
 */
export function useTIn(language: Language | null): (key: string, vars?: TranslationVars) => string {
  const pageT = useT();
  const linkedT = useMemo(() => (language ? createTranslator(translations[landingLanguageOf(language)], landingLanguageOf(language)) : null), [language]);
  return linkedT ?? pageT;
}
