/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import type { Language, Direction, LanguageContextValue } from './types';
import { isRtlLanguage } from './languages';

/**
 * The i18n machinery without any translation files (MUT-43). The app's
 * `LanguageProvider` (context.tsx) and the hosted portal's provider both render
 * `I18nProvider` with their own dictionaries, so shared components that call
 * `useT()` work in both, and the portal bundle never carries the app's strings.
 */

export type TranslationVars = Record<string, string | number>;
export type Dictionary = Record<string, unknown>;

/** A translate function that can also say whether a key exists (used by `tp`). */
export interface Translator {
  (key: string, vars?: TranslationVars): string;
  has(key: string): boolean;
}

function lookup(dict: Dictionary, key: string): unknown {
  let value: unknown = dict;
  for (const part of key.split('.')) {
    if (value && typeof value === 'object' && part in value) {
      value = (value as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return value;
}

function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return Object.entries(vars).reduce(
    (str, [name, value]) => str.replace(new RegExp(`\\{${name}\\}`, 'g'), String(value)),
    template,
  );
}

/** Nested-key lookup with `{var}` interpolation; a missing or non-string key returns the key itself, with a warning. */
export function createTranslator(dict: Dictionary, language: Language): Translator {
  const translate = (key: string, vars?: TranslationVars): string => {
    const value = lookup(dict, key);
    if (value === undefined) {
      console.warn(`Translation missing: ${key} (${language})`);
      return key;
    }
    if (typeof value !== 'string') {
      console.warn(`Translation not a string: ${key} (${language})`);
      return key;
    }
    return interpolate(value, vars);
  };
  return Object.assign(translate, { has: (key: string) => typeof lookup(dict, key) === 'string' });
}

/**
 * MUT-2035 (ADR-567): a translator that reads `overlay` first and the base translator for everything else. The overlay
 * holds the same key paths as the dictionary, only for the strings that read differently in one context (a business
 * profile's state words); a key missing from it reads exactly as before.
 */
export function overlayTranslator(base: Translator, overlay: Dictionary): Translator {
  const translate = (key: string, vars?: TranslationVars): string => {
    const value = lookup(overlay, key);
    return typeof value === 'string' ? interpolate(value, vars) : base(key, vars);
  };
  return Object.assign(translate, { has: base.has });
}

export function getDirection(lang: Language): Direction {
  return isRtlLanguage(lang) ? 'rtl' : 'ltr';
}

/**
 * MUT-587: Arabic names months the Levantine way (كانون الثاني, not يناير) with Latin digits, like every amount.
 * Numbers, sizes, relative times and country names read the same as under plain `ar`; only month names change.
 * The server's copy is `server/src/dates.ts` ARABIC_LOCALE.
 */
export const ARABIC_LOCALE = 'ar-PS-u-nu-latn';

/** MUT-686 (D6): Hebrew formats as he-IL, which uses Western digits and puts the week's first day on Sunday. */
export const HEBREW_LOCALE = 'he-IL';

/**
 * The locale string for Intl APIs, one rule for every language: ar is `ar-PS-u-nu-latn` with Levantine months, he is
 * `he-IL`, en is `en-US`. Never append `-u-nu-…` to it: the Arabic tag already carries one, and a second throws.
 */
export function intlLocaleFor(lang: Language): string {
  if (lang === 'ar') return ARABIC_LOCALE;
  return lang === 'he' ? HEBREW_LOCALE : 'en-US';
}

/** The same function under its older name, which most call sites use. */
export const getLocale = intlLocaleFor;

/**
 * The language every surface opens in until a person chooses one (MUT-202, MUT-209,
 * ADR-077): the marketing site, the web app and the hosted portal.
 */
export const DEFAULT_LANGUAGE: Language = 'ar';

/** Browser language, reduced to Arabic or English. No surface uses it since MUT-209; kept for a provider without a default. */
export function detectSystemLanguage(): 'ar' | 'en' {
  const browserLang = navigator.language.split('-')[0].toLowerCase();
  return browserLang === 'ar' ? 'ar' : 'en';
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

interface I18nProviderProps {
  /** A language without a dictionary here reads the English one (the website's Hebrew holds the home's strings, MUT-2262). */
  translations: Partial<Record<Language, Dictionary>>;
  language: Language;
  setLanguage: (lang: Language) => void;
  children: ReactNode;
}

/**
 * Controlled provider: the owner keeps the language state and decides what to
 * persist; this provides `t`, the direction, and keeps `<html lang dir>` in step.
 */
export function I18nProvider({ translations, language, setLanguage, children }: I18nProviderProps) {
  const direction = getDirection(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = direction;
  }, [language, direction]);

  const value = useMemo<LanguageContextValue>(
    () => ({ language, direction, setLanguage, t: createTranslator(translations[language] ?? translations.en ?? {}, language) }),
    [translations, language, direction, setLanguage],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/**
 * MUT-2035: the same language context with `overlays[language]` laid over its strings, for the subtree. `active` false
 * (or no overlay for the language) renders the children as they are.
 */
export function I18nOverlay({ overlays, active = true, children }: { overlays: Partial<Record<Language, Dictionary>>; active?: boolean; children: ReactNode }) {
  const parent = useLanguage();
  const overlay = overlays[parent.language];
  const value = useMemo<LanguageContextValue>(() => (active && overlay ? { ...parent, t: overlayTranslator(parent.t as Translator, overlay) } : parent), [parent, overlay, active]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/** The full language context: `{ language, direction, setLanguage, t }`. */
export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}

/** Just the translation function. */
export function useT(): (key: string, vars?: TranslationVars) => string {
  return useLanguage().t;
}

/**
 * `t` when a language provider is mounted, else `null`. For shared chrome that
 * renders on every surface and must never be the thing that throws (BrandLoader,
 * MUT-206): page tests that mock the app's `lib/i18n` module mount no provider
 * of this core. Everything else uses `useT`.
 */
export function useOptionalT(): ((key: string, vars?: TranslationVars) => string) | null {
  return useContext(LanguageContext)?.t ?? null;
}

/** Just the direction. */
export function useDirection(): Direction {
  return useLanguage().direction;
}

/**
 * The direction when a language provider is mounted, else the document's `dir` (which the provider keeps in step). For
 * shared art that must never be the thing that throws (`Scene`, 2026-11-27), like `useOptionalT`.
 */
export function useOptionalDirection(): Direction {
  const direction = useContext(LanguageContext)?.direction;
  if (direction) return direction;
  return typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
}
