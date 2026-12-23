import type { HelpCatalog } from '../../../content/help/catalog.ts';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { HELP_LANGUAGES } from '../seo/languages.ts';
import { SITE_NAME } from '../seo/head.ts';
import type { SeoPage } from '../seo/pages.ts';
import type { PageStructured } from '../seo/jsonLd.ts';
import { HELP_COPY } from './copy.ts';

/**
 * MUT-692 (plans T4): the help centre's entries in the MUT-691 page registry, from the catalog. The index exists in
 * each language that has a page; each page in its own languages; and, for a page without Hebrew, a noindex
 * /he/help/<page> that offers Arabic or English. The sitemap, hreflang, prerender and head tags follow with no other
 * wiring. Pure.
 */

const titled = (title: string, language: HelpLanguage) => `${title} · ${SITE_NAME[language]}`;

/** Home › Help centre › page; a Hebrew trail still starts at the help centre (MUT-693); the Hebrew home (MUT-2262) could now be its first item, a change of behaviour left for its own ticket. */
function trailOf(language: HelpLanguage, path: string, title?: string): Pick<PageStructured, 'trail'> {
  const items: Array<{ name: string; path: string }> = [];
  if (language !== 'he') items.push({ name: HELP_COPY[language].footer.home, path: '/' });
  items.push({ name: HELP_COPY[language].helpCentre, path: '/help' });
  if (title !== undefined) items.push({ name: title, path });
  return items.length >= 2 ? { trail: items } : {};
}

export function helpSeoPages(catalog: Pick<HelpCatalog, 'pages' | 'languages' | 'lastReviewed' | 'firstReviewed'>): SeoPage[] {
  if (catalog.languages.length === 0) return [];
  const index: SeoPage = {
    path: '/help',
    languages: [...catalog.languages],
    text: Object.fromEntries(
      catalog.languages.map((language) => [language, { title: titled(HELP_COPY[language].helpCentre, language), description: HELP_COPY[language].indexDescription }]),
    ),
    structured: Object.fromEntries(catalog.languages.map((language) => [language, { kind: 'index' as const, ...trailOf(language, '/help') }])),
    inSitemap: true,
    llms: { section: 'help' },
  };
  const pages = catalog.pages.map((page): SeoPage => {
    const missing = HELP_LANGUAGES.filter((language) => !page.languages.includes(language));
    const text: Partial<Record<HelpLanguage, { title: string; description: string }>> = {};
    for (const language of page.languages) {
      text[language] = { title: titled(page.title[language] ?? page.title.ar, language), description: page.description[language] ?? page.description.ar };
    }
    for (const language of missing) {
      const notIn = HELP_COPY[language].notInLanguage ?? HELP_COPY[language].notFound;
      text[language] = { title: titled(page.title.ar, language), description: notIn };
    }
    const path = `/help/${page.slug}`;
    const datePublished = catalog.firstReviewed(page);
    const dateModified = page.citesRule ? catalog.lastReviewed(page) : null;
    const structured: Partial<Record<HelpLanguage, PageStructured>> = {};
    for (const language of page.languages) {
      const headline = page.title[language] ?? page.title.ar;
      structured[language] = {
        kind: 'article',
        headline,
        ...(datePublished ? { datePublished } : {}),
        ...(dateModified ? { dateModified } : {}),
        ...trailOf(language, path, headline),
      };
    }
    // MUT-2264: the sitemap's lastmod is the page's own review date (else its first review), never the build time
    const lastmod = catalog.lastReviewed(page) ?? datePublished;
    return { path, languages: [...page.languages], text, structured, noindexLanguages: missing, inSitemap: true, llms: { section: 'help' }, ...(lastmod ? { lastmod } : {}) };
  });
  return [index, ...pages];
}
