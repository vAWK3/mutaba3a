// MUT-691 (D1, step 4): the pure half of the build-time prerender. Dependency-free: Node's own modules and
// the website's pure SEO modules (src/pages/landing/seo, type-stripped by Node 22.18+), so `node --test` runs
// it with nothing installed. The browser half is scripts/prerender-web.mjs.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { localizedPath } from '../../src/pages/landing/seo/languages.ts';
import { applyHead, cardImageAlt, pageHead } from '../../src/pages/landing/seo/head.ts';
import { sitePages } from '../../src/pages/landing/seo/pages.ts';
import { outputFile } from '../../src/pages/landing/seo/seoFiles.ts';

export { outputFile };

/** The attribute a prerendered page's #root carries: main.tsx loads its chunk before mounting, the bundle guard checks its head. */
export const PRERENDERED_ATTR = 'data-prerendered';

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

/**
 * Every page × each of its own languages, with its URL, output file and head. Throws when a page lists a
 * language with no dictionary, or a text is missing.
 */
export function prerenderPlan({ termsVersions, origin, dictionaries }) {
  const arabic = dictionaries.ar;
  if (!arabic) throw new Error('the Arabic dictionary is missing');
  const imageAlt = homeCardAlt(arabic);
  return sitePages({ termsVersions }).flatMap((page) =>
    page.languages.map((language) => {
      const dictionary = dictionaries[language];
      if (!dictionary) throw new Error(`${page.path} lists ${language}, which has no dictionary`);
      const urlPath = localizedPath(page.path, language);
      const head = pageHead(page, language, origin, {
        title: translate(dictionary, page.titleKey, page.vars, language),
        description: translate(dictionary, page.descriptionKey, page.vars, language),
        imageAlt,
      });
      return { page, language, urlPath, file: outputFile(urlPath), head };
    }),
  );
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
export function prerenderedHtml(shell, { rootHtml, stylesheets = [], head }) {
  if (!SHELL_ROOT.test(shell)) throw new Error('the shell has no #root with the boot splash');
  if (!rootHtml.trim()) throw new Error(`${head.canonical}: rendered nothing`);
  const withHead = applyHead(shell, head);
  const linked = new Set([...withHead.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g)].map((m) => m[1]));
  const extra = stylesheets.filter((href) => href.startsWith('/') && !linked.has(href));
  const sheets = extra.map((href) => `    <link rel="stylesheet" href="${href.replace(/"/g, '&quot;')}">\n`).join('');
  return withHead
    .replace('</head>', () => `${sheets}  </head>`)
    .replace(SHELL_ROOT, () => `<div id="root" ${PRERENDERED_ATTR}="">${rootHtml}</div>`);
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
