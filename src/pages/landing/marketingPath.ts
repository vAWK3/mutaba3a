import { HOSTED_OFFER_FILE, HOSTED_OFFER_URL } from '../../content/download-config';
import { splitLanguage, type SiteLanguage } from './seo/languages';
import { TEMPLATE_LANGUAGES, templateOf, type PageTemplate } from './seo/pages';

/** The page copy's own addresses (with and without .html), which must show the offer, not the app. */
const HOSTED_OFFER_ALIASES = new Set([`/${HOSTED_OFFER_FILE}`, `/${HOSTED_OFFER_FILE.replace(/\.html$/, '')}`]);

/**
 * The path `src/main.tsx` matches the marketing pages (`/`, `/download`,
 * `/privacy`, `/terms`, `/hosted`) against: one trailing slash dropped, so a link that
 * gained one from a shortener or a paste still opens its page, and the
 * /hosted page copy's own file address reads as /hosted (MUT-186).
 */
export function marketingPath(pathname: string): string {
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return HOSTED_OFFER_ALIASES.has(path) ? HOSTED_OFFER_URL : path;
}

/** The pages the website renders, as templates: a terms version never appears in one (MUT-150). */
export type LandingRoute = PageTemplate;

/** A website page as its URL names it (MUT-691 D2): the template, the language and the page path without the prefix. */
export interface LandingPageAddress {
  route: LandingRoute;
  language: SiteLanguage;
  /** The page path in the root language (`/en/terms/x` → `/terms/x`), what the page components read. */
  path: string;
}

/**
 * Which website page `pathname` is, in which language, or null for anything else. Arabic lives at the root,
 * other languages under their prefix (`/en/privacy`); a prefix resolves only for a page the registry lists in
 * that language, so `/he/…` opens nothing until a page has Hebrew (MUT-691 addendum 1).
 */
export function landingPage(pathname: string): LandingPageAddress | null {
  const { language, path: rest } = splitLanguage(pathname);
  const path = marketingPath(rest);
  const route = templateOf(path);
  if (!route || !TEMPLATE_LANGUAGES[route].includes(language)) return null;
  return { route, language, path };
}

/**
 * Which website page `pathname` is, or null for anything else: the one list of
 * landing pages (MUT-150 eng D7, now the MUT-691 registry). `src/main.tsx` renders from it, and the
 * landing's error reports start, send and tag their route from it, so no page
 * can report from outside it. `/hosted` only redirects, so it is not one.
 */
export function landingRoute(pathname: string): LandingRoute | null {
  return landingPage(pathname)?.route ?? null;
}
