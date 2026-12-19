// MUT-691 (D1, step 4): the pure half of the build-time prerender. Dependency-free: Node's own modules and
// the website's pure SEO modules (src/pages/landing/seo, type-stripped by Node 22.18+), so `node --test` runs
// it with nothing installed. The browser half is scripts/prerender-web.mjs.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { localizedPath } from '../../src/pages/landing/seo/languages.ts';
import { applyHead, cardImageAlt, pageHead } from '../../src/pages/landing/seo/head.ts';
import { jsonLdFor } from '../../src/pages/landing/seo/jsonLd.ts';
import { SUPPORT_EMAIL } from '../../src/pages/landing/help/copy.ts';
import { sitePages } from '../../src/pages/landing/seo/pages.ts';
import { outputFile } from '../../src/pages/landing/seo/seoFiles.ts';
import { HELP_DRAFTS_ENV, helpCatalog } from '../../src/content/help/catalog.ts';
import { checkAll, parseDate } from '../../src/content/help/reviewRules.ts';
import { helpSeoPages } from '../../src/pages/landing/help/helpSeo.ts';
import { siteSeoPages } from '../../src/pages/landing/site/siteSeo.ts';
import { listedPlaces } from '../../src/content/places/placeSchema.ts';
import { answersCatalog } from '../../src/content/answers/catalog.ts';

export { outputFile };

/** The attribute a prerendered page's #root carries: main.tsx loads its chunk before mounting, the bundle guard checks its head. */
export const PRERENDERED_ATTR = 'data-prerendered';
/** How the browser took over a prerendered page (MUT-1043); the same name as MOUNT_ATTR in src/pages/landing/hydration.ts. */
export const MOUNT_ATTR = 'data-mount';

/** One language's dictionary, composed from its per-feature files (as src/lib/i18n/translations/compose.ts does). */
export function loadDictionary(translationsDir, language) {
  const dir = join(translationsDir, language);
  if (!existsSync(dir)) return null;
  const dictionary = {};
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.json')).sort()) {
    for (const [namespace, value] of Object.entries(JSON.parse(readFileSync(join(dir, name), 'utf8')))) {
      if (namespace in dictionary) throw new Error(`${language}: namespace "${namespace}" is defined twice`);
      dictionary[namespace] = value;
    }
  }
  return dictionary;
}

/** `key` (dotted) from `dictionary` with `{name}` placeholders filled; throws on a missing key, so no page ships an empty tag. */
export function translate(dictionary, key, vars = {}, language = '?') {
  const value = key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), dictionary);
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${language}: no text for "${key}"`);
  return Object.entries(vars).reduce((text, [name, v]) => text.replaceAll(`{${name}}`, String(v)), value);
}

/** The home card's alt text, from the Arabic dictionary (the card is Arabic on every page). */
export function homeCardAlt(arabic) {
  return cardImageAlt(`${translate(arabic, 'landing.hero.headlineLine1')} ${translate(arabic, 'landing.hero.headlineLine2')}`);
}

/** The review record (`reviews.json`, MUT-698), [] when absent. */
export function readHelpReviews(contentDir) {
  const file = join(contentDir, 'reviews.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
}

/**
 * The help centre's page files and review record (MUT-692), read from `contentDir` (`src/content/help`). Drafts
 * count only when `env.VITE_HELP_DRAFTS` is "1" (the QA build). Throws when a page file has a problem, so the build
 * never skips a page silently.
 */
export function readHelpCatalog(contentDir, env = process.env) {
  const pagesDir = join(contentDir, 'pages');
  const files = existsSync(pagesDir)
    ? readdirSync(pagesDir)
        .filter((name) => name.endsWith('.json'))
        .sort()
        .map((name) => ({ name, json: JSON.parse(readFileSync(join(pagesDir, name), 'utf8')) }))
    : [];
  // MUT-678: the web guides are how-to pages; they live beside the help content, in src/content/guides
  const guidesDir = join(contentDir, '..', 'guides');
  const guides = existsSync(guidesDir)
    ? readdirSync(guidesDir)
        .filter((name) => name.endsWith('.json'))
        .sort()
        .map((name) => ({ name, json: JSON.parse(readFileSync(join(guidesDir, name), 'utf8')) }))
    : [];
  const reviews = readHelpReviews(contentDir);
  const catalog = helpCatalog({ files, guides, reviews, includeDrafts: env[HELP_DRAFTS_ENV] === '1' });
  const problems = Object.entries(catalog.problems).flatMap(([name, list]) => list.map((problem) => `${name}: ${problem}`));
  if (problems.length > 0) throw new Error(`help pages:\n  - ${problems.join('\n  - ')}`);
  return catalog;
}

/**
 * MUT-698: the tax-page review check on the built catalog. It fails only for a published page that cites a rule and is
 * 30 days past its review due date or was never reviewed; `HELP_REVIEW_OVERRIDE=<ticket>` lets one urgent release
 * through (env only, nothing stored). Returns the check; the caller decides how to report it.
 */
export function checkHelpReview(contentDir, { today = new Date(), env = process.env } = {}) {
  const catalog = readHelpCatalog(contentDir, {}); // published pages only: a draft is not built
  const reviews = readHelpReviews(contentDir);
  const pages = catalog.pages.filter((page) => page.status === 'published' && page.citesRule);
  return checkAll({ pages, reviews, today: parseDate(today.toISOString().slice(0, 10)), env });
}

/** The help centre's registry entries (MUT-692) for `sitePages`, from `src/content/help`. */
export function readHelpSeoPages(contentDir, env = process.env) {
  return helpSeoPages(readHelpCatalog(contentDir, env));
}

/**
 * MUT-2254: the answers bank (`src/content/answers/*.json`) as the build sees it. Throws on a file with a problem, so
 * the build never skips an answer silently; `today` (YYYY-MM-DD) is the clock of the 12-month review window.
 */
export function readAnswersCatalog(answersDir, { today } = {}) {
  const files = existsSync(answersDir)
    ? readdirSync(answersDir)
        .filter((name) => name.endsWith('.json'))
        .sort()
        .map((name) => ({ name, json: JSON.parse(readFileSync(join(answersDir, name), 'utf8')) }))
    : [];
  const catalog = answersCatalog({ files, ...(today ? { today } : {}) });
  if (catalog.problems.length > 0) throw new Error(`answers:\n  - ${catalog.problems.join('\n  - ')}`);
  return catalog;
}

/** A page's head title and description in `language`: its own text (help pages), else its i18n keys. */
function pageText(page, language, dictionaries) {
  const own = page.text?.[language];
  if (own) return own;
  const dictionary = dictionaries[language];
  if (!dictionary) throw new Error(`${page.path} lists ${language}, which has no dictionary`);
  return {
    title: translate(dictionary, page.titleKey, page.vars, language),
    description: translate(dictionary, page.descriptionKey, page.vars, language),
  };
}

/**
 * Every page × each of its own languages (and its noindex languages, MUT-692), with its URL, output file and head.
 * Throws when a page lists a language with no dictionary and no text of its own, or a text is missing.
 */
export function prerenderPlan({ termsVersions, origin, dictionaries, help = [], answers = { built: [] }, site = siteSeoPages({ answers }) }) {
  const arabic = dictionaries.ar;
  if (!arabic) throw new Error('the Arabic dictionary is missing');
  const imageAlt = homeCardAlt(arabic);
  return sitePages({ termsVersions, help, site, answers }).flatMap((page) =>
    [...page.languages, ...(page.noindexLanguages ?? [])].map((language) => {
      const urlPath = localizedPath(page.path, language);
      const head = pageHead(page, language, origin, { ...pageText(page, language, dictionaries), imageAlt });
      // A noindex page (a help page in a language it lacks) carries no structured data.
      if (!head.noindex) head.jsonLd = jsonLdFor(page.structured?.[language], { origin, language, path: page.path, email: SUPPORT_EMAIL, storeUrls: availableStoreUrls(), places: structuredPlaces(language) });
      return { page, language, urlPath, file: outputFile(urlPath), head };
    }),
  );
}

/** The store listings that are live (`config/store-links.json`, https and available only): the structured data's `sameAs`. */
export function availableStoreUrls() {
  const links = JSON.parse(readFileSync(new URL('../../config/store-links.json', import.meta.url), 'utf8'));
  return [links.ios, links.android].filter((l) => l.available && typeof l.url === 'string' && l.url.startsWith('https://')).map((l) => l.url);
}

/** The listed places (MUT-2256) as `areaServed` entries in the page's language; none until a place has 3 verified facts. */
export function structuredPlaces(language) {
  const dir = new URL('../../src/content/places/', import.meta.url);
  const today = new Date().toISOString().slice(0, 10);
  const all = readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => ({ id: n.slice(0, -5), ...JSON.parse(readFileSync(new URL(n, dir), 'utf8')) }));
  return listedPlaces(all, today).map((p) => ({ name: p.names[language], type: 'City' }));
}

/** The site origin the build used, read back from its robots.txt (written from config/hosts.json by the Vite config). */
export function originFromRobots(robots) {
  const match = /^Sitemap:\s*(https:\/\/[^/\s]+)\/sitemap\.xml\s*$/m.exec(robots);
  if (!match) throw new Error('robots.txt names no https sitemap');
  return match[1];
}

/** Whether a request the page made stays on the snapshot's own origin (telemetry and fonts included). */
export function isLocalRequest(url, localOrigin) {
  try {
    const { protocol, origin } = new URL(url);
    return origin === localOrigin || protocol === 'data:' || protocol === 'blob:';
  } catch {
    return false;
  }
}

const SHELL_ROOT = /<div id="root">[\s\S]*?<\/picture><\/div><\/div>/;

/**
 * The shell with the page's head applied, the rendered `#root` content in place of the boot splash, and the
 * page chunk's own stylesheets linked (so the text is styled before any script runs). Scripts and every other
 * head tag stay the shell's: the bundle guard keeps checking the entry graph it built.
 */
export function prerenderedHtml(shell, { rootHtml, stylesheets = [], head, preloads = [] }) {
  if (!SHELL_ROOT.test(shell)) throw new Error('the shell has no #root with the boot splash');
  if (!rootHtml.trim()) throw new Error(`${head.canonical}: rendered nothing`);
  const withHead = applyHead(shell, head);
  const linked = new Set([...withHead.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g)].map((m) => m[1]));
  const extra = stylesheets.filter((href) => href.startsWith('/') && !linked.has(href));
  const sheets = extra.map((href) => `    <link rel="stylesheet" href="${href.replace(/"/g, '&quot;')}">\n`).join('');
  const fonts = preloads.map((href) => `    <link rel="preload" as="font" type="font/otf" href="${href.replace(/"/g, '&quot;')}" crossorigin>\n`).join('');
  return withHead
    .replace('</head>', () => `${sheets}${fonts}  </head>`)
    .replace(SHELL_ROOT, () => `<div id="root" ${PRERENDERED_ATTR}="">${rootHtml}</div>`);
}

/**
 * MUT-2264: the font files to preload on a page in `language`: the Arabic body face (Thmanyah Sans Regular), which
 * the text above the fold uses, found in the built stylesheet by its name so the hashed file name needs no list.
 * Arabic pages only (the other languages' first paint does not wait for it); `[]` when the build has no such file.
 */
export function fontPreloads(css, language) {
  if (language !== 'ar') return [];
  const match = css.match(/url\(["']?(\/assets\/thmanyahsans-Regular-[^"')]+\.otf)["']?\)/);
  return match ? [match[1]] : [];
}

/** Problems with one rendered page: it must carry exactly one h1 and some text. */
export function renderedProblems(rootHtml) {
  const problems = [];
  const h1s = rootHtml.match(/<h1\b/gi)?.length ?? 0;
  if (h1s !== 1) problems.push(`has ${h1s} <h1>, expected 1`);
  const text = rootHtml.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.length < 40) problems.push('has almost no text');
  return problems;
}

/**
 * The local file URLs (src, href, srcset) a rendered page uses that the build does not have (MUT-1043): a page
 * rendered outside the client build would point at source paths that 404 once deployed. Page links are left out:
 * only paths with a file extension count.
 */
export function missingLocalUrls(rootHtml, exists) {
  const urls = new Set();
  for (const [, attr, value] of rootHtml.matchAll(/\b(src|href|srcset)="([^"]*)"/g)) {
    const candidates = attr === 'srcset' ? value.split(',').map((part) => part.trim().split(/\s+/)[0]) : [value];
    for (const url of candidates) {
      const path = url.replace(/&amp;/g, '&').split(/[?#]/)[0];
      if (path.startsWith('/') && !path.startsWith('//') && /\.[a-z0-9]+$/i.test(path)) urls.add(path);
    }
  }
  return [...urls].filter((path) => !exists(path));
}

/** Runs `worker` over `items`, at most `limit` at a time, in order of start. */
export async function inBatches(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}
