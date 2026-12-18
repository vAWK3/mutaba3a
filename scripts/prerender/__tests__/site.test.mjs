// MUT-2020, 2021, 2022: the tools, features and blog pages in the page registry and the prerender plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sitePages, templateOf } from '../../../src/pages/landing/seo/pages.ts';
import { siteSeoPages } from '../../../src/pages/landing/site/siteSeo.ts';
import { FEATURES, POSTS, liveFeatures, publishedPosts } from '../../../src/pages/landing/site/siteContent.ts';
import { SITE_COPY } from '../../../src/pages/landing/site/siteCopy.ts';
import { sitemapXml } from '../../../src/pages/landing/seo/seoFiles.ts';

const ORIGIN = 'https://example.test';

test('templates: tools, features and blog, index and page', () => {
  assert.equal(templateOf('/tools'), '/tools');
  assert.equal(templateOf('/tools/vat-calculator'), '/tools/:slug');
  assert.equal(templateOf('/features/customer-statement'), '/features/:slug');
  assert.equal(templateOf('/blog'), '/blog');
  assert.equal(templateOf('/blog/end-of-month-60'), '/blog/:slug');
  assert.equal(templateOf('/blog/a/b'), null);
  assert.equal(templateOf('/tools/Bad_Slug'), null);
});

test('registry: every tools, features and blog page exists in ar, en and he and is in the sitemap', () => {
  const posts = [{ ...POSTS[0], reviewer: { name: 'A. Accountant', role: { ar: 'محاسب', en: 'Accountant', he: 'רואה חשבון' } }, lastReviewedOn: '2026-12-18' }];
  const pages = sitePages({ termsVersions: [], site: siteSeoPages({ posts: publishedPosts(posts) }) });
  const paths = pages.map((p) => p.path);
  for (const path of ['/tools', '/tools/vat-calculator', '/tools/payment-due-date', '/features', '/blog', '/blog/end-of-month-60']) assert.ok(paths.includes(path), path);
  for (const page of pages.filter((p) => /^\/(tools|features|blog)/.test(p.path))) {
    assert.deepEqual([...page.languages], ['ar', 'en', 'he'], page.path);
    assert.ok(page.inSitemap, page.path);
    for (const language of page.languages) assert.ok(page.text[language].title && page.text[language].description, `${page.path} ${language}`);
  }
  const xml = sitemapXml(pages, ORIGIN);
  assert.match(xml, /<loc>https:\/\/example.test\/he\/tools\/payment-due-date<\/loc>/);
});

test('a feature whose production flag is off is not built; a post without a named reviewer is not published', () => {
  const live = liveFeatures([]).map((f) => f.slug);
  assert.ok(!live.includes('cheques'));
  assert.ok(liveFeatures(['cheques']).some((f) => f.slug === 'cheques'));
  assert.equal(liveFeatures([]).length, FEATURES.filter((f) => !f.flag).length);
  assert.equal(publishedPosts().length, 0, 'the drafts wait for the pilot accountant');
  const pages = siteSeoPages().map((p) => p.path);
  assert.ok(!pages.includes('/features/cheques'));
  assert.ok(!pages.some((p) => p.startsWith('/blog/')));
});

test('copy: the end-of-month term is جاري in Arabic, end of month in English, שוטף in Hebrew, never the loanword elsewhere', () => {
  const tools = (l) => JSON.stringify(SITE_COPY[l].tools);
  assert.match(tools('ar'), /جاري/);
  assert.ok(!/شوطف/.test(JSON.stringify(SITE_COPY.ar)));
  assert.ok(!/שוטף/.test(tools('ar')) && !/שוטף/.test(tools('en')));
  assert.match(tools('he'), /שוטף/);
  assert.ok(!/شوطف|שוטף/.test(JSON.stringify(SITE_COPY.en)));
});
