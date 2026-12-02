// MUT-693: structured data per page type, and its wiring into the registry and the prerender plan.
// Dependency-free: `npm run seo:test` (node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonLdFor } from '../../../src/pages/landing/seo/jsonLd.ts';
import { headTags } from '../../../src/pages/landing/seo/head.ts';
import { firstReviewedOf, helpCatalog } from '../../../src/content/help/catalog.ts';
import { helpSeoPages } from '../../../src/pages/landing/help/helpSeo.ts';
import { loadDictionary, prerenderPlan, readHelpCatalog } from '../lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ORIGIN = 'https://example.test';
const EMAIL = 'help@example.test';
const ctx = (over = {}) => ({ origin: ORIGIN, language: 'en', path: '/help/x', email: EMAIL, ...over });
const types = (blocks) => blocks.map((b) => b['@type']);

test('home: Organization and WebSite, no breadcrumbs', () => {
  const blocks = jsonLdFor({ kind: 'home' }, ctx({ path: '/', language: 'ar' }));
  assert.deepEqual(types(blocks), ['Organization', 'WebSite']);
  assert.equal(blocks[0].name, 'MTB3A');
  assert.equal(blocks[0].alternateName, 'متابعة');
  assert.equal(blocks[0].email, EMAIL);
  assert.equal(blocks[0].url, `${ORIGIN}/`);
  assert.ok(blocks.every((b) => b['@context'] === 'https://schema.org'));
});

test('article: breadcrumb with positions and localized URLs, then Article; dates only when known', () => {
  const trail = [{ name: 'MTB3A', path: '/' }, { name: 'Help centre', path: '/help' }, { name: 'Title', path: '/help/x' }];
  const blocks = jsonLdFor({ kind: 'article', headline: 'Title', datePublished: '2026-12-01', dateModified: '2026-12-02', trail }, ctx());
  assert.deepEqual(types(blocks), ['BreadcrumbList', 'Article']);
  assert.deepEqual(blocks[0].itemListElement.map((i) => [i.position, i.item]), [
    [1, `${ORIGIN}/en/`],
    [2, `${ORIGIN}/en/help`],
    [3, `${ORIGIN}/en/help/x`],
  ]);
  assert.equal(blocks[1].inLanguage, 'en');
  assert.equal(blocks[1].datePublished, '2026-12-01');
  assert.equal(blocks[1].dateModified, '2026-12-02');
  const bare = jsonLdFor({ kind: 'article', headline: 'T' }, ctx())[0];
  assert.equal('datePublished' in bare, false);
  assert.equal('dateModified' in bare, false);
});

test('never FAQPage, HowTo or SoftwareApplication', () => {
  const all = [
    ...jsonLdFor({ kind: 'home' }, ctx({ path: '/' })),
    ...jsonLdFor({ kind: 'article', headline: 'T', trail: [{ name: 'a', path: '/' }, { name: 'b', path: '/help' }] }, ctx()),
  ];
  for (const type of ['FAQPage', 'HowTo', 'SoftwareApplication']) assert.ok(!types(all).includes(type));
});

test('invalid input throws: one-item trail, missing headline, bad date; undefined gives nothing', () => {
  assert.throws(() => jsonLdFor({ kind: 'index', trail: [{ name: 'a', path: '/help' }] }, ctx()), /at least 2 items/);
  assert.throws(() => jsonLdFor({ kind: 'article' }, ctx()), /needs a headline/);
  assert.throws(() => jsonLdFor({ kind: 'article', headline: 'T', datePublished: '2026/12/01' }, ctx()), /YYYY-MM-DD/);
  assert.deepEqual(jsonLdFor(undefined, ctx()), []);
});

test('the script body cannot close its tag', () => {
  const [block] = jsonLdFor({ kind: 'article', headline: '</script><b>' }, ctx());
  const tags = headTags({ language: 'en', dir: 'ltr', title: 't', description: 'd', canonical: ORIGIN, alternates: [], og: [], twitter: [], jsonLd: [block] });
  const script = tags.find((t) => t.includes('ld+json'));
  assert.equal(script.split('</script>').length, 2);
  assert.ok(!script.includes('</script><b>'));
});

test('firstReviewedOf: the earliest dated review of the page', () => {
  const reviews = [
    { page: 'a', languages: ['ar'], date: '2026-12-02', reviewer: 'r', ticket: 'MUT-698', note: '' },
    { page: 'a', languages: ['en'], date: '2026-11-30', reviewer: 'r', ticket: 'MUT-698', note: '' },
    { page: 'b', languages: ['ar'], date: '2026-01-01', reviewer: 'r', ticket: 'MUT-698', note: '' },
  ];
  assert.equal(firstReviewedOf('a', reviews), '2026-11-30');
  assert.equal(firstReviewedOf('zzz', reviews), null);
});

test('prerender plan: every indexable help page has one Article and one BreadcrumbList; noindex pages and drafts-off have none', () => {
  const catalog = readHelpCatalog(join(ROOT, 'src/content/help'), { VITE_HELP_DRAFTS: '1' });
  const dictionaries = { ar: loadDictionary(join(ROOT, 'src/lib/i18n/translations'), 'ar'), en: loadDictionary(join(ROOT, 'src/lib/i18n/translations'), 'en') };
  const plan = prerenderPlan({ termsVersions: [], origin: ORIGIN, dictionaries, help: helpSeoPages(catalog) });
  const help = plan.filter((p) => p.page.path.startsWith('/help/'));
  assert.ok(help.length > 0);
  for (const entry of help) {
    const got = types(entry.head.jsonLd);
    if (entry.head.noindex) assert.deepEqual(got, [], entry.urlPath);
    else assert.deepEqual(got.sort(), ['Article', 'BreadcrumbList'], entry.urlPath);
  }
  const home = plan.find((p) => p.urlPath === '/');
  assert.deepEqual(types(home.head.jsonLd), ['Organization', 'WebSite']);
  const index = plan.find((p) => p.urlPath === '/en/help');
  assert.deepEqual(types(index.head.jsonLd), ['BreadcrumbList']);
  assert.deepEqual(types(plan.find((p) => p.urlPath === '/he/help').head.jsonLd), [], 'Hebrew index has a one-item trail: none');
  const privacy = plan.find((p) => p.urlPath === '/privacy');
  assert.deepEqual(privacy.head.jsonLd, []);
});
