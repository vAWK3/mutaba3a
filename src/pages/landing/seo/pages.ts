import { HELP_LANGUAGES, LEGAL_LANGUAGES, type SiteLanguage } from './languages.ts';
import type { PageStructured } from './jsonLd.ts';
import type { Answer } from '../../../content/answers/answerSchema.ts';
import { homeAnswers } from '../../../content/answers/homeGates.ts';

/**
 * MUT-691 (D4): the one registry of website pages. The prerender, the head tags, the sitemap and the
 * client's routing all read it, so a page cannot ship without its tags or be missing from the sitemap.
 *
 * Each page lists its own languages (addendum 1): hreflang and sitemap alternates name only those, plus
 * x-default (Arabic). The registry is built from sources: `landingPages`, and the help centre's pages (MUT-692),
 * which `src/pages/landing/help/helpSeo.ts` derives from `src/content/help/pages/*.json`, so a help page is added by
 * adding its file.
 *
 * Pure and dependency-free (type imports only), so the prerender script and `node --test` load it as is.
 */
export interface SeoPage {
  /** The page path in the root language: `/`, `/privacy`, `/terms/2026-10-26`. */
  path: string;
  /** The languages this page exists in, the root language first. */
  languages: readonly SiteLanguage[];
  /** i18n keys (`landing.json` and friends) for the head title and the meta description; unused when `text` is set. */
  titleKey?: string;
  descriptionKey?: string;
  /** Values for `{name}` placeholders in the title and description. */
  vars?: Readonly<Record<string, string>>;
  /** The title and description written out per language (help pages carry their own, MUT-692). Wins over the keys. */
  text?: Readonly<Partial<Record<SiteLanguage, { title: string; description: string }>>>;
  /** MUT-2020: the page's own share card per language (a site-root path of a 1200x630 image), in place of the shared card. */
  image?: Readonly<Partial<Record<SiteLanguage, string>>>;
  /** Structured data per language (MUT-693): the home page's Organization and WebSite, a help page's Article and breadcrumbs. */
  structured?: Readonly<Partial<Record<SiteLanguage, PageStructured>>>;
  /**
   * Languages the page is prerendered in as a small `noindex` page that is not one of its versions: no hreflang, not
   * in the sitemap (MUT-692: /he/help/<page> for a page without Hebrew offers Arabic or English, no redirect).
   */
  noindexLanguages?: readonly SiteLanguage[];
  /** MUT-2254: YYYY-MM-DD, the page's newest content date (its answers' latest review); the sitemap's `lastmod`. */
  lastmod?: string;
  /** Listed in sitemap.xml. Frozen terms versions are prerendered but not listed. */
  inSitemap: boolean;
  /**
   * MUT-2019: listed in llms.txt under `section`. Every sitemap page opts in and no other page does (a test holds the two
   * files to one registry). The line's title and note come from `text` here, else from the page's own `text`
   * (title and description). Drafts and flagged-off pages never opt in.
   */
  llms?: { section: LlmsSection; text?: Readonly<Partial<Record<SiteLanguage, { title: string; note: string }>>> };
}

/** The sections of llms.txt, in order; a section with no page is left out. */
export const LLMS_SECTIONS = ['product', 'help', 'features', 'tools', 'blog'] as const;
export type LlmsSection = (typeof LLMS_SECTIONS)[number];

/** A path template `src/main.tsx` renders: the registry's paths with any version folded into `:version`. */
export type PageTemplate =
  | '/'
  | '/privacy'
  | '/terms'
  | '/terms/:version'
  | '/partner-terms'
  | '/help'
  | '/help/:slug'
  | '/tools'
  | '/tools/:slug'
  | '/features'
  | '/features/:slug'
  | '/blog'
  | '/blog/:slug';

/** What the registry is built from: the released terms versions (from the terms manifest) and the help pages. */
export interface PageSources {
  termsVersions: readonly string[];
  /** The help centre's pages (`helpSeoPages`, MUT-692); none until a page is published. */
  help?: readonly SeoPage[];
  /** The Tools, Features and Blog pages (`siteSeoPages`, MUT-2020, 2021, 2022). */
  site?: readonly SeoPage[];
  /** MUT-2260: the answers the bank builds; the home shows every one, so its FAQPage and `lastmod` come from them. */
  answers?: { readonly built: readonly Answer[] };
}

/** The legal pages' shape; the home lists its own languages (MUT-2262: Hebrew too, the legal pages stay Arabic and English). */
const LANDING = { languages: LEGAL_LANGUAGES, inSitemap: true } as const;

/**
 * MUT-2260: the home shows every built answer (after the features), so its FAQPage carries exactly those, in each of
 * its languages, and its `lastmod` is their newest review. Only the answers that always show (`homeGates.ts`). Same data as the visible blocks (`HomeAnswers`).
 */
function withHomeAnswers(pages: SeoPage[], all: readonly Answer[]): SeoPage[] {
  const built = homeAnswers(all, { starter: false, prices: false });
  if (built.length === 0) return pages;
  const reviews = built.map((answer) => answer.lastReviewed).filter((date): date is string => date !== null);
  const lastmod = reviews.length > 0 ? reviews.reduce((a, b) => (a > b ? a : b)) : null;
  return pages.map((page) => {
    if (page.path !== '/') return page;
    const structured: Partial<Record<SiteLanguage, PageStructured>> = {};
    for (const language of page.languages) {
      structured[language] = { ...(page.structured?.[language] ?? { kind: 'home' as const }), faq: built.map((answer) => ({ q: answer.text[language].q, a: answer.text[language].a })) };
    }
    return { ...page, structured, ...(lastmod ? { lastmod } : {}) };
  });
}

/** The landing and legal pages (MUT-691). */
export function landingPages({ termsVersions, answers }: PageSources): SeoPage[] {
  return withHomeAnswers([
    {
      ...LANDING,
      languages: HELP_LANGUAGES,
      path: '/',
      titleKey: 'landing.meta.title',
      descriptionKey: 'landing.hero.subheadline',
      structured: { ar: { kind: 'home' }, en: { kind: 'home' }, he: { kind: 'home' } },
      llms: {
        section: 'product',
        text: {
          ar: { title: 'متابعة', note: 'من عليه لك مال، وما دخل وما خرج، لكل عملة' },
          en: { title: 'MTB3A', note: 'who owes you money, what came in and what went out, per currency' },
          he: { title: 'MTB3A', note: 'מי חייב לך כסף, מה נכנס ומה יצא, לכל מטבע' },
        },
      },
    },
    {
      ...LANDING,
      path: '/privacy',
      titleKey: 'landing.seo.privacy.title',
      descriptionKey: 'landing.seo.privacy.description',
      llms: { section: 'product', text: { ar: { title: 'سياسة الخصوصية', note: 'ما نجمعه وما نحفظه' }, en: { title: 'Privacy policy', note: 'what MTB3A collects and keeps' } } },
    },
    {
      ...LANDING,
      path: '/terms',
      titleKey: 'landing.seo.terms.title',
      descriptionKey: 'landing.seo.terms.description',
      llms: { section: 'product', text: { ar: { title: 'شروط الاستخدام', note: 'شروط استخدام متابعة' }, en: { title: 'Terms of use', note: 'the terms for using MTB3A' } } },
    },
    // MUT-585: the partner program's terms, public and prerendered; not a marketing page, so not in the sitemap
    {
      ...LANDING,
      path: '/partner-terms',
      inSitemap: false,
      text: {
        ar: { title: 'شروط برنامج الشركاء', description: 'شروط برنامج الشركاء في متابعة.' },
        en: { title: 'Partner program terms', description: 'The terms of the MTB3A partner program.' },
      },
    },
    ...termsVersions.map((version) => ({
      ...LANDING,
      path: `/terms/${version}`,
      titleKey: 'landing.seo.termsVersion.title',
      descriptionKey: 'landing.seo.terms.description',
      vars: { version },
      inSitemap: false,
    })),
  ], answers?.built ?? []);
}

/** Every website page, from every source. Throws on a path listed twice or a page with no languages. */
export function sitePages(sources: PageSources): SeoPage[] {
  const pages = [...landingPages(sources), ...(sources.help ?? []), ...(sources.site ?? [])];
  const seen = new Set<string>();
  for (const page of pages) {
    if (seen.has(page.path)) throw new Error(`page registry: ${page.path} is listed twice`);
    if (page.languages.length === 0) throw new Error(`page registry: ${page.path} lists no language`);
    if (page.noindexLanguages?.some((language) => page.languages.includes(language))) {
      throw new Error(`page registry: ${page.path} lists a language both as a version and as noindex`);
    }
    for (const language of page.languages) {
      if (!page.text?.[language] && (!page.titleKey || !page.descriptionKey)) throw new Error(`page registry: ${page.path} has no ${language} title`);
    }
    seen.add(page.path);
  }
  return pages;
}

/** Which template a page path is, or null: the client's routing reads this, never its own list. */
export function templateOf(path: string): PageTemplate | null {
  if (path === '/' || path === '/privacy' || path === '/terms' || path === '/partner-terms') return path;
  if (/^\/terms\/[^/]+$/.test(path)) return '/terms/:version';
  if (path === '/help') return '/help';
  if (/^\/help\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) return '/help/:slug';
  const section = /^\/(tools|features|blog)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(path);
  if (section) return (section[2] ? `/${section[1]}/:slug` : `/${section[1]}`) as PageTemplate;
  return null;
}

/** The languages each template exists in, for routing without the terms manifest. */
export const TEMPLATE_LANGUAGES: Readonly<Record<PageTemplate, readonly SiteLanguage[]>> = {
  // The home has Hebrew (MUT-2262); the legal pages stay Arabic and English
  '/': HELP_LANGUAGES,
  '/privacy': LEGAL_LANGUAGES,
  '/terms': LEGAL_LANGUAGES,
  '/terms/:version': LEGAL_LANGUAGES,
  '/partner-terms': LEGAL_LANGUAGES,
  // A help page that lacks the URL's language renders its "in Arabic and English" page; an unknown slug its 404
  '/help': HELP_LANGUAGES,
  '/help/:slug': HELP_LANGUAGES,
  // MUT-2020, 2021, 2022: the tools, features and blog pages, each in all three languages
  '/tools': HELP_LANGUAGES,
  '/tools/:slug': HELP_LANGUAGES,
  '/features': HELP_LANGUAGES,
  '/features/:slug': HELP_LANGUAGES,
  '/blog': HELP_LANGUAGES,
  '/blog/:slug': HELP_LANGUAGES,
};
