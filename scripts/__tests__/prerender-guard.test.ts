// @vitest-environment node
// MUT-691 step 5: the bundle guard's rules for prerendered website pages, on a page built the way the
// prerender builds it (scripts/prerender/lib.mjs over the registry's head).
import { describe, it, expect } from 'vitest';
import { isPrerendered, prerenderedPageProblems, sitemapLocs, bootSplashProblems } from '../bundle-rules';
import { pageHead } from '../../src/pages/landing/seo/head';
import { sitemapXml } from '../../src/pages/landing/seo/seoFiles';
import { prerenderedHtml } from '../prerender/lib.mjs';

const ORIGIN = 'https://example.test';
const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <script type="module" crossorigin src="/assets/index-a.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-a.css">
    <title>متابعة</title>
  </head>
  <body>
    <div id="root"><div class="boot-splash" aria-hidden="true"><picture><source srcset="/assets/mark-dark.svg"><img src="/assets/mark.svg" alt=""></picture></div></div>
  </body>
</html>`;
const PAGE = { path: '/privacy', languages: ['ar', 'en'] as const, titleKey: 't', descriptionKey: 'd', inSitemap: true };
const TEXT = { title: 'Privacy', description: 'What is collected', imageAlt: 'card' };
const built = (rootHtml = '<main><h1>Privacy</h1><p>text</p></main>') =>
  prerenderedHtml(SHELL, { rootHtml, stylesheets: [], head: pageHead(PAGE, 'en', ORIGIN, TEXT) });

describe('prerendered pages (MUT-691)', () => {
  it('a page the prerender writes passes, and is told apart from the shell', () => {
    expect(isPrerendered(built())).toBe(true);
    expect(isPrerendered(SHELL)).toBe(false);
    expect(prerenderedPageProblems(built(), ORIGIN)).toEqual([]);
  });

  it('the shell still passes the splash rule; a prerendered page would not, so the guard checks it by its head instead', () => {
    expect(bootSplashProblems({ htmlPath: '/d/index.html', html: built(), dist: '/d', exists: () => true, read: () => '.boot-splash{}' })).toEqual([
      '#root does not open with the .boot-splash markup',
    ]);
  });

  it('fails a page with no h1, two h1s, or a canonical on another host', () => {
    expect(prerenderedPageProblems(built('<main><p>no heading</p></main>'), ORIGIN)).toContain('#root has 0 <h1>, expected 1');
    expect(prerenderedPageProblems(built('<h1>a</h1><h1>b</h1>'), ORIGIN)).toContain('#root has 2 <h1>, expected 1');
    expect(prerenderedPageProblems(built(), 'https://other.test')).toContain('canonical https://example.test/en/privacy is not on https://other.test');
  });

  it('fails a page missing its description, hreflang x-default or lang', () => {
    const page = built();
    expect(prerenderedPageProblems(page.replace(/<meta name="description"[^>]*>/, ''), ORIGIN)).toContain('needs exactly one meta description');
    expect(prerenderedPageProblems(page.replace(/<link rel="alternate" hreflang="x-default"[^>]*>/, ''), ORIGIN)).toContain('no hreflang x-default');
    expect(prerenderedPageProblems(page.replace(/<html[^>]*>/, '<html>'), ORIGIN)).toContain('<html> has no lang and dir');
  });

  it('structured data (MUT-693): a help page needs one Article and one BreadcrumbList, never HowTo (FAQPage is allowed over visible answers, ADR-660)', () => {
    const block = (type: string) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': type })}</script>`;
    const helpHead = { ...pageHead({ ...PAGE, path: '/help/x' }, 'en', ORIGIN, TEXT), jsonLd: [] };
    const help = (...types: string[]) =>
      prerenderedHtml(SHELL, { rootHtml: '<main><h1>a</h1></main>', stylesheets: [], head: { ...helpHead, jsonLd: types.map((t) => JSON.parse(block(t).replace(/<[^>]*>/g, ''))) } });
    expect(prerenderedPageProblems(help('Article', 'BreadcrumbList'), ORIGIN)).toEqual([]);
    expect(prerenderedPageProblems(help('Article'), ORIGIN)).toContain('a help page needs exactly one JSON-LD BreadcrumbList, has 0');
    expect(prerenderedPageProblems(help('Article', 'BreadcrumbList', 'HowTo'), ORIGIN)).toContain('JSON-LD HowTo is not allowed');
    expect(prerenderedPageProblems(help('Article', 'BreadcrumbList', 'FAQPage'), ORIGIN)).toEqual([]);
  });

  it('reads every sitemap URL back, unescaped', () => {
    expect(sitemapLocs(sitemapXml([PAGE], ORIGIN))).toEqual([`${ORIGIN}/privacy`, `${ORIGIN}/en/privacy`]);
  });
});
