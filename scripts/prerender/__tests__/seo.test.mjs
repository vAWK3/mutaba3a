// MUT-691: the website's page registry, head tags, sitemap, robots, 404 and the prerender's pure half.
// Dependency-free: `npm run seo:test` (node --test, Node 22.18+ strips the TypeScript of the SEO modules).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HELP_LANGUAGES, LEGAL_LANGUAGES, localizedPath, splitLanguage, directionOf } from '../../../src/pages/landing/seo/languages.ts';
import { sitePages, templateOf, TEMPLATE_LANGUAGES } from '../../../src/pages/landing/seo/pages.ts';
import { alternatesOf, applyHead, headTags, httpsOrigin, pageHead } from '../../../src/pages/landing/seo/head.ts';
import { llmsEntries, llmsTxt, notFoundHtml, robotsTxt, sitemapXml } from '../../../src/pages/landing/seo/seoFiles.ts';
import {
  PRERENDERED_ATTR,
  inBatches,
  isLocalRequest,
  loadDictionary,
  originFromRobots,
  outputFile,
  prerenderPlan,
  prerenderedHtml,
  renderedProblems,
  translate,
  fontPreloads,
  readAnswersCatalog,
  readHelpSeoPages,
} from '../lib.mjs';
import { siteSeoPages } from '../../../src/pages/landing/site/siteSeo.ts';
import { POSTS, publishedPosts } from '../../../src/pages/landing/site/siteContent.ts';
import { readdirSync } from 'node:fs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ORIGIN = 'https://example.test';
const TEXT = { title: 'T', description: 'D', imageAlt: 'A' };
const page = (languages, path = '/x') => ({ path, languages, titleKey: 't', descriptionKey: 'd', inSitemap: true });
const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="stylesheet" href="/assets/index-abc.css">
    <title>متابعة</title>
    <meta property="og:title" content="old">
    <meta name="twitter:title" content="old">
  </head>
  <body>
    <div id="root"><div class="boot-splash" aria-hidden="true"><picture><source srcset="/assets/mark-dark.svg"><img src="/assets/mark.svg" alt=""></picture></div></div>
    <script type="module" src="/assets/index-abc.js"></script>
  </body>
</html>`;

test('languages: Arabic at the root, others prefixed; the prefix splits back off', () => {
  assert.equal(localizedPath('/', 'ar'), '/');
  assert.equal(localizedPath('/', 'en'), '/en/');
  assert.equal(localizedPath('/privacy', 'en'), '/en/privacy');
  assert.equal(localizedPath('/privacy', 'he'), '/he/privacy');
  assert.deepEqual(splitLanguage('/en/privacy'), { language: 'en', path: '/privacy' });
  assert.deepEqual(splitLanguage('/en'), { language: 'en', path: '/' });
  assert.deepEqual(splitLanguage('/en/'), { language: 'en', path: '/' });
  assert.deepEqual(splitLanguage('/privacy'), { language: 'ar', path: '/privacy' });
  assert.deepEqual(splitLanguage('/ar/privacy'), { language: 'ar', path: '/ar/privacy' }, '/ar/ is not ours');
  assert.deepEqual(splitLanguage('/english'), { language: 'ar', path: '/english' });
  assert.equal(directionOf('en'), 'ltr');
  assert.equal(directionOf('he'), 'rtl');
});

test('registry: the home in ar, en and he, the legal pages in ar and en; terms versions prerendered but not in the sitemap', () => {
  const pages = sitePages({ termsVersions: ['2026-10-26', '2026-10-19'] });
  assert.deepEqual(pages.map((p) => p.path), ['/', '/privacy', '/terms', '/partner-terms', '/terms/2026-10-26', '/terms/2026-10-19']);
  // MUT-2262 (ADR-695): the home speaks Hebrew too; there is no /he/privacy, /he/terms or /he/partner-terms
  for (const p of pages) assert.deepEqual([...p.languages], [...(p.path === '/' ? HELP_LANGUAGES : LEGAL_LANGUAGES)], p.path);
  assert.deepEqual(pages.filter((p) => p.inSitemap).map((p) => p.path), ['/', '/privacy', '/terms']);
  assert.deepEqual(pages[4].vars, { version: '2026-10-26' });
  assert.throws(() => sitePages({ termsVersions: ['a', 'a'] }), /listed twice/);
});

test('the home exists at /he/ (rtl, he) with reciprocal hreflang ar, en, he and x-default; /he/privacy and /he/terms do not exist (MUT-2262, ADR-695)', () => {
  const pages = sitePages({ termsVersions: ['2026-10-26'] });
  const home = pages.find((p) => p.path === '/');
  const he = pageHead(home, 'he', ORIGIN, TEXT);
  assert.equal(he.canonical, `${ORIGIN}/he/`);
  assert.equal(he.dir, 'rtl');
  assert.equal(he.language, 'he');
  assert.deepEqual(he.alternates.map((a) => a.hreflang), ['ar', 'en', 'he', 'x-default']);
  assert.equal(he.alternates.find((a) => a.hreflang === 'x-default').href, `${ORIGIN}/`);
  // Reciprocal: every version of the home lists the same set
  const sets = home.languages.map((l) => JSON.stringify(pageHead(home, l, ORIGIN, TEXT).alternates));
  assert.equal(new Set(sets).size, 1);
  assert.match(applyHead(SHELL, he), /<html lang="he" dir="rtl">/);
  // The sitemap lists /he/ and no Hebrew legal page, and the Hebrew legal addresses resolve to no template language
  const locs = [...sitemapXml(pages, ORIGIN).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.includes(`${ORIGIN}/he/`));
  assert.ok(!locs.some((loc) => /\/he\/(privacy|terms|partner-terms)/.test(loc)));
  for (const path of ['/privacy', '/terms', '/terms/:version', '/partner-terms']) assert.ok(!TEMPLATE_LANGUAGES[path].includes('he'), path);
  for (const page of pages.filter((p) => p.path !== '/')) assert.throws(() => pageHead(page, 'he', ORIGIN, TEXT), /no he version/, page.path);
  assert.deepEqual(splitLanguage('/he/'), { language: 'he', path: '/' });
});

test('templates: what main.tsx routes, and their languages (Hebrew on the home, help, tools, features and blog pages, never the legal pages; MUT-692, MUT-2020, MUT-2262)', () => {
  assert.equal(templateOf('/'), '/');
  assert.equal(templateOf('/terms/2026-10-26'), '/terms/:version');
  assert.equal(templateOf('/terms/a/b'), null);
  assert.equal(templateOf('/unknown'), null);
  for (const [template, languages] of Object.entries(TEMPLATE_LANGUAGES)) {
    assert.equal(languages.includes('he'), /^\/(help|tools|features|blog)/.test(template) || template === '/', template);
  }
});

test('hreflang: a page lists exactly its own languages plus x-default (addendum 1)', () => {
  const two = alternatesOf(page(['ar', 'en']), ORIGIN);
  assert.deepEqual(two.map((a) => a.hreflang), ['ar', 'en', 'x-default']);
  assert.deepEqual(two.map((a) => a.href), [`${ORIGIN}/x`, `${ORIGIN}/en/x`, `${ORIGIN}/x`]);
  const three = alternatesOf(page(['ar', 'en', 'he']), ORIGIN);
  assert.deepEqual(three.map((a) => a.hreflang), ['ar', 'en', 'he', 'x-default']);
  assert.equal(three[2].href, `${ORIGIN}/he/x`);
});

test('hreflang is reciprocal: every language version lists the same set', () => {
  const p = page(['ar', 'en']);
  const sets = p.languages.map((l) => JSON.stringify(pageHead(p, l, ORIGIN, TEXT).alternates));
  assert.equal(new Set(sets).size, 1);
});

test('head: canonical, lang, dir, og:locale per language; throws on a missing language, text or bad origin', () => {
  const p = page(['ar', 'en'], '/privacy');
  const en = pageHead(p, 'en', ORIGIN, TEXT);
  assert.equal(en.canonical, `${ORIGIN}/en/privacy`);
  assert.equal(en.dir, 'ltr');
  assert.deepEqual(en.og.find(([k]) => k === 'og:locale'), ['og:locale', 'en_US']);
  assert.deepEqual(en.og.filter(([k]) => k === 'og:locale:alternate'), [['og:locale:alternate', 'ar_AR']]);
  assert.deepEqual(en.og.find(([k]) => k === 'og:site_name'), ['og:site_name', 'MTB3A']);
  assert.deepEqual(en.jsonLd, []);
  const ar = pageHead(p, 'ar', ORIGIN, TEXT);
  assert.equal(ar.canonical, `${ORIGIN}/privacy`);
  assert.equal(ar.dir, 'rtl');
  assert.throws(() => pageHead(p, 'he', ORIGIN, TEXT), /no he version/);
  assert.throws(() => pageHead(p, 'en', ORIGIN, { ...TEXT, description: ' ' }), /title and a description/);
  assert.throws(() => httpsOrigin('http://example.test'), /https origin/);
  assert.throws(() => httpsOrigin('https://example.test/path'), /https origin/);
  assert.equal(httpsOrigin('https://example.test/'), ORIGIN);
});

test('applyHead: sets lang/dir and title, replaces old card tags, escapes text', () => {
  const head = pageHead(page(['ar', 'en'], '/'), 'en', ORIGIN, { title: 'A "$&" <b>', description: 'd & e', imageAlt: 'x' });
  const html = applyHead(SHELL, head);
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /<title>A &quot;\$&amp;&quot; &lt;b&gt;<\/title>/);
  assert.equal((html.match(/property="og:title"/g) ?? []).length, 1);
  assert.equal((html.match(/name="twitter:title"/g) ?? []).length, 1);
  assert.ok(!html.includes('content="old"'));
  assert.match(html, /<meta name="description" content="d &amp; e">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/example.test\/en\/">/);
  assert.equal(headTags(head).filter((t) => t.includes('hreflang')).length, 3);
  // Applying twice gives the same page: nothing piles up
  assert.equal(applyHead(html, head), html);
});

test('sitemap: in-sitemap pages once per language, each with its alternates, XML-escaped', () => {
  const pages = [page(['ar', 'en'], '/'), { ...page(['ar', 'en'], '/a&b') }, { ...page(['ar', 'en'], '/hidden'), inSitemap: false }];
  const xml = sitemapXml(pages, ORIGIN);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /xmlns:xhtml="http:\/\/www.w3.org\/1999\/xhtml"/);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, [`${ORIGIN}/`, `${ORIGIN}/en/`, `${ORIGIN}/a&amp;b`, `${ORIGIN}/en/a&amp;b`]);
  assert.equal((xml.match(/hreflang="x-default"/g) ?? []).length, 4);
  assert.ok(!xml.includes('hidden'));
});

test('robots: allows crawling and names the sitemap; the prerender reads the origin back from it', () => {
  const robots = robotsTxt(ORIGIN);
  assert.match(robots, /^User-agent: \*\nAllow: \/\n/);
  assert.match(robots, /^Sitemap: https:\/\/example.test\/sitemap.xml$/m);
  assert.equal(originFromRobots(robots), ORIGIN);
  assert.throws(() => originFromRobots('User-agent: *'), /no https sitemap/);
});

test('404 page: a link home per language, Arabic first, no script, noindex', () => {
  const html = notFoundHtml(
    [
      { language: 'ar', dir: 'rtl', title: 'غير موجودة', home: 'الرئيسية' },
      { language: 'en', dir: 'ltr', title: 'Not found', home: 'Home' },
    ],
    'متابعة',
  );
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /<a href="\/">الرئيسية<\/a>/);
  assert.match(html, /<a href="\/en\/">Home<\/a>/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.ok(!/<script/i.test(html));
  assert.ok(html.indexOf('lang="ar"') < html.indexOf('lang="en"'));
});

test('dictionaries: every landing page has a title and description in each of its languages (the home in Hebrew too)', () => {
  const dir = join(ROOT, 'src/lib/i18n/translations');
  // MUT-2262: the home is also written in Hebrew, so its title and description come from the Hebrew dictionary
  const dictionaries = { ar: loadDictionary(dir, 'ar'), en: loadDictionary(dir, 'en'), he: loadDictionary(dir, 'he') };
  const plan = prerenderPlan({ termsVersions: ['2026-10-26'], origin: ORIGIN, dictionaries, site: [] });
  assert.equal(plan.length, 11);
  const files = plan.map((p) => p.file);
  assert.deepEqual(files, [
    'index.html', 'en/index.html', 'he/index.html', 'privacy.html', 'en/privacy.html', 'terms.html', 'en/terms.html', 'partner-terms.html', 'en/partner-terms.html', 'terms/2026-10-26.html', 'en/terms/2026-10-26.html',
  ]);
  const version = plan.find((p) => p.urlPath === '/en/terms/2026-10-26');
  assert.match(version.head.title, /2026-10-26/);
  for (const { head } of plan) {
    assert.ok(head.title && head.description, head.canonical);
    // Basel's rules for ar/en copy: no country name, no prices
    assert.ok(!/israel|إسرائيل|₪|\$\d/i.test(`${head.title} ${head.description}`), head.canonical);
  }
  assert.throws(() => prerenderPlan({ termsVersions: [], origin: ORIGIN, dictionaries: { ar: dictionaries.ar, he: dictionaries.he } }), /no dictionary/);
});

test('translate: fills placeholders; a missing key throws', () => {
  const dictionary = { a: { b: 'v {version}' } };
  assert.equal(translate(dictionary, 'a.b', { version: '1' }), 'v 1');
  assert.throws(() => translate(dictionary, 'a.c', {}, 'en'), /en: no text for "a.c"/);
});

test('outputFile: pages as <path>.html, homes as index.html, no escaping the dist', () => {
  assert.equal(outputFile('/'), 'index.html');
  assert.equal(outputFile('/en/'), 'en/index.html');
  assert.equal(outputFile('/privacy'), 'privacy.html');
  assert.equal(outputFile('/en/terms/2026-10-26'), 'en/terms/2026-10-26.html');
  assert.throws(() => outputFile('/../x'), /bad page path/);
  assert.throws(() => outputFile('x'), /bad page path/);
});

test('isLocalRequest: only the snapshot origin, data: and blob:', () => {
  const local = 'http://127.0.0.1:4100';
  assert.ok(isLocalRequest(`${local}/assets/a.js`, local));
  assert.ok(isLocalRequest('data:image/png;base64,AA', local));
  assert.ok(!isLocalRequest('https://eu.i.posthog.com/e', local));
  assert.ok(!isLocalRequest('https://challenges.cloudflare.com/x', local));
  assert.ok(!isLocalRequest('http://127.0.0.1:9999/', local));
  assert.ok(!isLocalRequest('not a url', local));
});

test('prerenderedHtml: the rendered root replaces the splash, head applied, chunk stylesheets linked once, scripts kept', () => {
  const head = pageHead(page(['ar', 'en'], '/'), 'ar', ORIGIN, TEXT);
  const html = prerenderedHtml(SHELL, {
    rootHtml: '<main><h1>سجّلها قبل أن تنساها</h1><p>text</p></main>',
    stylesheets: ['/assets/index-abc.css', '/assets/LandingPage-x.css', 'https://cdn.example/x.css'],
    head,
  });
  assert.match(html, new RegExp(`<div id="root" ${PRERENDERED_ATTR}=""><main><h1>`));
  assert.ok(!html.includes('boot-splash'));
  assert.equal((html.match(/index-abc\.css/g) ?? []).length, 1);
  assert.match(html, /<link rel="stylesheet" href="\/assets\/LandingPage-x.css">/);
  assert.ok(!html.includes('cdn.example'));
  assert.match(html, /<script type="module" src="\/assets\/index-abc.js"><\/script>/);
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.throws(() => prerenderedHtml('<html><head><title></title></head><body></body></html>', { rootHtml: 'x', head }), /boot splash/);
  assert.throws(() => prerenderedHtml(SHELL, { rootHtml: '  ', head }), /rendered nothing/);
});

test('renderedProblems: exactly one h1 and real text', () => {
  assert.deepEqual(renderedProblems(`<h1>Title</h1><p>${'word '.repeat(20)}</p>`), []);
  assert.deepEqual(renderedProblems('<p>no heading at all, but quite a lot of words here to read</p>'), ['has 0 <h1>, expected 1']);
  assert.deepEqual(renderedProblems('<h1>a</h1><h1>b</h1>'), ['has 2 <h1>, expected 1', 'has almost no text']);
});

test('inBatches: runs every item, never more than the limit at once, results in order', async () => {
  let running = 0;
  let peak = 0;
  const results = await inBatches([1, 2, 3, 4, 5], 2, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    return n * 2;
  });
  assert.deepEqual(results, [2, 4, 6, 8, 10]);
  assert.equal(peak, 2);
});

test('netlify.toml: no SPA fallback, so unknown paths get the 404 page (D3)', () => {
  const toml = readFileSync(join(ROOT, 'netlify.toml'), 'utf8');
  assert.ok(!/from\s*=\s*"\/\*"/.test(toml), 'a /* rule would answer every path');
  assert.ok(!/to\s*=\s*"\/index\.html"/.test(toml));
});

test('package.json: build:web prerenders after the Vite build', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts['build:web'], /vite build --mode web && tsx scripts\/prerender-web\.mjs$/);
});

test('serve-dist: resolves like Netlify with no SPA fallback (file, .html, index.html, else 404.html)', async () => {
  const { resolveStatic } = await import('../serve-dist.mjs');
  const dist = '/d';
  const files = new Set(['/d/index.html', '/d/privacy.html', '/d/en/index.html', '/d/en/privacy.html', '/d/robots.txt', '/d/404.html', '/d/terms.html']);
  const isFile = (file) => files.has(file);
  assert.deepEqual(resolveStatic(dist, '/', isFile), { file: '/d/index.html', status: 200 });
  assert.deepEqual(resolveStatic(dist, '/privacy?x=1', isFile), { file: '/d/privacy.html', status: 200 });
  assert.deepEqual(resolveStatic(dist, '/en/', isFile), { file: '/d/en/index.html', status: 200 });
  assert.deepEqual(resolveStatic(dist, '/en', isFile), { file: '/d/en/index.html', status: 200 });
  assert.deepEqual(resolveStatic(dist, '/en/privacy', isFile), { file: '/d/en/privacy.html', status: 200 });
  assert.deepEqual(resolveStatic(dist, '/robots.txt', isFile), { file: '/d/robots.txt', status: 200 });
  assert.deepEqual(resolveStatic(dist, '/nope', isFile), { file: '/d/404.html', status: 404 });
  assert.deepEqual(resolveStatic(dist, '/../etc/passwd', isFile), { file: '/d/404.html', status: 404 });
  assert.deepEqual(resolveStatic(dist, '/%E0%A4%A', isFile), { file: '/d/404.html', status: 404 });
});

// MUT-2019: llms.txt and the sitemap are two outputs of one registry.
const LLMS_PAGES = sitePages({ termsVersions: ['2026-10-26'] });
const sitemapUrls = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();

test('llms.txt lists exactly the sitemap pages, in the languages they have', () => {
  const listed = llmsEntries(LLMS_PAGES, ORIGIN).map((e) => e.url).sort();
  assert.deepEqual(listed, sitemapUrls(sitemapXml(LLMS_PAGES, ORIGIN)));
  assert.ok(listed.length > 0);
});

test('llms.txt: a sitemap page that does not opt in, or an opted-in page outside the sitemap, fails', () => {
  const missing = [...LLMS_PAGES, { path: '/new', languages: ['ar'], titleKey: 't', descriptionKey: 'd', inSitemap: true }];
  assert.notDeepEqual(llmsEntries(missing, ORIGIN).map((e) => e.url).sort(), sitemapUrls(sitemapXml(missing, ORIGIN)));
  const extra = [...LLMS_PAGES, { path: '/draft', languages: ['ar'], text: { ar: { title: 'T', description: 'D' } }, inSitemap: false, llms: { section: 'help' } }];
  assert.notDeepEqual(llmsEntries(extra, ORIGIN).map((e) => e.url).sort(), sitemapUrls(sitemapXml(extra, ORIGIN)));
});

test('llms.txt: the title, one summary line per language (ar, he, en), sections with title, url and note, canonical urls only', () => {
  const text = llmsTxt(LLMS_PAGES, ORIGIN);
  assert.match(text, /^# MTB3A\n\n> .+\n> .+\n> .+\n\n## Product\n\n- \[/);
  const summaries = text.split('\n').filter((l) => l.startsWith('> '));
  assert.equal(summaries.length, 3);
  assert.match(summaries[0], /[\u0600-\u06FF]/);
  assert.match(summaries[1], /[\u0590-\u05FF]/);
  for (const line of text.split('\n').filter((l) => l.startsWith('- '))) assert.match(line, /^- \[[^\]]+\]\(https:\/\/example\.test\/[^)\s]*\): \S/);
  assert.ok(!text.includes('/terms/2026-10-26'), 'a frozen terms version is not listed');
  assert.ok(!text.includes('partner-terms'), 'a page outside the sitemap is not listed');
  assert.ok(text.endsWith('\n'));
});

test('llms.txt: a page with no title or note in a language it has throws', () => {
  assert.throws(() => llmsEntries([{ path: '/x', languages: ['ar'], titleKey: 't', descriptionKey: 'd', inSitemap: true, llms: { section: 'help' } }], ORIGIN), /no ar title and note/);
});

// MUT-2263 (ADR-660 d4): the AI and search bots are named in robots.txt, all allowed, with one description everywhere.
import { CRAWLER_GROUPS } from '../../../src/pages/landing/seo/seoFiles.ts';
import { crawlerProblems, CRAWLER_AGENTS } from '../crawlerCheck.mjs';
import { ENTITY_DESCRIPTION } from '../../../src/content/entity.ts';

test('robots.txt names the search, user-fetch and training bots, each allowed, after the catch-all group', () => {
  const robots = robotsTxt(ORIGIN);
  assert.match(robots, /^User-agent: \*\nAllow: \/\n/);
  const named = [...robots.matchAll(/^User-agent: (?!\*)(.+)$/gm)].map((m) => m[1]);
  for (const agent of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'Claude-SearchBot', 'Claude-User', 'Applebot', 'GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot']) {
    assert.ok(named.includes(agent), `${agent} is named`);
  }
  assert.doesNotMatch(robots, /Disallow:\s*\S/);
  assert.equal(CRAWLER_GROUPS.flatMap((g) => g.agents).length, named.length);
  assert.equal((robots.match(/^Allow: \/$/gm) ?? []).length, CRAWLER_GROUPS.length + 1);
});

test('crawler check: a 200 with the site content passes; a block, a 403 or a challenge page fails', () => {
  const ctx = { agent: 'OAI-SearchBot', path: '/', text: '<h1' };
  assert.deepEqual(crawlerProblems(ctx, { status: 200, body: '<html><h1>x</h1>' }), []);
  assert.match(crawlerProblems(ctx, { status: 403, body: '' })[0], /status 403/);
  assert.match(crawlerProblems(ctx, { status: 200, body: '<title>Just a moment...</title>' })[0], /challenge/);
  assert.match(crawlerProblems(ctx, { status: 200, body: 'hello' })[0], /without/);
  assert.equal(CRAWLER_AGENTS.length, 4);
});

test('one entity description in three languages feeds llms.txt; no "compliant", "certified" or Israel in Arabic or English', () => {
  const txt = llmsTxt(LLMS_PAGES, ORIGIN);
  for (const language of ['ar', 'he', 'en']) assert.ok(txt.includes(`> ${ENTITY_DESCRIPTION[language]}`));
  assert.doesNotMatch(`${ENTITY_DESCRIPTION.en} ${ENTITY_DESCRIPTION.ar}`, /compliant|certified|Israel|إسرائيل|معتمد/i);
  assert.doesNotMatch(ENTITY_DESCRIPTION.ar, /شوطف/);
});

// MUT-2264: IndexNow, the speed budget and the no-redirect-by-visitor rule
import { mkdtempSync, writeFileSync as writeTmp, readFileSync as readTmp } from 'node:fs';
import { tmpdir } from 'node:os';
import { indexNowPayload, readKey, sitemapUrls as indexNowUrls } from '../indexnow.mjs';
import { budgetProblems } from '../speedBudget.mjs';

test('indexnow: the key file is served from public and names itself; the payload keeps only the site host', () => {
  const key = readKey(new URL('../../../public/', import.meta.url).pathname);
  assert.match(key, /^[0-9a-f]{32}$/);
  const xml = '<urlset><url><loc>https://example.test/a?x=1&amp;y=2</loc></url><url><loc>https://example.test/a?x=1&amp;y=2</loc></url><url><loc>https://other.test/b</loc></url></urlset>';
  assert.deepEqual(indexNowUrls(xml), ['https://example.test/a?x=1&y=2', 'https://other.test/b']);
  const payload = indexNowPayload({ host: 'example.test', key, urls: indexNowUrls(xml) });
  assert.deepEqual(payload.urlList, ['https://example.test/a?x=1&y=2']);
  assert.equal(payload.keyLocation, `https://example.test/${key}.txt`);
  assert.throws(() => indexNowPayload({ host: 'nowhere.test', key, urls: ['https://example.test/'] }), /no URL on the site host/);
  const dir = mkdtempSync(join(tmpdir(), 'indexnow-'));
  writeTmp(join(dir, `${key}.txt`), 'something else');
  assert.throws(() => readKey(dir), /its own name/);
});

test('speed budget: LCP, CLS and TBT over their limit are named; a missing metric fails', () => {
  const budget = JSON.parse(readTmp(new URL('../../../config/speed-budget.json', import.meta.url), 'utf8'));
  const audits = { 'largest-contentful-paint': { numericValue: 2400 }, 'cumulative-layout-shift': { numericValue: 0.05 }, 'total-blocking-time': { numericValue: 150 } };
  assert.deepEqual(budgetProblems({ audits }, budget), []);
  assert.match(budgetProblems({ audits: { ...audits, 'largest-contentful-paint': { numericValue: 2600 } } }, budget)[0], /largest-contentful-paint: 2600 over 2500/);
  assert.match(budgetProblems({ audits: {} }, budget)[0], /not in the report/);
});

test('no redirect depends on the visitor: netlify.toml and the redirect files have no Language, Country or geo condition (ADR-377)', () => {
  const toml = readTmp(new URL('../../../netlify.toml', import.meta.url), 'utf8');
  assert.ok(!/conditions\s*=|Language\s*=|Country\s*=/i.test(toml), 'a visitor condition on a redirect');
  assert.ok(!/accept-language/i.test(toml));
});

// MUT-2264 verification: the registry-wide checks the acceptance criteria name

/** Every page of the real registry: help, tools, features, blog (a reviewed sample post) and the answers bank. */
function realRegistry() {
  const post = { ...POSTS[0], reviewer: { name: 'A. Accountant', role: { ar: 'محاسب', en: 'Accountant', he: 'רואה חשבון' } }, lastReviewedOn: '2026-12-18' };
  const answers = readAnswersCatalog(join(ROOT, 'src/content/answers'));
  const help = readHelpSeoPages(join(ROOT, 'src/content/help'));
  return sitePages({ termsVersions: ['2026-10-26'], help, answers, site: siteSeoPages({ posts: publishedPosts([post]), answers }) });
}

test('hreflang across the registry: a page lists exactly its own languages plus x-default, every version lists the same set, a page without Hebrew names no /he/ (MUT-2264)', () => {
  const pages = realRegistry();
  assert.ok(pages.some((p) => p.languages.includes('he') && p.path !== '/'), 'Hebrew pages beyond the home exist');
  assert.ok(pages.some((p) => !p.languages.includes('he')), 'a page without Hebrew exists');
  for (const p of pages) {
    const sets = new Set();
    for (const language of p.languages) {
      const head = pageHead(p, language, ORIGIN, TEXT);
      sets.add(JSON.stringify(head.alternates));
      assert.deepEqual(head.alternates.map((a) => a.hreflang), [...p.languages, 'x-default'], `${p.path} ${language}`);
      assert.equal(head.canonical, `${ORIGIN}${localizedPath(p.path, language)}`, `${p.path} ${language}`);
      assert.equal(head.dir, 'rtl' === directionOf(language) ? 'rtl' : 'ltr');
      for (const a of head.alternates) assert.ok(!(a.hreflang === 'he' && !p.languages.includes('he')), `${p.path} names he`);
      assert.equal(head.alternates.find((a) => a.hreflang === 'x-default').href, `${ORIGIN}${localizedPath(p.path, 'ar')}`, p.path);
    }
    assert.equal(sets.size, 1, `${p.path} versions disagree`);
    if (!p.languages.includes('he')) assert.ok(!sitemapXml([p], ORIGIN).includes('/he/'), p.path);
  }
});

test('sitemap lastmod: the content date, a real YYYY-MM-DD no later than today, omitted when the page has none (MUT-2264)', () => {
  const pages = realRegistry();
  const today = new Date().toISOString().slice(0, 10);
  const xml = sitemapXml(pages, ORIGIN);
  const dated = pages.filter((p) => p.inSitemap && p.lastmod);
  for (const p of dated) {
    assert.match(p.lastmod, /^\d{4}-\d{2}-\d{2}$/, p.path);
    assert.ok(p.lastmod <= today, `${p.path} lastmod ${p.lastmod} is in the future`);
  }
  // The sample post is dated by its own review (not the build), the home by its newest answer review, help pages by their reviews
  assert.equal(pages.find((p) => p.path === `/blog/${POSTS[0].slug}`).lastmod, '2026-12-18');
  assert.ok(pages.find((p) => p.path === '/').lastmod, 'the home has answers, so a lastmod');
  assert.ok(pages.filter((p) => p.path.startsWith('/help/')).some((p) => p.lastmod), 'a help page carries its review date');
  // Each dated page: one lastmod per language URL, equal to its content date; an undated page: none
  const count = (xml.match(/<lastmod>/g) ?? []).length;
  assert.equal(count, dated.reduce((n, p) => n + p.languages.length, 0));
  assert.ok(!xml.includes(today) || dated.some((p) => p.lastmod === today), 'build-day date appears only as a content date');
  const undated = pages.find((p) => p.inSitemap && !p.lastmod);
  assert.ok(undated && !sitemapXml([undated], ORIGIN).includes('<lastmod>'));
});

test('the Arabic body face is preloaded on Arabic pages only, found by name in the built stylesheet (MUT-2264)', () => {
  const css = '@font-face{src:url(/assets/thmanyahsans-Regular-AbC123.otf) format("opentype")}@font-face{src:url(/assets/thmanyahsans-Bold-xx.otf)}';
  assert.deepEqual(fontPreloads(css, 'ar'), ['/assets/thmanyahsans-Regular-AbC123.otf']);
  assert.deepEqual(fontPreloads(css, 'en'), []);
  assert.deepEqual(fontPreloads(css, 'he'), []);
  assert.deepEqual(fontPreloads('body{}', 'ar'), []);
  const head = pageHead(page(['ar', 'en'], '/'), 'ar', ORIGIN, TEXT);
  const html = prerenderedHtml(SHELL, { rootHtml: '<main><h1>سجّلها قبل أن تنساها</h1><p>text</p></main>', head, preloads: ['/assets/thmanyahsans-Regular-AbC123.otf'] });
  assert.match(html, /<link rel="preload" as="font" type="font\/otf" href="\/assets\/thmanyahsans-Regular-AbC123\.otf" crossorigin>/);
});

test('the calculators load after first paint: the entry imports no site page or calculator statically (MUT-2264)', () => {
  const main = readFileSync(join(ROOT, 'src/main.tsx'), 'utf8');
  assert.ok(!/^import[^\n]*(Calculators|SitePages|siteContent)/m.test(main), 'a static import of the site pages in the entry');
  assert.match(main, /loadSitePages/);
  assert.match(main, /import\(['"]\.\/pages\/landing\/site\/SitePages['"]\)|loadSitePages\s*=/);
});

test('no redirect depends on the visitor anywhere: netlify.toml, edge functions and redirect files (MUT-2264, ADR-377)', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(join(ROOT, 'netlify'));
  for (const name of ['public/_redirects', 'public/_headers']) if (existsSync(join(ROOT, name))) files.push(join(ROOT, name));
  for (const file of files) {
    const body = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.ok(!/accept-language|context\.geo|x-nf-geo|cf-ipcountry|x-country|navigator\.language/i.test(body), `${file} reads the visitor's language or country`);
    assert.ok(!/Response\.redirect|status:\s*30[1278]/.test(body), `${file} redirects from code`);
  }
  assert.ok(files.length > 0);
  // The site's own code does not send a visitor to another language either
  const main = readFileSync(join(ROOT, 'src/main.tsx'), 'utf8');
  assert.ok(!/navigator\.languages?\b/.test(main));
});

test('IndexNow: the operator step is written down and the speed budget names the three pages (MUT-2264)', () => {
  const doc = readFileSync(join(ROOT, 'docs/operations/before-release.md'), 'utf8');
  assert.match(doc, /MUT-2264: tell Bing the site changed \(IndexNow\)/);
  assert.match(doc, /node scripts\/indexnow\.mjs --dry/);
  const budget = JSON.parse(readFileSync(join(ROOT, 'config/speed-budget.json'), 'utf8'));
  assert.deepEqual(budget.pages, ['/', '/tools/vat-calculator', '/features']);
  assert.deepEqual(budget.metrics, { 'largest-contentful-paint': 2500, 'cumulative-layout-shift': 0.1, 'total-blocking-time': 200 });
});
