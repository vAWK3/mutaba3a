// MUT-691 (D1, step 4): after `vite build --mode web`, write every website page as real HTML.
//
//   tsx scripts/prerender-web.mjs [--dist dist-web]   (npm run build:web runs it; plain node 22.18+ works too)
//
// Serves the dist on 127.0.0.1 (ADR-236: nothing sends telemetry off the production host), opens each registry
// page in each of its languages in headless Chromium (Playwright, already used by release QA), and writes its
// stylesheets, and writes the page's #root as React renders it on the server (src/entry-web-server.tsx, loaded
// through Vite) into the built shell with the page's own head (scripts/prerender/lib.mjs). Then it opens every
// written page and checks the browser hydrates it without re-rendering (MUT-1043). Fails the build when a page
// renders no text, has other than one h1, makes any request off the local origin, or does not hydrate.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PRERENDERED_ATTR,
  inBatches,
  isLocalRequest,
  loadDictionary,
  originFromRobots,
  MOUNT_ATTR,
  missingLocalUrls,
  prerenderPlan,
  prerenderedHtml,
  fontPreloads,
  readAnswersCatalog,
  readHelpSeoPages,
  checkHelpReview,
  renderedProblems,
} from './prerender/lib.mjs';
import { TYPES } from './prerender/serve-dist.mjs';
import { build as viteBuild } from 'vite';
import { SITE_LANGUAGES } from '../src/pages/landing/seo/languages.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distFlag = process.argv.indexOf('--dist');
const DIST = resolve(ROOT, distFlag === -1 ? 'dist-web' : process.argv[distFlag + 1]);
const CONCURRENCY = 3;
const PAGE_TIMEOUT_MS = 30_000;


function fail(message) {
  console.error(`prerender: ${message}`);
  process.exit(1);
}

if (!existsSync(join(DIST, 'index.html'))) fail(`${DIST}/index.html is missing; run vite build --mode web first`);
const shell = readFileSync(join(DIST, 'index.html'), 'utf8');
if (shell.includes(PRERENDERED_ATTR)) fail(`${DIST} is already prerendered; build it again`);

const origin = originFromRobots(readFileSync(join(DIST, 'robots.txt'), 'utf8'));
const termsVersions = JSON.parse(readFileSync(join(DIST, 'legal/terms-versions.json'), 'utf8')).versions.map(({ version }) => version);
const translationsDir = join(ROOT, 'src/lib/i18n/translations');
const dictionaries = Object.fromEntries(
  SITE_LANGUAGES.map((language) => [language, loadDictionary(translationsDir, language)]).filter(([, dictionary]) => dictionary),
);
// MUT-692: the help centre's published pages (drafts too in the QA build, VITE_HELP_DRAFTS=1)
const help = readHelpSeoPages(join(ROOT, 'src/content/help'));
// MUT-698: a published page that cites a rule needs a review in the last 6 months + 30 days (override: HELP_REVIEW_OVERRIDE=MUT-123)
const review = checkHelpReview(join(ROOT, 'src/content/help'));
if (review.overrideUsed) console.warn(`help-review: OVERRIDE ${review.override} used for this build; overdue tax pages ship unreviewed`);
if (!review.ok) fail(`help-review:\n  - ${review.failures.join('\n  - ')}\n(record the review in src/content/help/reviews.json, or set HELP_REVIEW_OVERRIDE=<ticket> for one urgent release)`);
// MUT-2254: the answers bank; a draft, or a tax answer without its named reviewer, is not built
const answers = readAnswersCatalog(join(ROOT, 'src/content/answers'));
const plan = prerenderPlan({ termsVersions, origin, dictionaries, help, answers });

// MUT-1043: the server render of each page, built in the same mode as the client so its asset URLs are the dist's
const SSR_DIR = join(ROOT, 'dist-web-ssr');
let renderWebsitePage;
try {
  await viteBuild({
    root: ROOT,
    mode: 'web',
    logLevel: 'error',
    publicDir: false,
    build: { ssr: 'src/entry-web-server.tsx', outDir: SSR_DIR, emptyOutDir: true },
  });
  ({ renderWebsitePage } = await import(pathToFileURL(join(SSR_DIR, 'entry-web-server.js')).href));
} catch (error) {
  fail(`the server render did not build: ${error instanceof Error ? error.message : String(error)}`);
}

/** Pages already written, served as Netlify would serve their files during the hydration check. */
const written = new Map();

/**
 * The dist as Netlify would serve it, except that a path with no file gets the shell (the snapshot needs the app)
 * until its page is written.
 */
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname);
  if (written.has(path)) {
    res.writeHead(200, { 'Content-Type': TYPES['.html'] });
    res.end(written.get(path));
    return;
  }
  const file = resolve(DIST, `.${path}`);
  const inside = file === DIST || file.startsWith(DIST + sep);
  if (inside && existsSync(file) && statSync(file).isFile() && path !== '/index.html') {
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES['.html'] });
  res.end(shell);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const localOrigin = `http://127.0.0.1:${server.address().port}`;

let chromium;
try {
  ({ chromium } = await import('@playwright/test'));
} catch {
  server.close();
  fail('Playwright is not installed (npm ci); the website cannot ship without its prerendered pages');
}

const browser = await chromium.launch();
const offOrigin = new Set();
const problems = [];
try {
  await inBatches(plan, CONCURRENCY, async ({ urlPath, file, head, language }) => {
    // A fresh context per page: no stored language, no cookies, light colours, no service worker
    const context = await browser.newContext({ colorScheme: 'light', serviceWorkers: 'block', locale: head.language });
    try {
      await context.route('**/*', (route) => {
        const url = route.request().url();
        if (isLocalRequest(url, localOrigin)) return route.continue();
        // The signup door check (MUT-369) asks the portal which doors are open; blocked, it reads closed, which is the prerendered page.
        // The partner terms page asks the API whether the terms are final (MUT-1065); blocked, it shows the draft line.
        // The landing asks for the plans' prices (MUT-365); blocked, it shows no prices until the browser asks.
        if (['/v1/self-service', '/v1/partner-terms', '/v1/plans'].includes(new URL(url).pathname)) return route.abort('blockedbyclient');
        offOrigin.add(`${urlPath} → ${url}`);
        return route.abort('blockedbyclient');
      });
      const page = await context.newPage();
      await page.goto(`${localOrigin}${urlPath}`, { waitUntil: 'networkidle', timeout: PAGE_TIMEOUT_MS });
      await page.waitForFunction(
        () => document.querySelector('#root h1') !== null && document.querySelector('#root [aria-busy="true"]') === null,
        undefined,
        { timeout: PAGE_TIMEOUT_MS },
      );
      const stylesheets = await page.evaluate(() =>
        [...document.querySelectorAll('link[rel="stylesheet"]')].map((link) => new URL(link.href).pathname),
      );
      const rootHtml = renderWebsitePage(urlPath);
      for (const problem of renderedProblems(rootHtml)) problems.push(`${urlPath} ${problem}`);
      for (const url of missingLocalUrls(rootHtml, (path) => existsSync(join(DIST, path)))) problems.push(`${urlPath} links ${url}, which the build does not have`);
      const css = stylesheets.map((href) => (existsSync(join(DIST, href)) ? readFileSync(join(DIST, href), 'utf8') : '')).join('\n');
      const html = prerenderedHtml(shell, { rootHtml, stylesheets, head, preloads: fontPreloads(css, language) });
      const out = join(DIST, file);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, html);
      written.set(urlPath, html);
    } catch (error) {
      problems.push(`${urlPath}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await context.close();
    }
  });
  // MUT-1043: each written page as a first visitor gets it must hydrate, not re-render
  await inBatches(plan.filter(({ urlPath }) => written.has(urlPath)), CONCURRENCY, async ({ urlPath, head }) => {
    const context = await browser.newContext({ colorScheme: 'light', serviceWorkers: 'block', locale: head.language });
    try {
      await context.route('**/*', (route) => (isLocalRequest(route.request().url(), localOrigin) ? route.continue() : route.abort('blockedbyclient')));
      const page = await context.newPage();
      await page.goto(`${localOrigin}${urlPath}`, { waitUntil: 'networkidle', timeout: PAGE_TIMEOUT_MS });
      const mount = await page
        .waitForFunction((attr) => document.getElementById('root')?.getAttribute(attr), MOUNT_ATTR, { timeout: PAGE_TIMEOUT_MS })
        .then((handle) => handle.jsonValue());
      if (mount !== 'hydrated') problems.push(`${urlPath} did not hydrate (${mount})`);
    } catch (error) {
      problems.push(`${urlPath} hydration check: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await context.close();
    }
  });
} finally {
  await browser.close();
  server.close();
}

for (const request of offOrigin) problems.push(`requested an outside origin: ${request}`);
if (problems.length > 0) fail(`\n  - ${problems.join('\n  - ')}`);
console.log(`prerender: ${plan.length} pages written to ${DIST} (${[...new Set(plan.map((p) => p.language))].join(', ')})`);
