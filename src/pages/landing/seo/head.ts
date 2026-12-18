import { OG_LOCALE, ROOT_LANGUAGE, directionOf, localizedPath, type SiteLanguage } from './languages.ts';
import type { SeoPage } from './pages.ts';

/**
 * MUT-691 (step 1): the head of one page in one language: title, description, canonical, the hreflang
 * set (self, each language the page has, x-default), Open Graph and Twitter tags, and an empty JSON-LD
 * slot that MUT-693 fills. The prerender writes it into each page's HTML; the Vite config's home card
 * (`socialMetaTags`) reads the same Open Graph builder.
 *
 * Pure and dependency-free (type imports only), so the prerender script and `node --test` load it as is.
 */

/** The share card in `public/`: Claude Design's Arabic card, used for every language (MUT-104 D9). */
export const SOCIAL_CARD = { path: '/og-card-ar-1200x630.png', width: 1200, height: 630 } as const;

/** The site name on link previews, per language (ADR-173: English is always "MTB3A"). */
export const SITE_NAME: Readonly<Record<SiteLanguage, string>> = { ar: 'متابعة', en: 'MTB3A', he: 'MTB3A' };

/** The card's alt text on every page and language: the card shows the Arabic home headline. */
export function cardImageAlt(arabicHomeHeadline: string): string {
  return `${SITE_NAME.ar}: ${arabicHomeHeadline}`;
}

export interface Alternate {
  hreflang: SiteLanguage | 'x-default';
  href: string;
}

export interface PageHead {
  language: SiteLanguage;
  dir: 'rtl' | 'ltr';
  title: string;
  description: string;
  canonical: string;
  alternates: Alternate[];
  /** `property` → content (og:*) and `name` → content (twitter:*). */
  og: Array<[string, string]>;
  twitter: Array<[string, string]>;
  /** Structured data blocks (MUT-693); empty here. */
  jsonLd: object[];
  /** A page kept out of search (MUT-692: a help page's "not in this language" page). */
  noindex?: boolean;
}

/** `origin` as a bare https origin, or throws: a bad public origin fails the build, never ships broken tags. */
export function httpsOrigin(origin: string): string {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error(`public origin must be an https origin, got "${origin}"`);
  }
  if (url.protocol !== 'https:' || url.origin !== origin.replace(/\/$/, '')) {
    throw new Error(`public origin must be an https origin, got "${origin}"`);
  }
  return url.origin;
}

/** Each language the page has, then x-default (the root language), as absolute URLs on `origin`. */
export function alternatesOf(page: Pick<SeoPage, 'path' | 'languages'>, origin: string): Alternate[] {
  const base = httpsOrigin(origin);
  const list: Alternate[] = page.languages.map((language) => ({ hreflang: language, href: `${base}${localizedPath(page.path, language)}` }));
  const root = page.languages.includes(ROOT_LANGUAGE) ? ROOT_LANGUAGE : page.languages[0];
  if (root !== undefined) list.push({ hreflang: 'x-default', href: `${base}${localizedPath(page.path, root)}` });
  return list;
}

export interface OpenGraphInput {
  origin: string;
  path: string;
  language: SiteLanguage;
  /** The page's other languages, for og:locale:alternate. */
  otherLanguages: readonly SiteLanguage[];
  title: string;
  description: string;
  /** The card image's alt text; the card shows the Arabic home headline on every page. */
  imageAlt: string;
  /** MUT-2020: a page's own card (a site-root path, 1200x630) in place of the shared one. */
  imagePath?: string;
}

/** Open Graph and Twitter tags (MUT-104, extended per language by MUT-691). */
export function openGraph({ origin, path, language, otherLanguages, title, description, imageAlt, imagePath }: OpenGraphInput): Pick<PageHead, 'og' | 'twitter'> {
  const base = httpsOrigin(origin);
  const image = `${base}${imagePath ?? SOCIAL_CARD.path}`;
  const og: Array<[string, string]> = [
    ['og:type', 'website'],
    ['og:site_name', SITE_NAME[language]],
    ['og:url', `${base}${localizedPath(path, language)}`],
    ['og:title', title],
    ['og:description', description],
    ['og:locale', OG_LOCALE[language]],
    ...otherLanguages.map((other): [string, string] => ['og:locale:alternate', OG_LOCALE[other]]),
    ['og:image', image],
    ['og:image:width', String(SOCIAL_CARD.width)],
    ['og:image:height', String(SOCIAL_CARD.height)],
    ['og:image:alt', imageAlt],
  ];
  const twitter: Array<[string, string]> = [
    ['twitter:card', 'summary_large_image'],
    ['twitter:title', title],
    ['twitter:description', description],
    ['twitter:image', image],
  ];
  return { og, twitter };
}

export interface PageText {
  title: string;
  description: string;
  imageAlt: string;
}

/**
 * The full head of `page` in `language`. Throws for a language the page doesn't have. A `noindexLanguages` language
 * gets a noindex head whose alternates name the page's real versions only, never itself (MUT-692).
 */
export function pageHead(page: SeoPage, language: SiteLanguage, origin: string, text: PageText): PageHead {
  const noindex = page.noindexLanguages?.includes(language) === true;
  if (!page.languages.includes(language) && !noindex) throw new Error(`${page.path} has no ${language} version`);
  if (!text.title.trim() || !text.description.trim()) throw new Error(`${page.path} (${language}) needs a title and a description`);
  const base = httpsOrigin(origin);
  return {
    language,
    dir: directionOf(language),
    title: text.title,
    description: text.description,
    canonical: `${base}${localizedPath(page.path, language)}`,
    alternates: alternatesOf(page, base),
    ...openGraph({
      origin: base,
      path: page.path,
      language,
      otherLanguages: page.languages.filter((other) => other !== language),
      title: text.title,
      description: text.description,
      imageAlt: text.imageAlt,
      ...(page.image?.[language] ? { imagePath: page.image[language] } : {}),
    }),
    jsonLd: [],
    ...(noindex ? { noindex: true } : {}),
  };
}

export const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** JSON for a <script> body: `<` escaped so no text can close the tag. */
const scriptJson = (value: object) => JSON.stringify(value).replace(/</g, '\\u003c');

/** The tags `applyHead` writes, in order, one per line. */
export function headTags(head: PageHead): string[] {
  return [
    ...(head.noindex ? ['<meta name="robots" content="noindex">'] : []),
    `<meta name="description" content="${escapeHtml(head.description)}">`,
    `<link rel="canonical" href="${escapeHtml(head.canonical)}">`,
    ...head.alternates.map(({ hreflang, href }) => `<link rel="alternate" hreflang="${hreflang}" href="${escapeHtml(href)}">`),
    ...head.og.map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}">`),
    ...head.twitter.map(([name, content]) => `<meta name="${name}" content="${escapeHtml(content)}">`),
    ...head.jsonLd.map((block) => `<script type="application/ld+json">${scriptJson(block)}</script>`),
  ];
}

/** Tags a built shell may already carry that a page head replaces (the home card from the Vite config). */
const REPLACED_TAG =
  /[ \t]*<(?:meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|description|robots)"[^>]*|link\s+rel="(?:canonical|alternate)"[^>]*)>\s*\n?/g;

/**
 * `html` (the built shell) with `head` applied: `<html lang dir>`, the `<title>`, and the head tags,
 * replacing any Open Graph, Twitter, description, canonical or alternate tags already there. Function
 * replacers, so a `$` in the copy is written literally.
 */
export function applyHead(html: string, head: PageHead): string {
  if (!/<html\b[^>]*>/i.test(html) || !/<title>[^<]*<\/title>/.test(html) || !html.includes('</head>')) {
    throw new Error('applyHead: the shell has no <html>, <title> or </head>');
  }
  const tags = headTags(head).map((tag) => `    ${tag}`).join('\n');
  return html
    .replace(/<html\b[^>]*>/i, () => `<html lang="${head.language}" dir="${head.dir}">`)
    .replace(REPLACED_TAG, '')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(head.title)}</title>`)
    .replace('</head>', () => `${tags}\n  </head>`);
}
