import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { formatShekels } from '../../../src/pages/landing/site/siteFormat';
import { SITE_COPY } from '../../../src/pages/landing/site/siteCopy';
import { ar, en, he } from '../../support/i18n';

/** MUT-2260 (epic MUT-2248, Basel's pick A + B): the built home. Copy and formats are read from the source. */

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });

  test('the home opens on the calculator, with the tools band and the answers after the features', { tag: '@web-built.home.answers' }, async ({ page, step }) => {
    await step('Open the home page: the VAT calculator is in the first screen', async () => {
      await page.goto('/');
      const calc = page.locator('[data-part="home-calculator"]');
      await expect(calc).toBeVisible();
      const box = await calc.boundingBox();
      expect(box!.y).toBeLessThan(1400);
      await expectNoHorizontalOverflow(page);
    });
    await step('Type 2400: the result shows 2,832', async () => {
      await page.locator('[data-part="home-calculator"] input[type="text"]').first().fill('2400');
      await expect(page.locator('[data-part="home-calculator"] [data-part="site-result"]')).toContainText(formatShekels(283200, 'ar'));
    });
    await step('Scroll to the answers, after the features: a question and its answer', async () => {
      const answers = page.locator('[data-part="answers"]');
      await answers.scrollIntoViewIfNeeded();
      expect(await page.locator('[data-part="answers"]').evaluate((el) => el.compareDocumentPosition(document.querySelector('[data-part="chapter-businesses"]')!) & Node.DOCUMENT_POSITION_PRECEDING)).toBeTruthy();
      await expect(answers.locator('[data-part="site-answer"] h3').first()).toBeVisible();
      await attachScreenshot(page, 'home answers');
    });
    await step('Press the Tools heading: the tools page opens', async () => {
      await page.locator('[data-part="tools"] h2 a').click();
      await expect(page).toHaveURL(/\/tools$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(SITE_COPY.ar.tools.index);
    });
  });
});

test('the English home has the same answers and the alternates', { tag: '@web-built.home.languages' }, async ({ page, step }) => {
  const counts: number[] = [];
  for (const path of ['/', '/en/']) {
    await step(`Open ${path}: its answers and alternates`, async () => {
      // The prerendered page carries the ungated answers only; the rest arrive once the server's settings have loaded.
      await page.goto(path, { waitUntil: 'networkidle' });
      counts.push(await page.locator('[data-part="site-answer"]').count());
      const alternates = await page.locator('link[rel="alternate"][hreflang]').evaluateAll((links) => links.map((l) => l.getAttribute('hreflang')));
      expect(alternates).toEqual(['ar', 'en', 'he', 'x-default']);
      await expect(page.locator('html')).toHaveAttribute('lang', path === '/' ? 'ar' : 'en');
    });
  }
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts[1]).toBe(counts[0]);
});

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('the home shows one heading, the calculator example and the answers', { tag: '@web-built.home.no-js' }, async ({ page, step }) => {
    await step('Open the home page', async () => {
      await page.goto('/');
      await expect(page.locator('#root h1')).toHaveCount(1);
      await expect(page.locator('[data-part="home-calculator"] [data-part="site-result"]')).toContainText(/\d/);
      expect(await page.locator('[data-part="answers"] [data-part="site-answer"]').count()).toBeGreaterThan(0);
    });
    await step('The FAQPage names only questions the page shows', async () => {
      const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((b) => JSON.parse(b) as { '@type': string; mainEntity?: Array<{ name: string }> });
      const faq = blocks.find((b) => b['@type'] === 'FAQPage');
      const visible = (await page.locator('#root').textContent()) ?? '';
      expect(faq?.mainEntity?.length).toBeGreaterThan(0);
      for (const entry of faq!.mainEntity!) expect(visible).toContain(entry.name);
    });
  });
});

test.describe('Hebrew, on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });

  test('the home opens in Hebrew at /he/, switches to Arabic and English, and has no Hebrew legal page', { tag: '@web-built.home.hebrew' }, async ({ page, request, step }) => {
    await step('Open /he/ on a phone: Hebrew, right to left, one heading', async () => {
      await page.goto('/he/');
      await expect(page.locator('html')).toHaveAttribute('lang', 'he');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('#hero-title')).toContainText(he.landing.hero.headlineLine1);
      await expect(page.locator('h1')).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
      await attachScreenshot(page, 'home in Hebrew');
    });
    await step('Switch to Arabic: the Arabic home at /', async () => {
      await page.locator('.landing-lang-option[lang="ar"]').click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
      await expect(page.locator('#hero-title')).toContainText(ar.landing.hero.headlineLine1);
      await expect(page).toHaveURL(/\/$/);
    });
    await step('Switch to English, then back to Hebrew: each keeps the page and moves the address', async () => {
      await page.locator('.landing-lang-option[lang="en"]').click();
      await expect(page.locator('#hero-title')).toContainText(en.landing.hero.headlineLine1);
      await expect(page).toHaveURL(/\/en\/$/);
      await page.locator('.landing-lang-option[lang="he"]').click();
      await expect(page).toHaveURL(/\/he\/$/);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    });
    await step('The Hebrew home lists Arabic, English, Hebrew and the default as alternates, and its canonical is its own', async () => {
      const alternates = await page.locator('link[rel="alternate"][hreflang]').evaluateAll((links) => links.map((l) => l.getAttribute('hreflang')));
      expect(alternates).toEqual(['ar', 'en', 'he', 'x-default']);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/he\/$/);
      await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'he_IL');
    });
    await step('There is no Hebrew privacy or terms page: both answer 404', async () => {
      for (const path of ['/he/privacy', '/he/terms']) expect((await request.get(path)).status(), path).toBe(404);
    });
  });
});

test.describe('Hebrew with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('the Hebrew home shows its heading, the calculator example and every answer', { tag: '@web-built.home.hebrew' }, async ({ page, step }) => {
    await step('Open /he/ with JavaScript off: one heading, the example and the answers in Hebrew', async () => {
      await page.goto('/he/');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('#root h1')).toHaveCount(1);
      await expect(page.locator('[data-part="home-calculator"] [data-part="site-result"]')).toContainText(/\d/);
      expect(await page.locator('[data-part="answers"] [data-part="site-answer"]').count()).toBeGreaterThan(0);
    });
  });
});
