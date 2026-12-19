import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { ar, en } from '../../support/i18n';

/**
 * MUT-691: the website as built (npm run build:web) and served like Netlify without the SPA fallback
 * (qa/support/web-built.mjs): real text with JavaScript off, per-language head tags, /en/ pages, robots.txt,
 * the sitemap and a real 404.
 */

const PAGES = [
  { path: '/', heading: ar.landing.hero.headlineLine1 },
  { path: '/privacy', heading: ar.landing.privacyPolicy.title },
  { path: '/terms', heading: null },
] as const;

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('website pages show their real text and head tags without JavaScript', { tag: '@web-built.seo.rendered-without-js' }, async ({ page, step }) => {
    for (const { path, heading } of PAGES) {
      await step(`Open ${path} with JavaScript off: Arabic text, right to left, one heading`, async () => {
        const response = await page.goto(path);
        expect(response?.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(page.locator('#root h1')).toHaveCount(1);
        if (heading) await expect(page.locator('#root h1')).toContainText(heading);
        await expect(page.locator('.boot-splash')).toHaveCount(0);
        await attachScreenshot(page, `no-js ${path}`);
      });
      await step(`${path}: title, description, canonical and its alternates (the home also has he, MUT-2262)`, async () => {
        await expect(page).toHaveTitle(/\S/);
        await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\S/);
        const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
        expect(canonical).toMatch(new RegExp(`^https://[^/]+${path === '/' ? '/$' : `${path}$`}`));
        const alternates = await page.locator('link[rel="alternate"][hreflang]').evaluateAll((links) => links.map((l) => l.getAttribute('hreflang')));
        expect(alternates).toEqual(path === '/' ? ['ar', 'en', 'he', 'x-default'] : ['ar', 'en', 'x-default']);
        await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'ar_AR');
      });
    }
  });
});

test('with JavaScript on, the home page keeps its heading while the app takes over', { tag: '@web-built.seo.rendered-without-js' }, async ({ page, step }) => {
  await step('Open the home page with JavaScript on: the heading shows, never the splash', async () => {
    await page.goto('/');
    await expect(page.locator('#hero-title')).toContainText(ar.landing.hero.headlineLine1);
    await expect(page.locator('.boot-splash')).toHaveCount(0);
    await attachScreenshot(page, 'home with JavaScript');
  });
});

test('/en/ pages open in English and a switch moves the address', { tag: '@web-built.seo.english-url' }, async ({ page, step }) => {
  await step('Open /en/: English, left to right, its alternates name the Arabic home', async () => {
    await page.goto('/en/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('#hero-title')).toContainText(en.landing.hero.headlineLine1);
    await expect(page.locator('link[rel="alternate"][hreflang="ar"]')).toHaveAttribute('href', /^https:\/\/[^/]+\/$/);
    await attachScreenshot(page, '/en/');
  });
  await step('Open /en/privacy: the English policy', async () => {
    await page.goto('/en/privacy');
    await expect(page.getByRole('heading', { level: 1, name: en.landing.privacyPolicy.title })).toBeVisible();
  });
  await step('Switch to Arabic: the Arabic policy at /privacy', async () => {
    await page.locator('.landing-lang-option[lang="ar"]').click();
    await expect(page.getByRole('heading', { level: 1, name: ar.landing.privacyPolicy.title })).toBeVisible();
    await expect(page).toHaveURL(/\/privacy$/);
    await attachScreenshot(page, 'switched to Arabic');
  });
});

test('robots.txt names the sitemap, and every sitemap page answers', { tag: '@web-built.seo.sitemap-and-robots' }, async ({ page, request, step }) => {
  let locs: string[] = [];
  await step('Open /robots.txt: crawling allowed, the sitemap named', async () => {
    const response = await page.goto('/robots.txt');
    expect(response?.status()).toBe(200);
    const robots = (await response?.text()) ?? '';
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).toMatch(/^Allow: \/$/m);
    expect(robots).toMatch(/^Sitemap: https:\/\/[^/]+\/sitemap\.xml$/m);
  });
  await step('Open /sitemap.xml: each page in its languages (the home in Arabic, English and Hebrew), with alternates', async () => {
    const response = await page.goto('/sitemap.xml');
    expect(response?.status()).toBe(200);
    const xml = (await response?.text()) ?? '';
    locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
    // The help pages (MUT-692) and the tools, features and blog pages (MUT-2020 to 2022) follow their own files; web-built.help and web-built.site-tools cover them
    const site = locs.map((loc) => new URL(loc).pathname).filter((path) => !/^\/(?:en\/|he\/)?(?:help|tools|features|blog)(?:\/|$)/.test(path));
    expect(site).toEqual(['/', '/en/', '/he/', '/privacy', '/en/privacy', '/terms', '/en/terms']);
    expect(xml.match(/hreflang="x-default"/g)?.length).toBe(locs.length);
  });
  await step('Every listed page answers here with its own canonical', async () => {
    for (const loc of locs) {
      const { pathname } = new URL(loc);
      const response = await request.get(pathname);
      expect(response.status(), pathname).toBe(200);
      expect(await response.text()).toContain(`<link rel="canonical" href="${loc}">`);
    }
  });
});

test('an unknown address answers a real 404 with a link home', { tag: '@web-built.seo.unknown-404' }, async ({ page, step }) => {
  await step('Open /no-such-page: status 404, the page says so in Arabic then English', async () => {
    const response = await page.goto('/no-such-page');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(ar.landing.seo.notFound.title);
    await expect(page.getByRole('heading', { level: 1 }).nth(1)).toHaveText(en.landing.seo.notFound.title);
    await attachScreenshot(page, '404');
  });
  await step('Follow the link home: the home page opens', async () => {
    await page.getByRole('link', { name: ar.landing.seo.notFound.home }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#hero-title')).toBeVisible();
  });
});

test('llms.txt lists public pages that all answer and are in the sitemap', { tag: '@web-built.seo.llms-txt' }, async ({ request, step }) => {
  let urls: string[] = [];
  await step('Open /llms.txt: 200, plain text in UTF-8, the title and three summary lines', async () => {
    const response = await request.get('/llms.txt');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(/^text\/plain;\s*charset=utf-8$/i);
    const text = await response.text();
    expect(text).toMatch(/^# MTB3A\n/);
    expect(text.split('\n').filter((line) => line.startsWith('> '))).toHaveLength(3);
    urls = [...text.matchAll(/^- \[[^\]]+\]\(([^)\s]+)\):/gm)].map((m) => m[1]!);
    expect(urls.length).toBeGreaterThan(0);
  });
  await step('Every listed address answers 200 and is in the sitemap', async () => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    const locs = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
    for (const url of urls) {
      // llms-full.txt is a text file beside the pages, never a sitemap entry
      if (!url.endsWith('.txt')) expect(locs.has(url), url).toBe(true);
      expect((await request.get(new URL(url).pathname)).status(), url).toBe(200);
    }
  });
});

test('robots.txt names the AI bots and each of them gets the home page', { tag: '@web-built.seo.robots-ai' }, async ({ page, request, step }) => {
  const agents = ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'Bingbot'];
  await step('Open /robots.txt: the search, user-fetch and training bots are named and allowed', async () => {
    const response = await page.goto('/robots.txt');
    const robots = (await response?.text()) ?? '';
    for (const agent of [...agents, 'ChatGPT-User', 'Claude-User', 'Perplexity-User', 'GPTBot', 'ClaudeBot', 'Google-Extended']) expect(robots).toContain(`User-agent: ${agent}`);
    expect(robots).not.toMatch(/Disallow:\s*\S/);
  });
  for (const agent of agents) {
    await step(`Fetch the home page, /en/ and /llms.txt as ${agent}: 200, the site's own content`, async () => {
      for (const path of ['/', '/en/', '/llms.txt']) {
        const response = await request.get(path, { headers: { 'user-agent': `${agent}/1.0` } });
        expect(response.status()).toBe(200);
        expect(await response.text()).not.toMatch(/just a moment|captcha/i);
      }
    });
  }
});

test('the home page declares the business and the app, and one FAQ question per visible answer', { tag: '@web-built.seo.jsonld' }, async ({ page, step }) => {
  for (const path of ['/', '/en/']) {
    await step(`Open ${path} and read its structured data`, async () => {
      await page.goto(path);
      const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((text) => JSON.parse(text));
      const types = blocks.flatMap((block) => [block['@type']].flat());
      for (const type of ['Organization', 'WebSite', 'MobileApplication', 'WebApplication']) expect(types).toContain(type);
      const organization = blocks.find((block) => block['@type'] === 'Organization');
      expect(organization.knowsLanguage).toEqual(['ar', 'he', 'en']);
      expect(organization.areaServed[0]).toEqual({ '@type': 'Country', name: 'IL' });
      expect(organization.sameAs.length).toBeGreaterThan(0);
      expect(JSON.stringify(blocks)).not.toMatch(/aggregateRating|"review"/);
      const faq = blocks.filter((block) => block['@type'] === 'FAQPage').flatMap((block) => block.mainEntity);
      const visible = (await page.locator('#root').textContent()) ?? '';
      for (const entry of faq) expect(visible).toContain(entry.name);
      expect(await page.locator('[data-part="site-answer"]').count()).toBeGreaterThanOrEqual(faq.length);
    });
  }
});

test('a Hebrew page and its other versions list each other', { tag: '@web-built.seo.hreflang-he' }, async ({ page, step }) => {
  const alternatesOf = async () => page.locator('link[rel="alternate"][hreflang]').evaluateAll((links) => links.map((l) => `${l.getAttribute('hreflang')}=${new URL(l.getAttribute('href')!).pathname}`));
  const expected = ['ar=/tools/vat-calculator', 'he=/he/tools/vat-calculator', 'en=/en/tools/vat-calculator', 'x-default=/tools/vat-calculator'].sort();
  for (const path of ['/he/tools/vat-calculator', '/tools/vat-calculator', '/en/tools/vat-calculator']) {
    await step(`Open ${path}: the four alternates`, async () => {
      await page.goto(path);
      expect((await alternatesOf()).sort()).toEqual(expected);
      if (path.startsWith('/he')) {
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/he\/tools\/vat-calculator$/);
      }
    });
  }
  await step('The privacy policy, which has no Hebrew, names no /he/ alternate', async () => {
    await page.goto('/privacy');
    expect((await alternatesOf()).join(' ')).not.toContain('/he/');
  });
});

test('every sitemap page is reachable from the home within three clicks', { tag: '@web-built.seo.links' }, async ({ request, step }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const listed = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+([^<]*)<\/loc>/g)].map((m) => m[1] || '/').filter((path) => !path.startsWith('/he/') && !path.startsWith('/en/'));
  const reached = new Set<string>(['/']);
  let frontier = ['/'];
  for (let click = 1; click <= 3; click += 1) {
    await step(`Click ${click}: follow every internal link of ${frontier.length} page(s)`, async () => {
      const next: string[] = [];
      for (const path of frontier) {
        const html = await (await request.get(path)).text();
        for (const [, href] of html.matchAll(/<a\b[^>]*\shref="(\/[^"#?]*)/g)) {
          const target = href.length > 1 && href.endsWith('/') ? href.slice(0, -1) : href;
          if (!reached.has(target)) {
            reached.add(target);
            next.push(target);
          }
        }
      }
      frontier = next;
    });
  }
  const orphans = listed.filter((path) => !reached.has(path));
  expect(orphans).toEqual([]);
});
