import { localizedPath, type SiteLanguage } from './languages.ts';
import { alternatesOf, escapeHtml, httpsOrigin } from './head.ts';
import { ENTITY_DESCRIPTION } from '../../../content/entity.ts';
import { LLMS_SECTIONS, type LlmsSection, type SeoPage } from './pages.ts';
import type { AnswersCatalog } from '../../../content/answers/catalog.ts';
import { answerAnchor, answerPagePath } from '../../../content/answers/catalog.ts';

/**
 * MUT-691 (step 3): the files search engines read: robots.txt, sitemap.xml with each page's language
 * alternates, and the 404 page Netlify serves with status 404 once the catch-all rewrite is gone (D3).
 * Absorbs MUT-547 and the sitemap part of MUT-552 (web release standard WO-1, WO-2).
 *
 * Pure and dependency-free (type imports only), so the Vite config, the prerender and `node --test` share it.
 */

export const SITEMAP_FILE = 'sitemap.xml';
export const ROBOTS_FILE = 'robots.txt';
export const LLMS_FILE = 'llms.txt';
/** MUT-2254: every shown answer in full, per language; llms.txt links it. */
export const LLMS_FULL_FILE = 'llms-full.txt';
export const NOT_FOUND_FILE = '404.html';

/**
 * The dist file a page URL is written to. Pages are `<path>.html` (Netlify serves `/privacy` from
 * `privacy.html` with no trailing-slash redirect, so the canonical URL is the one served); a home is
 * `index.html` in its folder (`/en/`).
 */
export function outputFile(urlPath: string): string {
  if (!urlPath.startsWith('/') || urlPath.includes('..')) throw new Error(`bad page path: ${urlPath}`);
  if (urlPath.endsWith('/')) return `${urlPath.slice(1)}index.html`;
  return `${urlPath.slice(1)}.html`;
}

const xml = (value: string) => escapeHtml(value).replace(/'/g, '&apos;');

/** Every in-sitemap page, once per language it has, each with all its alternates (x-default included). */
export function sitemapXml(pages: readonly SeoPage[], origin: string): string {
  const base = httpsOrigin(origin);
  const urls = pages
    .filter((page) => page.inSitemap)
    .flatMap((page) => {
      const alternates = alternatesOf(page, base)
        .map(({ hreflang, href }) => `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${xml(href)}"/>`)
        .join('\n');
      const lastmod = page.lastmod ? `    <lastmod>${page.lastmod}</lastmod>\n` : '';
      return page.languages.map((language) => `  <url>\n    <loc>${xml(`${base}${localizedPath(page.path, language)}`)}</loc>\n${lastmod}${alternates}\n  </url>`);
    });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    `${urls.join('\n')}\n` +
    '</urlset>\n'
  );
}

/**
 * MUT-2263 (ADR-660 d4): the crawlers named in robots.txt, by what they do. Every group allows everything, so a later
 * policy change (Basel allowed the training bots on 2026-12-18) is one line edited here.
 */
export const CRAWLER_GROUPS: ReadonlyArray<{ label: string; agents: readonly string[] }> = [
  { label: 'Search engines and their assistants', agents: ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'Applebot'] },
  { label: 'An assistant fetching a page a person asked about', agents: ['ChatGPT-User', 'Perplexity-User', 'Claude-User'] },
  { label: 'Model training', agents: ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot'] },
];

/** Every crawler allowed everywhere, the search, user-fetch and training agents named, and the sitemap (WO-1). */
export function robotsTxt(origin: string): string {
  const groups = CRAWLER_GROUPS.map(({ label, agents }) => `# ${label}\n${agents.map((agent) => `User-agent: ${agent}`).join('\n')}\nAllow: /\n`).join('\n');
  return `User-agent: *\nAllow: /\n\n${groups}\nSitemap: ${httpsOrigin(origin)}/${SITEMAP_FILE}\n`;
}

/** What llms.txt says about the site, one line per language (Arabic first): the one entity description (MUT-2263). */
export const LLMS_SUMMARY: Readonly<Record<SiteLanguage, string>> = ENTITY_DESCRIPTION;

const LLMS_HEADINGS: Readonly<Record<LlmsSection, string>> = { product: 'Product', help: 'Help', features: 'Features', tools: 'Tools', blog: 'Blog' };

/** The pages llms.txt lists: those that opted in, once per language they have. */
export function llmsEntries(pages: readonly SeoPage[], origin: string): Array<{ section: LlmsSection; language: SiteLanguage; title: string; url: string; note: string }> {
  const base = httpsOrigin(origin);
  return pages.flatMap((page) => {
    const llms = page.llms;
    if (!llms) return [];
    return page.languages.flatMap((language) => {
      const own = llms.text?.[language];
      const fallback = page.text?.[language];
      const title = own?.title ?? fallback?.title;
      const note = own?.note ?? fallback?.description;
      if (!title || !note) throw new Error(`llms.txt: ${page.path} has no ${language} title and note`);
      return [{ section: llms.section, language, title, url: `${base}${localizedPath(page.path, language)}`, note }];
    });
  });
}

/**
 * MUT-2019: llms.txt for AI assistants, from the same registry as the sitemap: a title, one summary line per language
 * (Arabic, Hebrew, English), then a section per kind of page with `- [title](url): note`. Canonical URLs only.
 */
export function llmsTxt(pages: readonly SeoPage[], origin: string, { answers = false }: { answers?: boolean } = {}): string {
  const base = httpsOrigin(origin);
  const entries = llmsEntries(pages, origin);
  const sections = LLMS_SECTIONS.flatMap((section) => {
    const lines = entries.filter((e) => e.section === section).map((e) => `- [${e.title}](${e.url}): ${e.note}`);
    return lines.length === 0 ? [] : [`## ${LLMS_HEADINGS[section]}\n\n${lines.join('\n')}`];
  });
  if (answers) sections.push(`## Answers\n\n- [MTB3A answers, in full](${base}/${LLMS_FULL_FILE}): every question the site answers, in Arabic, Hebrew and English, with its source and review date`);
  return `# MTB3A\n\n${(['ar', 'he', 'en'] as const).map((l) => `> ${LLMS_SUMMARY[l]}`).join('\n')}\n\n${sections.join('\n\n')}\n`;
}

export interface NotFoundText {
  language: SiteLanguage;
  dir: 'rtl' | 'ltr';
  title: string;
  home: string;
  /** Where `home` goes: the language's home page unless set (Hebrew has no home page; its 404 links /he/help). */
  homeHref?: string;
  /** More links after home (MUT-692: the help centre). */
  links?: ReadonlyArray<{ href: string; label: string }>;
  /** One line after the links: the support address (MUT-692). */
  contact?: string;
}

/** The 404 file per language prefix (MUT-692): `/en/…` and `/he/…` get their own; the root keeps 404.html. */
export function notFoundFile(language: SiteLanguage): string {
  return language === 'ar' ? NOT_FOUND_FILE : `${language}/${NOT_FOUND_FILE}`;
}

/**
 * The static 404 page: no script, no request beyond our own favicon, one heading and a link home per
 * language (Arabic first). Netlify serves it for any path with no file, with status 404.
 */
export function notFoundHtml(texts: readonly NotFoundText[], siteName: string): string {
  if (texts.length === 0) throw new Error('notFoundHtml needs at least one language');
  const first = texts[0]!;
  const sections = texts
    .map(({ language, dir, title, home, homeHref, links = [], contact }) => {
      const anchors = [{ href: homeHref ?? localizedPath('/', language), label: home }, ...links]
        .map(({ href, label }) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`)
        .join(' · ');
      const support = contact ? `\n      <p>${escapeHtml(contact)}</p>` : '';
      return `    <section lang="${language}" dir="${dir}">\n      <h1>${escapeHtml(title)}</h1>\n      <p>${anchors}</p>${support}\n    </section>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="${first.language}" dir="${first.dir}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <link rel="icon" type="image/svg+xml" href="/favicon.svg">
    <title>${escapeHtml(`${first.title} · ${siteName}`)}</title>
    <style>
      :root { color-scheme: light dark; color: #221B2D; --bg: #FCF6ED; --link: #5E439E; }
      @media (prefers-color-scheme: dark) { :root { color: #FCF6ED; --bg: #221B2D; --link: #C8B7FF; } }
      body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: 2rem; padding: 2rem 1rem; background: var(--bg); font-family: system-ui, sans-serif; text-align: center; }
      h1 { font-size: 1.5rem; margin: 0 0 .5rem; }
      a { color: var(--link); }
    </style>
  </head>
  <body>
${sections}
  </body>
</html>
`;
}

const LLMS_FULL_LANGUAGE: Readonly<Record<SiteLanguage, string>> = { ar: 'Arabic (ar)', he: 'Hebrew (he)', en: 'English (en)' };

/**
 * MUT-2254: `llms-full.txt`: each answer the pages show (the built ones only, so a draft is never in it), per
 * language: `## question`, the answer, its source, the last review and the canonical URL of the page that shows it.
 * Throws when a built answer's page is not in the registry (an answer nobody can read is not published).
 */
export function llmsFullTxt(pages: readonly SeoPage[], answers: Pick<AnswersCatalog, 'built'>, origin: string): string {
  const base = httpsOrigin(origin);
  const known = new Set(pages.map((page) => page.path));
  const sections = (['ar', 'he', 'en'] as const).flatMap((language) => {
    const blocks = answers.built.map((answer) => {
      const path = answerPagePath(answer);
      if (!known.has(path)) throw new Error(`llms-full.txt: answer "${answer.id}" is shown on ${path}, which is not a website page`);
      const { q, a, more } = answer.text[language];
      const lines = [`## ${q}`, '', a, ...(more ? ['', more] : [])];
      if (answer.sources.length > 0) lines.push('', ...answer.sources.map((source) => `Source: ${source.label[language]}, ${source.url}`));
      if (answer.lastReviewed) lines.push(`${answer.status === 'published' ? 'Last updated' : 'Last reviewed'}: ${answer.lastReviewed}`);
      lines.push(`URL: ${base}${localizedPath(path, language)}#${answerAnchor(answer.id)}`);
      return lines.join('\n');
    });
    return blocks.length === 0 ? [] : [`# MTB3A answers: ${LLMS_FULL_LANGUAGE[language]}\n\n${blocks.join('\n\n')}`];
  });
  return `${sections.length === 0 ? '# MTB3A answers\n' : sections.join('\n\n')}\n`;
}
