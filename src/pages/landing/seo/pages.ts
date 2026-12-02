import { LANDING_LANGUAGES, type SiteLanguage } from './languages.ts';

/**
 * MUT-691 (D4): the one registry of website pages. The prerender, the head tags, the sitemap and the
 * client's routing all read it, so a page cannot ship without its tags or be missing from the sitemap.
 *
 * Each page lists its own languages (addendum 1): hreflang and sitemap alternates name only those, plus
 * x-default (Arabic). The registry is built from sources: `landingPages` now, MUT-692 adds a help source
 * (`src/content/help/pages/*.json`) instead of editing this list.
 *
 * Pure and dependency-free (type imports only), so the prerender script and `node --test` load it as is.
 */
export interface SeoPage {
  /** The page path in the root language: `/`, `/privacy`, `/terms/2026-10-26`. */
  path: string;
  /** The languages this page exists in, the root language first. */
  languages: readonly SiteLanguage[];
  /** i18n keys (`landing.json` and friends) for the head title and the meta description. */
  titleKey: string;
  descriptionKey: string;
  /** Values for `{name}` placeholders in the title and description. */
  vars?: Readonly<Record<string, string>>;
  /** Listed in sitemap.xml. Frozen terms versions are prerendered but not listed. */
  inSitemap: boolean;
}

/** A path template `src/main.tsx` renders: the registry's paths with any version folded into `:version`. */
export type PageTemplate = '/' | '/privacy' | '/terms' | '/terms/:version';

/** What the registry is built from: today the released terms versions (from the terms manifest). */
export interface PageSources {
  termsVersions: readonly string[];
}

const LANDING = { languages: LANDING_LANGUAGES, inSitemap: true } as const;

/** The landing and legal pages (MUT-691). */
export function landingPages({ termsVersions }: PageSources): SeoPage[] {
  return [
    { ...LANDING, path: '/', titleKey: 'landing.meta.title', descriptionKey: 'landing.hero.subheadline' },
    { ...LANDING, path: '/privacy', titleKey: 'landing.seo.privacy.title', descriptionKey: 'landing.seo.privacy.description' },
    { ...LANDING, path: '/terms', titleKey: 'landing.seo.terms.title', descriptionKey: 'landing.seo.terms.description' },
    ...termsVersions.map((version) => ({
      ...LANDING,
      path: `/terms/${version}`,
      titleKey: 'landing.seo.termsVersion.title',
      descriptionKey: 'landing.seo.terms.description',
      vars: { version },
      inSitemap: false,
    })),
  ];
}

/** Every website page, from every source. Throws on a path listed twice or a page with no languages. */
export function sitePages(sources: PageSources): SeoPage[] {
  const pages = [...landingPages(sources)];
  const seen = new Set<string>();
  for (const page of pages) {
    if (seen.has(page.path)) throw new Error(`page registry: ${page.path} is listed twice`);
    if (page.languages.length === 0) throw new Error(`page registry: ${page.path} lists no language`);
    seen.add(page.path);
  }
  return pages;
}

/** Which template a page path is, or null: the client's routing reads this, never its own list. */
export function templateOf(path: string): PageTemplate | null {
  if (path === '/' || path === '/privacy' || path === '/terms') return path;
  if (/^\/terms\/[^/]+$/.test(path)) return '/terms/:version';
  return null;
}

/** The languages each template exists in, for routing without the terms manifest. */
export const TEMPLATE_LANGUAGES: Readonly<Record<PageTemplate, readonly SiteLanguage[]>> = {
  '/': LANDING_LANGUAGES,
  '/privacy': LANDING_LANGUAGES,
  '/terms': LANDING_LANGUAGES,
  '/terms/:version': LANDING_LANGUAGES,
};
