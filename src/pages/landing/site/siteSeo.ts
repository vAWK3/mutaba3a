import { SITE_NAME } from '../seo/head.ts';
import { HELP_LANGUAGES } from '../seo/languages.ts';
import type { PageStructured } from '../seo/jsonLd.ts';
import type { SeoPage } from '../seo/pages.ts';
import { HELP_COPY } from '../help/copy.ts';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { answersForPath, newestReview, type AnswersCatalog } from '../../../content/answers/catalog.ts';
import { SITE_COPY } from './siteCopy.ts';
import { TOOL_SLUGS, liveFeatures, publishedPosts, type FeatureContent, type PostContent } from './siteContent.ts';

/**
 * MUT-2020, 2021, 2022: the Tools, Features and Blog pages in the MUT-691 page registry. Every page exists in Arabic,
 * English and Hebrew; the sitemap, hreflang, prerender and head tags follow with no other wiring. Pure.
 */

const titled = (title: string, language: HelpLanguage) => `${title} · ${SITE_NAME[language]}`;

/** Home › section › page (a Hebrew trail still starts at the section; the Hebrew home (MUT-2262) could now be its first item, a change of behaviour left for its own ticket). */
function trailOf(language: HelpLanguage, section: { name: string; path: string }, page?: { name: string; path: string }): Pick<PageStructured, 'trail'> {
  const items: Array<{ name: string; path: string }> = [];
  if (language !== 'he') items.push({ name: HELP_COPY[language].footer.home, path: '/' });
  items.push(section);
  if (page) items.push(page);
  return items.length >= 2 ? { trail: items } : {};
}

function perLanguage<T>(build: (language: HelpLanguage) => T): Record<HelpLanguage, T> {
  return Object.fromEntries(HELP_LANGUAGES.map((language) => [language, build(language)])) as Record<HelpLanguage, T>;
}

/** MUT-2020: each calculator's own share card (public/og/, made by scripts/make-og-cards.mjs: the artwork with the tool's name). */
const TOOL_CARD: Record<(typeof TOOL_SLUGS)[number], (l: HelpLanguage) => string> = {
  'vat-calculator': (l) => `/og/vat-${l}.png`,
  'payment-due-date': (l) => `/og/due-date-${l}.png`,
};

function indexPage(path: string, title: (l: HelpLanguage) => string, description: (l: HelpLanguage) => string): SeoPage {
  return {
    path,
    languages: [...HELP_LANGUAGES],
    text: perLanguage((l) => ({ title: titled(title(l), l), description: description(l) })),
    structured: perLanguage((l) => ({ kind: 'index' as const, ...trailOf(l, { name: title(l), path }) })),
    inSitemap: true,
  };
}

function articlePage(
  section: string,
  sectionTitle: (l: HelpLanguage) => string,
  slug: string,
  title: (l: HelpLanguage) => string,
  description: (l: HelpLanguage) => string,
  datePublished?: string,
  dateModified?: string,
): SeoPage {
  const path = `${section}/${slug}`;
  return {
    path,
    languages: [...HELP_LANGUAGES],
    text: perLanguage((l) => ({ title: titled(title(l), l), description: description(l) })),
    structured: perLanguage((l) => ({
      kind: 'article' as const,
      headline: title(l),
      ...(datePublished ? { datePublished } : {}),
      ...(dateModified ? { dateModified } : {}),
      ...trailOf(l, { name: sectionTitle(l), path: section }, { name: title(l), path }),
    })),
    // MUT-2264: the sitemap's lastmod is the content's own date (last review, else publication), never the build time
    ...(dateModified ?? datePublished ? { lastmod: (dateModified ?? datePublished) as string } : {}),
    inSitemap: true,
  };
}

export interface SiteSources {
  features?: readonly FeatureContent[];
  posts?: readonly PostContent[];
  /** MUT-2254: the answers bank; a page that shows answers gets their FAQPage and `lastmod`. None = no answers. */
  answers?: Pick<AnswersCatalog, 'built'>;
}

/**
 * MUT-2254: the FAQPage entries and the sitemap `lastmod` of a page, from the answers it shows (the same
 * `answersForPath` the visible blocks read), so the markup says exactly what the page says.
 */
export function withAnswers(page: SeoPage, answers: Pick<AnswersCatalog, 'built'>): SeoPage {
  const shown = answersForPath(answers, page.path);
  if (shown.length === 0) return page;
  const lastmod = newestReview(shown);
  return {
    ...page,
    structured: perLanguage((l) => ({
      ...(page.structured?.[l] ?? { kind: 'index' as const }),
      faq: shown.map((answer) => ({ q: answer.text[l].q, a: answer.text[l].a })),
    })),
    ...(lastmod ? { lastmod } : {}),
  };
}

export function siteSeoPages({ features = liveFeatures(), posts = publishedPosts(), answers = { built: [] } }: SiteSources = {}): SeoPage[] {
  const tools = (l: HelpLanguage) => SITE_COPY[l].tools;
  const toolOf = (slug: (typeof TOOL_SLUGS)[number], l: HelpLanguage) => (slug === 'vat-calculator' ? tools(l).vat : tools(l).due);
  const pages: SeoPage[] = [
    indexPage('/tools', (l) => SITE_COPY[l].tools.index, (l) => SITE_COPY[l].tools.indexDescription),
    ...TOOL_SLUGS.map((slug) => ({
      ...articlePage('/tools', (l) => SITE_COPY[l].tools.index, slug, (l) => toolOf(slug, l).title, (l) => toolOf(slug, l).description),
      image: perLanguage((l) => TOOL_CARD[slug](l)),
    })),
    ...(features.length > 0
      ? [
          indexPage('/features', (l) => SITE_COPY[l].features.index, (l) => SITE_COPY[l].features.indexDescription),
          ...features.map((feature) =>
            articlePage('/features', (l) => SITE_COPY[l].features.index, feature.slug, (l) => feature.title[l], (l) => feature.line[l]),
          ),
        ]
      : []),
    indexPage('/blog', (l) => SITE_COPY[l].blog.index, (l) => SITE_COPY[l].blog.indexDescription),
    ...posts.map((post) =>
      articlePage('/blog', (l) => SITE_COPY[l].blog.index, post.slug, (l) => post.title[l], (l) => post.lead[l], post.publishedOn, post.lastReviewedOn ?? undefined),
    ),
  ];
  return pages.map((page) => withAnswers(page, answers));
}
