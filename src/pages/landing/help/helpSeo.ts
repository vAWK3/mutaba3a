import type { HelpCatalog } from '../../../content/help/catalog.ts';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { HELP_LANGUAGES } from '../seo/languages.ts';
import { SITE_NAME } from '../seo/head.ts';
import type { SeoPage } from '../seo/pages.ts';
import { HELP_COPY } from './copy.ts';

/**
 * MUT-692 (plans T4): the help centre's entries in the MUT-691 page registry, from the catalog. The index exists in
 * each language that has a page; each page in its own languages; and, for a page without Hebrew, a noindex
 * /he/help/<page> that offers Arabic or English. The sitemap, hreflang, prerender and head tags follow with no other
 * wiring. Pure.
 */

const titled = (title: string, language: HelpLanguage) => `${title} · ${SITE_NAME[language]}`;

export function helpSeoPages(catalog: Pick<HelpCatalog, 'pages' | 'languages'>): SeoPage[] {
  if (catalog.languages.length === 0) return [];
  const index: SeoPage = {
    path: '/help',
    languages: [...catalog.languages],
    text: Object.fromEntries(
      catalog.languages.map((language) => [language, { title: titled(HELP_COPY[language].helpCentre, language), description: HELP_COPY[language].indexDescription }]),
    ),
    inSitemap: true,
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
    return { path: `/help/${page.slug}`, languages: [...page.languages], text, noindexLanguages: missing, inSitemap: true };
  });
  return [index, ...pages];
}
