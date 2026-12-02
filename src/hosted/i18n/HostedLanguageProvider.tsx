/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { DEFAULT_LANGUAGE, I18nProvider, type Dictionary } from '../../lib/i18n/core';
import { api, setRequestLanguage } from '../api/client';
import type { Language } from '../../lib/i18n/types';
import { browserPrefersHebrew, hebrewUi, isPortalLanguage, resolvePortalLanguage } from '../../lib/i18n/languages';
import en from './en.json';
import ar from './ar.json';

/**
 * Hebrew's dictionary is written in MUT-1033 (`he.json`). Until that file lands the portal reads English for it, so the
 * shape is whole and a missing key never shows a key. Not a static import: the file may not exist yet.
 */
const heModules = import.meta.glob<Dictionary>('./he.json', { eager: true, import: 'default' });
const he: Dictionary = heModules['./he.json'] ?? en;

/**
 * The portal's language (mut-43-auth-states.md E4). It persists only an explicit
 * choice, so "this browser has a stored choice" means the person picked one here;
 * otherwise the account's locale applies after sign-in, and is remembered as a hint
 * for the next boot; with neither, a browser whose first language is Hebrew opens in
 * Hebrew (MUT-686, behind VITE_HEBREW_UI), and any other browser in Arabic (MUT-209).
 * The language (choice and hint) is the one thing the portal stores (hosted-portal.md §7.1).
 */

export const PORTAL_LANGUAGE_KEY = 'mutaba3a-portal-language';
/**
 * The last signed-in account's locale (MUT-209): a hint, never a choice. The
 * portal boots in it, so an English account doesn't open in Arabic and flip
 * once `/v1/me` answers; a choice made in this browser still beats it.
 */
export const PORTAL_ACCOUNT_LOCALE_KEY = 'mutaba3a-portal-account-locale';

const translations: Record<Language, Dictionary> = { en, ar, he };

function storedLanguage(key: string): Language | null {
  try {
    const value = localStorage.getItem(key);
    return isPortalLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

const storedChoice = () => storedLanguage(PORTAL_LANGUAGE_KEY);

function persist(key: string, language: Language) {
  try {
    localStorage.setItem(key, language);
  } catch {
    // Private mode or blocked storage: the language still applies for this visit.
  }
}

/**
 * MUT-464: the API learns a language when the portal does, before the render that keys queries on it, so a refetch
 * never goes out in the old one.
 */
function sendsLanguage(language: Language): Language {
  setRequestLanguage(language);
  return language;
}

let signedIn = false;
/** The session sets this when `/v1/me` answers or the person signs out; the picker uses it to decide on the account call. */
export function setPortalSignedIn(value: boolean): void {
  signedIn = value;
}

async function rememberOnAccount(language: Language): Promise<void> {
  if (!signedIn) return;
  try {
    await api.changeLocale(language);
    persist(PORTAL_ACCOUNT_LOCALE_KEY, language);
  } catch {
    // The account keeps its language; the device's choice still applies here
  }
}

const AdoptContext = createContext<(locale: Language) => void>(() => {});

export function HostedLanguageProvider({ children, linkedLanguage = null }: { children: ReactNode; linkedLanguage?: Language | null }) {
  // The link's `?lang` (MUT-369 D5: the landing's page language, never stored), else a choice here, else the last
  // account's locale, else a Hebrew-first browser (MUT-686 D3, read once at boot), else Arabic (MUT-209).
  // `resolvePortalLanguage` drops a `he` that arrives while the flag is off.
  const [language, setLanguageState] = useState<Language>(() =>
    sendsLanguage(
      resolvePortalLanguage({
        linked: linkedLanguage,
        choice: storedChoice(),
        account: storedLanguage(PORTAL_ACCOUNT_LOCALE_KEY),
        browserHebrew: browserPrefersHebrew(),
      }) ?? DEFAULT_LANGUAGE,
    ),
  );

  const choose = useCallback((next: Language) => {
    persist(PORTAL_LANGUAGE_KEY, next);
    setLanguageState(sendsLanguage(next));
    // MUT-686 D18 (Basel, 2026-12-02): a signed-in pick also becomes the account's language, so emails and pushes
    // follow it. Signed out there is no account; a failed call leaves the device's choice standing.
    void rememberOnAccount(next);
  }, []);

  const adoptAccountLocale = useCallback((locale: Language) => {
    // The flag is off: an account's `he` counts as absent
    if (!isPortalLanguage(locale)) return;
    persist(PORTAL_ACCOUNT_LOCALE_KEY, locale);
    if (storedChoice() === null) setLanguageState(sendsLanguage(locale));
  }, []);

  return (
    <AdoptContext.Provider value={adoptAccountLocale}>
      <I18nProvider translations={translations} language={language} setLanguage={choose}>
        {children}
      </I18nProvider>
    </AdoptContext.Provider>
  );
}

/** Apply the signed-in account's locale unless this browser already has a chosen language. */
export function useAdoptAccountLocale(): (locale: Language) => void {
  return useContext(AdoptContext);
}
