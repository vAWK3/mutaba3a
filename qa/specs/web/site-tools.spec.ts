import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { actAsPerson, type AnalyticsSpy, type SentEvent } from '../../support/posthog';
import { MOBILE_APP_LINKS, storeLinkUrl } from '../../../src/content/download-config';
import { formatHelpDate } from '../../../src/pages/landing/help/copy';
import { FEATURES, liveFeatures } from '../../../src/pages/landing/site/siteContent';
import { SITE_COPY } from '../../../src/pages/landing/site/siteCopy';

/**
 * MUT-2020, 2021, 2022 (epic MUT-2005): the website's calculators, feature pages, blog and app call to action, on
 * the website's dev build (the `web` app). Copy is read from siteCopy.ts, so an approved wording change never needs a
 * spec change. Arabic is the default (right to left); English is under /en, Hebrew under /he.
 */

type Lang = 'ar' | 'en' | 'he';
const DIR: Record<Lang, 'rtl' | 'ltr'> = { ar: 'rtl', en: 'ltr', he: 'rtl' };
const at = (lang: Lang, path: string) => (lang === 'ar' ? path : `/${lang}${path}`);

async function open(page: Page, lang: Lang, path: string) {
  await page.goto(at(lang, path));
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('html')).toHaveAttribute('dir', DIR[lang]);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

const result = (page: Page) => page.locator('[data-part="site-result"]');
const dateInput = (page: Page) => page.locator('[data-tool="due"] input[type="text"]').first();
const amountInput = (page: Page, lang: Lang) => page.getByLabel(SITE_COPY[lang].tools.amount, { exact: true }).first();

async function nextEvent(analytics: AnalyticsSpy, name: string): Promise<SentEvent> {
  const sent = () => analytics.events().some((e) => e.event === name);
  try {
    await expect.poll(sent, { timeout: 15_000 }).toBe(true);
  } catch {
    throw new Error(`no ${name} sent; sent: ${analytics.events().map((e) => e.event).join(', ') || 'nothing'}`);
  }
  return analytics.events().find((e) => e.event === name)!;
}

test('the Tools index lists both calculators in three languages and the header reaches Features and Blog', { tag: '@web.site-tools.tools-index' }, async ({ page, step }) => {
  await step('Open /tools: Arabic, right to left, both calculators listed', async () => {
    await open(page, 'ar', '/tools');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(SITE_COPY.ar.tools.index);
    await expect(page.getByRole('link', { name: new RegExp(SITE_COPY.ar.tools.vat.title) })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(SITE_COPY.ar.tools.due.title) })).toBeVisible();
    await attachScreenshot(page, 'tools index ar');
  });
  await step('Press the English language link', async () => {
    await page.locator('.help-lang a[data-language="en"]').click();
    await expect(page).toHaveURL(/\/en\/tools$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(SITE_COPY.en.tools.index);
  });
  await step('Press the Hebrew language link', async () => {
    await page.locator('.help-lang a[data-language="he"]').click();
    await expect(page).toHaveURL(/\/he\/tools$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(SITE_COPY.he.tools.index);
  });
  await step('Press Features, then Blog, in the header', async () => {
    await page.locator('header').getByRole('link', { name: SITE_COPY.he.nav.features }).click();
    await expect(page).toHaveURL(/\/he\/features$/);
    await page.locator('header').getByRole('link', { name: SITE_COPY.he.nav.blog }).click();
    await expect(page).toHaveURL(/\/he\/blog$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(SITE_COPY.he.blog.index);
  });
});

test('the VAT calculator answers at once and recomputes before and including VAT', { tag: '@web.site-tools.vat-calculator' }, async ({ page, step }) => {
  const copy = SITE_COPY.ar.tools;
  await step('Open the VAT calculator (Arabic): the fixed example answers before anything is typed', async () => {
    await open(page, 'ar', '/tools/vat-calculator');
    await expect(result(page)).toContainText('1,180.00 ₪');
    await expect(result(page)).toContainText('180.00 ₪');
    await attachScreenshot(page, 'vat example ar');
  });
  await step('Type 250.50 before VAT', async () => {
    await amountInput(page, 'ar').fill('250.50');
    await expect(result(page)).toContainText('295.59 ₪');
    await expect(result(page)).toContainText('45.09 ₪');
  });
  await step('Choose Including VAT', async () => {
    await page.getByLabel(copy.incVat).check();
    await expect(result(page)).toContainText('250.50 ₪');
    await expect(result(page)).toContainText('38.21 ₪');
    await expect(result(page)).toContainText('212.29 ₪');
  });
  await step('Clear the amount: it asks for an amount', async () => {
    await amountInput(page, 'ar').fill('');
    await expect(result(page)).toContainText(copy.enterAmount);
    await expect(page.getByRole('button', { name: copy.copyResult })).toHaveCount(0);
  });
});

test('the due-date calculator counts end of month plus days or days from the invoice, and refuses an impossible date', { tag: '@web.site-tools.due-date' }, async ({ page, step }) => {
  const copy = SITE_COPY.ar.tools;
  await step('Open the due-date calculator (Arabic): the example is end of month + 60', async () => {
    await open(page, 'ar', '/tools/payment-due-date');
    await expect(result(page)).toContainText(formatHelpDate('2027-05-30', 'ar'));
    await expect(result(page)).toContainText(copy.weekdays[0]!);
    await attachScreenshot(page, 'due example ar');
  });
  await step('Count from the invoice date instead', async () => {
    await page.getByRole('radio', { name: copy.fromInvoice }).check();
    await expect(result(page)).toContainText(formatHelpDate('2027-05-09', 'ar'));
  });
  await step('Type 2027-02-30 as the invoice date', async () => {
    await dateInput(page).fill('2027-02-30');
    await expect(result(page)).toContainText(copy.invalidDate);
    await expect(page.getByRole('button', { name: copy.copyResult })).toHaveCount(0);
  });
});

test('Copy result and Link to this result use the clipboard, and the shared link opens with the same values', { tag: '@web.site-tools.share-result' }, async ({ page, step, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const copy = SITE_COPY.en.tools;
  await step('Open the VAT calculator (English) and type 400', async () => {
    await open(page, 'en', '/tools/vat-calculator');
    await amountInput(page, 'en').fill('400');
    await page.getByLabel(copy.incVat).check();
    await expect(result(page)).toContainText('₪400.00');
  });
  await step('Press Copy result', async () => {
    await page.getByRole('button', { name: copy.copyResult }).click();
    await expect(page.getByRole('button', { name: copy.copied }).first()).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain('₪400.00');
  });
  let link = '';
  await step('Press Link to this result', async () => {
    await page.getByRole('button', { name: copy.linkToResult }).click();
    link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(/\/en\/tools\/vat-calculator\?/);
    expect(link).toContain('amount=400');
  });
  await step('Open the copied link: the same values', async () => {
    await page.goto(link);
    await expect(amountInput(page, 'en')).toHaveValue('400');
    await expect(page.getByLabel(copy.incVat)).toBeChecked();
    await expect(result(page)).toContainText('₪400.00');
  });
});

test('both calculators read right in English and Hebrew', { tag: '@web.site-tools.tool-languages' }, async ({ page, step }) => {
  await step('Open the VAT calculator in English: left to right', async () => {
    await open(page, 'en', '/tools/vat-calculator');
    await expect(result(page)).toContainText('₪1,180.00');
    await expectNoHorizontalOverflow(page);
  });
  await step('Open the due-date calculator in Hebrew: right to left, the date kept readable', async () => {
    await open(page, 'he', '/tools/payment-due-date');
    await expect(result(page)).toContainText(formatHelpDate('2027-05-30', 'he'));
    await expect(dateInput(page)).toHaveAttribute('dir', 'ltr');
    await expectNoHorizontalOverflow(page);
    await attachScreenshot(page, 'due example he');
  });
});

test('the Features index lists the live features and each page shows its steps', { tag: '@web.site-tools.features' }, async ({ page, step }) => {
  const live = liveFeatures();
  const first = FEATURES[0]!;
  await step('Open /features: only the live features are listed', async () => {
    await open(page, 'ar', '/features');
    await expect(page.locator('.site-list .site-row')).toHaveCount(live.length);
    await expect(page.locator('.site-list')).not.toContainText(FEATURES.find((f) => f.slug === 'cheques')!.title.ar);
    await attachScreenshot(page, 'features index ar');
  });
  await step('Open the first feature', async () => {
    await page.getByRole('link', { name: new RegExp(first.title.ar) }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(first.title.ar);
    await expect(page.locator('.site-steps li')).toHaveText([...first.steps.ar]);
    await expect(page.getByText(SITE_COPY.ar.features.worksOn)).toBeVisible();
  });
  await step('Its related help page link opens the help page', async () => {
    await page.locator('.site-related a').click();
    await expect(page).toHaveURL(/\/help\/which-document-when$/);
  });
  await step('Open /features/cheques: not built, so the not-found page', async () => {
    await page.goto('/features/cheques');
    await expect(page.locator('.site-steps')).toHaveCount(0);
    await expect(page.locator('[data-help-page="not_found"]')).toBeVisible();
  });
});

test('the Blog is one searchable list of tools and features and publishes nothing unreviewed', { tag: '@web.site-tools.blog' }, async ({ page, step }) => {
  const copy = SITE_COPY.en;
  await step('Open /en/blog: tools and features, each tagged', async () => {
    await open(page, 'en', '/blog');
    await expect(page.locator('.site-row')).toHaveCount(2 + liveFeatures().length);
    await expect(page.locator('.help-type-tag', { hasText: copy.blog.kinds.post })).toHaveCount(0);
    await attachScreenshot(page, 'blog index en');
  });
  await step('Search for the VAT question', async () => {
    await page.getByRole('searchbox', { name: copy.blog.search }).fill('VAT');
    await expect(page.locator('.site-row')).toHaveCount(1);
    await expect(page.locator('.site-row')).toContainText(copy.tools.vat.question);
  });
  await step('Clear it and pick the Features filter', async () => {
    await page.getByRole('searchbox', { name: copy.blog.search }).fill('');
    await page.getByRole('button', { name: copy.features.index, exact: true }).click();
    await expect(page.locator('.site-row')).toHaveCount(liveFeatures().length);
    await expect(page.getByRole('button', { name: copy.features.index, exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
  await step('Open /en/blog/vat-18: no named reviewer, so not published', async () => {
    await page.goto('/en/blog/vat-18');
    await expect(page.locator('[data-help-page="not_found"]')).toBeVisible();
  });
});

test('a tool or feature page ends with one app action: a QR on a desktop, the phone own store badge on a phone', { tag: '@web.site-tools.app-cta' }, async ({ page, step, browser }) => {
  await step('Open the VAT calculator on a desktop: a QR under the result', async () => {
    await open(page, 'en', '/tools/vat-calculator');
    const cta = page.locator('.site-cta[data-cta-placement="tool_result"]');
    await cta.scrollIntoViewIfNeeded();
    await expect(cta.locator('.site-cta-qr svg')).toBeVisible();
    await expect(cta.locator('.site-cta-phone img.site-badge')).toHaveCount(2);
    await attachScreenshot(page, 'cta desktop');
  });
  await step('Open a feature page: the same action at the end of the page', async () => {
    await open(page, 'en', `/features/${FEATURES[0]!.slug}`);
    const cta = page.locator('.site-cta[data-cta-placement="page_end"]');
    await cta.scrollIntoViewIfNeeded();
    await expect(cta.locator('.site-cta-qr svg')).toBeVisible();
  });
  const phones: Array<{ name: string; ua: string; os: 'ios' | 'android'; link: string | null }> = [
    { name: 'an iPhone', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', os: 'ios', link: storeLinkUrl(MOBILE_APP_LINKS.ios) },
    { name: 'an Android phone', ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Mobile Safari/537.36', os: 'android', link: storeLinkUrl(MOBILE_APP_LINKS.android) },
  ];
  for (const phone of phones) {
    await step(`Open the VAT calculator as ${phone.name}: its own store link, with the site campaign`, async () => {
      const context = await browser.newContext({ userAgent: phone.ua, viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
      try {
        const mobile = await context.newPage();
        await mobile.goto('/en/tools/vat-calculator');
        const cta = mobile.locator('.site-cta');
        await cta.scrollIntoViewIfNeeded();
        await expect(cta).toHaveAttribute('data-os', phone.os);
        const store = cta.locator(`a[data-store="${phone.os}"]`);
        await expect(store).toBeVisible();
        if (phone.link) expect(await store.getAttribute('href')).toContain(new URL(phone.link).hostname);
        expect(await store.getAttribute('href')).toMatch(/mutaba3a-site-tool/);
        const badge = store.locator('img.site-badge');
        await expect(badge).toHaveAttribute('src', phone.os === 'ios' ? '/badges/app-store-en.svg' : '/badges/google-play-en.svg');
        await expect(badge).toHaveAttribute('alt', phone.os === 'ios' ? 'App Store' : 'Google Play');
        expect(await badge.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
        expect(await badge.evaluate((img: HTMLImageElement) => img.getBoundingClientRect().height)).toBeGreaterThanOrEqual(40);
        await expectNoHorizontalOverflow(mobile);
        await attachScreenshot(mobile, `cta ${phone.os}`);
      } finally {
        await context.close();
      }
    });
  }
});

test('the pages count views and calculator use, never the figures typed', { tag: '@web.site-tools.events' }, async ({ page, step, analytics, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await actAsPerson(page);
  await context.route('https://apps.apple.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>App Store (QA stand-in)</title>' }));
  await context.route('https://play.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Google Play (QA stand-in)</title>' }));
  const copy = SITE_COPY.en.tools;
  await step('Open the VAT calculator: the page, tool, result and app action events arrive', async () => {
    await open(page, 'en', '/tools/vat-calculator');
    expect((await nextEvent(analytics, 'landing_page_viewed')).properties).toMatchObject({ page_kind: 'tool' });
    expect((await nextEvent(analytics, 'landing_tool_viewed')).properties).toMatchObject({ tool: 'vat' });
    expect((await nextEvent(analytics, 'landing_tool_result_shown')).properties).toMatchObject({ tool: 'vat' });
    // The tool page's action is already on screen at load: counted once counting starts
    expect((await nextEvent(analytics, 'landing_app_cta_seen')).properties).toMatchObject({ from: 'tool', placement: 'tool_result' });
  });
  await step('Change the amount and the mode: the input names arrive, not the values', async () => {
    const inputs = () => analytics.events().filter((e) => e.event === 'landing_tool_input_changed').map((e) => e.properties.input);
    await amountInput(page, 'en').fill('7777.77');
    await expect.poll(inputs, { timeout: 15_000 }).toEqual(['amount']);
    await page.getByLabel(copy.incVat).check();
    await expect.poll(inputs, { timeout: 15_000 }).toEqual(['amount', 'mode']);
  });
  await step('Copy the result and its link', async () => {
    await page.getByRole('button', { name: copy.copyResult }).click();
    await page.getByRole('button', { name: copy.linkToResult }).click();
    expect((await nextEvent(analytics, 'landing_tool_result_copied')).properties).toMatchObject({ tool: 'vat' });
    expect((await nextEvent(analytics, 'landing_tool_result_shared')).properties).toMatchObject({ tool: 'vat' });
  });
  await step('Open a feature page, scroll to the app action and press the App Store link', async () => {
    // A short window keeps the action below the first screen, so the scroll is what shows it
    await page.setViewportSize({ width: 1280, height: 360 });
    await open(page, 'en', `/features/${FEATURES[0]!.slug}`);
    await expect.poll(() => analytics.events().filter((e) => e.event === 'landing_page_viewed').length, { timeout: 15_000 }).toBe(2);
    const cta = page.locator('.site-cta');
    await cta.scrollIntoViewIfNeeded();
    await expect.poll(() => analytics.events().some((e) => e.event === 'landing_app_cta_seen' && e.properties.from === 'feature' && e.properties.placement === 'page_end'), { timeout: 15_000 }).toBe(true);
    if (await cta.locator('a[data-store="ios"]').count()) {
      const popup = page.waitForEvent('popup').catch(() => null);
      await cta.locator('a[data-store="ios"]').evaluate((a: HTMLAnchorElement) => { a.target = '_blank'; a.click(); });
      await popup;
      expect((await nextEvent(analytics, 'landing_store_tapped')).properties).toMatchObject({ store: 'app_store', from: 'feature' });
    }
  });
  await step('No amount or date appears in any event', async () => {
    const wire = JSON.stringify(analytics.events());
    for (const figure of ['7777', '1180', '2027-']) expect(wire).not.toContain(figure);
  });
});
