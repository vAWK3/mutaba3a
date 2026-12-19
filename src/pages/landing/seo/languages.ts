/**
 * MUT-691 (D2): the website's languages by URL. Arabic lives at the root and is x-default; every other
 * language is a path prefix (`/en/…`, later `/he/…`). The language in the path wins over a stored choice
 * and is never stored, the rule `?lang` already follows on the legal pages (MUT-356).
 *
 * Pure and dependency-free (type imports only), so the prerender script and `node --test` load it as is.
 */

/** Every language a website page may be written in. A page lists its own (MUT-691 addendum 1). */
export const SITE_LANGUAGES = ['ar', 'en', 'he'] as const;
export type SiteLanguage = (typeof SITE_LANGUAGES)[number];

/** The legal pages (privacy, terms, partner terms): Arabic and English only; there is no /he/privacy (MUT-686 D10, ADR-695). */
export const LEGAL_LANGUAGES = ['ar', 'en'] as const satisfies readonly SiteLanguage[];

/** The help centre (MUT-692), the tools, features and blog pages, and the home (MUT-2262, ADR-695): all three. Each page lists its own subset. */
export const HELP_LANGUAGES = ['ar', 'en', 'he'] as const satisfies readonly SiteLanguage[];

/** The root's language and hreflang x-default. */
export const ROOT_LANGUAGE: SiteLanguage = 'ar';

export function isSiteLanguage(value: unknown): value is SiteLanguage {
  return typeof value === 'string' && (SITE_LANGUAGES as readonly string[]).includes(value);
}

export function directionOf(language: SiteLanguage): 'rtl' | 'ltr' {
  return language === 'en' ? 'ltr' : 'rtl';
}

/** Open Graph locale per language. */
export const OG_LOCALE: Readonly<Record<SiteLanguage, string>> = { ar: 'ar_AR', en: 'en_US', he: 'he_IL' };

/**
 * `path` (a page path, `/` or `/privacy`) as `language`'s URL: the root language unprefixed, others under
 * `/<language>`; the prefixed home keeps its trailing slash (`/en/`), the one form the prerender writes.
 */
export function localizedPath(path: string, language: SiteLanguage): string {
  if (!path.startsWith('/')) throw new Error(`page path must start with "/": ${path}`);
  if (language === ROOT_LANGUAGE) return path;
  return path === '/' ? `/${language}/` : `/${language}${path}`;
}

/**
 * Splits a pathname into its language prefix and the page path: `/en/privacy` → en + `/privacy`,
 * `/en` and `/en/` → en + `/`, `/privacy` → ar + `/privacy`. A prefix of the root language
 * (`/ar/…`) is not one of ours, so it stays part of the path (and matches no page).
 */
export function splitLanguage(pathname: string): { language: SiteLanguage; path: string } {
  const match = /^\/([a-z]{2})(?=\/|$)(.*)$/.exec(pathname);
  const prefix = match?.[1];
  if (match && prefix !== ROOT_LANGUAGE && isSiteLanguage(prefix)) {
    const rest = match[2] ?? '';
    return { language: prefix, path: rest === '' ? '/' : rest };
  }
  return { language: ROOT_LANGUAGE, path: pathname };
}
