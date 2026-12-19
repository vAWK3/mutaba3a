import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { SITE_COPY } from '../../../src/pages/landing/site/siteCopy';
import { liveFeatures } from '../../../src/pages/landing/site/siteContent';

/**
 * MUT-2020, 2021, 2022: the website tools on the site as built (qa/support/web-built.mjs): what a visitor without
 * JavaScript and a link preview see.
 */

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('tool, features and blog pages are real HTML with their share card', { tag: '@web-built.site-tools.prerendered' }, async ({ page, step }) => {
    const cases = [
      { path: '/tools/vat-calculator', lang: 'ar', dir: 'rtl', title: SITE_COPY.ar.tools.vat.title, result: '1,180.00 ₪', card: '/og/vat-ar.png' },
      { path: '/en/tools/payment-due-date', lang: 'en', dir: 'ltr', title: SITE_COPY.en.tools.due.title, result: '30 May 2027', card: '/og/due-date-en.png' },
      { path: '/he/tools/vat-calculator', lang: 'he', dir: 'rtl', title: SITE_COPY.he.tools.vat.title, result: '1,180.00 ₪', card: '/og/vat-he.png' },
    ] as const;
    for (const c of cases) {
      await step(`Open ${c.path} with JavaScript off: ${c.lang}, ${c.dir}, the answer on the page`, async () => {
        const response = await page.goto(c.path);
        expect(response?.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', c.lang);
        await expect(page.locator('html')).toHaveAttribute('dir', c.dir);
        await expect(page.locator('#root h1')).toHaveText(c.title);
        await expect(page.locator('[data-part="site-result"]')).toContainText(c.result);
        await attachScreenshot(page, `no-js ${c.path}`);
      });
      await step(`${c.path}: title, description, alternates and the tool's own share card`, async () => {
        await expect(page).toHaveTitle(/\S/);
        await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\S/);
        const alternates = await page.locator('link[rel="alternate"][hreflang]').evaluateAll((links) => links.map((l) => l.getAttribute('hreflang')));
        expect(alternates).toEqual(expect.arrayContaining(['ar', 'en', 'he']));
        await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', new RegExp(`${c.card}$`));
        const card = await page.request.get(c.card);
        expect(card.status()).toBe(200);
        expect(card.headers()['content-type']).toContain('image/png');
      });
    }
    await step('Open /features: the live features are listed in HTML', async () => {
      const response = await page.goto('/features');
      expect(response?.status()).toBe(200);
      await expect(page.locator('#root h1')).toHaveText(SITE_COPY.ar.features.index);
      await expect(page.locator('.site-row')).toHaveCount(liveFeatures().length);
    });
    await step('Open /blog: tools and features listed, no post', async () => {
      const response = await page.goto('/blog');
      expect(response?.status()).toBe(200);
      await expect(page.locator('#root h1')).toHaveText(SITE_COPY.ar.blog.index);
      await expect(page.locator('.site-row')).toHaveCount(2 + liveFeatures().length);
    });
    await step('Open /blog/vat-18: no named reviewer, a real 404', async () => {
      const response = await page.goto('/blog/vat-18');
      expect(response?.status()).toBe(404);
    });
  });
});
