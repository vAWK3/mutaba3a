import { useEffect, useRef, type ReactNode } from 'react';
import { DEFAULT_LANGUAGE, LANDING_LANGUAGES, LEGAL_LANGUAGES, LanguageProvider, landingLanguageOf, useLanguage, type LandingLanguage } from '../../lib/i18n';
import { ThemeProvider } from '../../lib/theme';
import { ROOT_LANGUAGE, localizedPath, type SiteLanguage } from './seo/languages';

/**
 * The marketing site opens in Arabic whatever the system language (MUT-202,
 * ADR-077), like every other surface since MUT-209. It is a default, not a stored preference: the web app shares the
 * language key, and a visit here must not switch the app's language.
 */
export const LANDING_DEFAULT_LANGUAGE: LandingLanguage = landingLanguageOf(DEFAULT_LANGUAGE);

/** A site language the landing's dictionaries hold: all three since MUT-2262 (Hebrew is the home's, ADR-695). */
function landingLanguage(language: SiteLanguage): LandingLanguage {
  return language;
}

/** The languages a page is written in: the home has Hebrew, the legal pages do not (ADR-695). */
function languagesOf(page: LandingPathContext | undefined): readonly LandingLanguage[] | undefined {
  if (!page) return undefined;
  return page.path === '/' ? LANDING_LANGUAGES : LEGAL_LANGUAGES;
}

/** Where the page is, for keeping its URL in step with the language (MUT-691 D2). */
export interface LandingPathContext {
  /** The page path in the root language (`/privacy`). */
  path: string;
  language: SiteLanguage;
}

/**
 * The address follows the language on screen: on /en/privacy, switching to Arabic shows /privacy, and a
 * visitor who chose English opening /privacy sees /en/privacy. A reload or a shared link then opens the
 * language the person sees. Replaces the entry; never adds one.
 */
function UrlFollowsLanguage({ path }: { path: string }) {
  const { language } = useLanguage();
  const arrived = useRef(false);
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    const next = localizedPath(path, language);
    const firstVisit = !arrived.current;
    arrived.current = true;
    if (next === pathname) return;
    window.history.replaceState(window.history.state, '', `${next}${search}${hash}`);
    // MUT-1218: moving the address on arrival drops the browser's own jump to `#get-it`; a later switch never jumps
    if (firstVisit && hash) scrollToSectionWhenShown(hash);
  }, [language, path]);
  return null;
}

/** How long a section named in the address may take to appear (a page that waits for its chunk) before we give up. */
const SECTION_WAIT_MS = 5000;

/** Scrolls to the hash's section now, or as soon as it is in the page. Stops by itself once done or after the wait. */
function scrollToSectionWhenShown(hash: string) {
  const id = decodeURIComponent(hash.slice(1));
  const land = () => {
    const section = document.getElementById(id);
    section?.scrollIntoView();
    return section !== null;
  };
  if (land()) return;
  const observer = new MutationObserver(() => {
    if (land()) stop();
  });
  const timer = window.setTimeout(() => stop(), SECTION_WAIT_MS);
  function stop() {
    observer.disconnect();
    window.clearTimeout(timer);
  }
  observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * The language a URL imposes: a prefix (`/en/…`) wins over a stored choice and is not stored. The root
 * (Arabic, x-default) imposes nothing, so a returning visitor keeps their choice there (MUT-202) and the
 * address moves to their language's page; a crawler, with nothing stored, gets Arabic.
 */
function prefixLanguage(page: LandingPathContext | undefined): LandingLanguage | undefined {
  return page && page.language !== ROOT_LANGUAGE ? landingLanguage(page.language) : undefined;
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
 * `page` (MUT-691 D2): where the URL says the page is. An `/en/` page opens in English whatever is stored, and
 * stores nothing; the root opens as before (the stored choice or Arabic). The address follows the language.
 */
export function LandingProviders({ children, page }: { children: ReactNode; page?: LandingPathContext }) {
  return (
    <ThemeProvider>
      <LanguageProvider defaultLanguage={LANDING_DEFAULT_LANGUAGE} languages={languagesOf(page)} pathLanguage={prefixLanguage(page)}>
        {page ? <UrlFollowsLanguage path={page.path} /> : null}
        {children}
      </LanguageProvider>
    </ThemeProvider>
  );
}
