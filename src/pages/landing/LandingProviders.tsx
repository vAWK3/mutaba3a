import { useEffect, useRef, type ReactNode } from 'react';
import { DEFAULT_LANGUAGE, LanguageProvider, useLanguage, type Language } from '../../lib/i18n';
import { ThemeProvider } from '../../lib/theme';
import { localizedPath, type SiteLanguage } from './seo/languages';

/**
 * The marketing site opens in Arabic whatever the system language (MUT-202,
 * ADR-077), like every other surface since MUT-209. It is a default, not a stored preference: the web app shares the
 * language key, and a visit here must not switch the app's language.
 */
export const LANDING_DEFAULT_LANGUAGE: Language = DEFAULT_LANGUAGE;

/** A site language the landing's dictionaries hold; Hebrew pages are help pages (MUT-692), never landing ones. */
function landingLanguage(language: SiteLanguage): Language {
  return language === 'en' || language === 'ar' ? language : LANDING_DEFAULT_LANGUAGE;
}

/** Where the page is, for keeping its URL in step with the language (MUT-691 D2). */
export interface LandingPathContext {
  /** The page path in the root language (`/privacy`). */
  path: string;
  language: SiteLanguage;
}

/**
 * The address follows a language switch: on /en/privacy, switching to Arabic shows /privacy, so a reload or a
 * shared link opens the language the person sees. Replaces the entry; never adds one.
 */
function UrlFollowsLanguage({ page }: { page: LandingPathContext }) {
  const { language } = useLanguage();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (language === landingLanguage(page.language)) return;
    }
    const { pathname, search, hash } = window.location;
    const next = localizedPath(page.path, language);
    if (next !== pathname) window.history.replaceState(window.history.state, '', `${next}${search}${hash}`);
  }, [language, page.path, page.language]);
  return null;
}

/**
 * Everything the web build's marketing pages (`/`, `/download`, `/privacy`,
 * `/hosted`) get from `src/main.tsx`: theme and language (Arabic unless the
 * visitor chose otherwise), nothing of the app's. They mount outside the
 * router and `QueryClientProvider`, and never open the database, so nothing
 * they render may use React Query, router hooks or the repositories (the
 * app's `TopBar` uses all three). Tests render these pages through this
 * wrapper, so they see exactly what production sees.
 *
 * `page` (MUT-691 D2): the page's URL names its language (Arabic at the root, English under /en/), which wins
 * over a stored choice and is not stored. Without it (tests, old callers): the stored choice or Arabic, as before.
 */
export function LandingProviders({ children, page }: { children: ReactNode; page?: LandingPathContext }) {
  return (
    <ThemeProvider>
      <LanguageProvider defaultLanguage={LANDING_DEFAULT_LANGUAGE} pathLanguage={page ? landingLanguage(page.language) : undefined}>
        {page ? <UrlFollowsLanguage page={page} /> : null}
        {children}
      </LanguageProvider>
    </ThemeProvider>
  );
}
