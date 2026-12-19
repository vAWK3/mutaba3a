// MUT-693: structured data per page type, and its wiring into the registry and the prerender plan.
// Dependency-free: `npm run seo:test` (node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonLdFor } from '../../../src/pages/landing/seo/jsonLd.ts';
import { sitePages } from '../../../src/pages/landing/seo/pages.ts';
import { headTags } from '../../../src/pages/landing/seo/head.ts';
import { firstReviewedOf, helpCatalog } from '../../../src/content/help/catalog.ts';
import { helpSeoPages } from '../../../src/pages/landing/help/helpSeo.ts';
import { loadDictionary, prerenderPlan, readHelpCatalog } from '../lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ORIGIN = 'https://example.test';
const EMAIL = 'help@example.test';
const ctx = (over = {}) => ({ origin: ORIGIN, language: 'en', path: '/help/x', email: EMAIL, ...over });
const types = (blocks) => blocks.map((b) => b['@type']);

test('home: Organization, SoftwareApplication and WebSite, no breadcrumbs', () => {
  const blocks = jsonLdFor({ kind: 'home' }, ctx({ path: '/', language: 'ar' }));
  assert.deepEqual(types(blocks), ['Organization', ['MobileApplication', 'WebApplication'], 'WebSite']);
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

test('ADR-660: Organization sameAs, knowsLanguage and areaServed; the app has no rating, review or offer', () => {
  const stores = ['https://apps.apple.com/x', 'https://play.google.com/y'];
  const places = [{ name: 'Nazareth', type: 'City' }];
  const [org, app] = jsonLdFor({ kind: 'home' }, ctx({ path: '/', language: 'ar', storeUrls: stores, places }));
  assert.deepEqual(org.sameAs, stores);
  assert.deepEqual(org.knowsLanguage, ['ar', 'he', 'en']);
  assert.deepEqual(org.areaServed, [{ '@type': 'Country', name: 'IL' }, { '@type': 'City', name: 'Nazareth' }]);
  assert.equal(app['@id'], `${ORIGIN}/#app`);
  assert.equal(app.applicationCategory, 'BusinessApplication');
  assert.equal(app.operatingSystem, 'iOS, Android, Web');
  assert.deepEqual(app.inLanguage, ['ar', 'he', 'en']);
  for (const key of ['aggregateRating', 'review', 'offers']) assert.equal(key in app, false);
  const bare = jsonLdFor({ kind: 'home' }, ctx({ path: '/', language: 'ar' }))[0];
  assert.equal('sameAs' in bare, false);
  assert.deepEqual(bare.areaServed, [{ '@type': 'Country', name: 'IL' }]);
});

test('the structured data names no host outside the site and the store listings', () => {
  const stores = ['https://apps.apple.com/x', 'https://play.google.com/y'];
  const text = JSON.stringify(jsonLdFor({ kind: 'home' }, ctx({ path: '/', storeUrls: stores })));
  const hosts = new Set([...text.matchAll(/https:\/\/([^/"]+)/g)].map((m) => m[1]));
  assert.deepEqual([...hosts].sort(), ['apps.apple.com', 'example.test', 'play.google.com', 'schema.org']);
});

test('never HowTo, and never a rating, on any page type', () => {
  const all = [
    ...jsonLdFor({ kind: 'home' }, ctx({ path: '/' })),
    ...jsonLdFor({ kind: 'article', headline: 'T', trail: [{ name: 'a', path: '/' }, { name: 'b', path: '/help' }] }, ctx()),
  ];
  for (const type of ['HowTo', 'AggregateRating', 'Review']) assert.ok(!types(all).includes(type));
  assert.ok(!JSON.stringify(all).includes('aggregateRating'));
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
  const dictionaries = { ar: loadDictionary(join(ROOT, 'src/lib/i18n/translations'), 'ar'), en: loadDictionary(join(ROOT, 'src/lib/i18n/translations'), 'en'), he: loadDictionary(join(ROOT, 'src/lib/i18n/translations'), 'he') };
  const plan = prerenderPlan({ termsVersions: [], origin: ORIGIN, dictionaries, help: helpSeoPages(catalog) });
  const help = plan.filter((p) => p.page.path.startsWith('/help/'));
  assert.ok(help.length > 0);
  for (const entry of help) {
    const got = types(entry.head.jsonLd);
    if (entry.head.noindex) assert.deepEqual(got, [], entry.urlPath);
    else assert.deepEqual(got.sort(), ['Article', 'BreadcrumbList'], entry.urlPath);
  }
  const home = plan.find((p) => p.urlPath === '/');
  assert.deepEqual(types(home.head.jsonLd), ['Organization', ['MobileApplication', 'WebApplication'], 'WebSite']);
  assert.ok(home.head.jsonLd[0].sameAs.length >= 1, 'the live store listings are sameAs');
  const index = plan.find((p) => p.urlPath === '/en/help');
  assert.deepEqual(types(index.head.jsonLd), ['BreadcrumbList']);
  assert.deepEqual(types(plan.find((p) => p.urlPath === '/he/help').head.jsonLd), [], 'Hebrew index has a one-item trail: none');
  const privacy = plan.find((p) => p.urlPath === '/privacy');
  assert.deepEqual(privacy.head.jsonLd, []);
});

test('MUT-2260: the home carries a FAQPage over every built answer, in its own language; with none built it carries none', () => {
  const answer = { id: 'a', lastReviewed: '2026-12-01', text: { ar: { q: 'س', a: 'ج' }, en: { q: 'Q', a: 'A' }, he: { q: 'ש', a: 'ת' } } };
  const home = (answers) => sitePages({ termsVersions: [], answers }).find((p) => p.path === '/');
  const withAnswers = home({ built: [answer] });
  assert.deepEqual(withAnswers.structured.en.faq, [{ q: 'Q', a: 'A' }]);
  assert.deepEqual(withAnswers.structured.ar.faq, [{ q: 'س', a: 'ج' }]);
  // MUT-2262: the Hebrew home carries its own FAQPage over the same answers
  assert.deepEqual(withAnswers.structured.he.faq, [{ q: 'ש', a: 'ת' }]);
  assert.ok(types(jsonLdFor(withAnswers.structured.he, ctx({ path: '/', language: 'he' }))).includes('FAQPage'));
  assert.equal(withAnswers.lastmod, '2026-12-01');
  assert.equal('faq' in home({ built: [] }).structured.en, false);
  assert.ok(types(jsonLdFor(withAnswers.structured.en, ctx({ path: '/' }))).includes('FAQPage'));
  const gated = { ...answer, text: { ...answer.text, en: { q: 'Can I issue an invoice?', a: 'Yes.' } } };
  assert.equal('faq' in home({ built: [gated] }).structured.en, false, 'an answer the home may hide is not in its FAQPage');
});
