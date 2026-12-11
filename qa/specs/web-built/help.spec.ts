import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { expectOnlyKnownAxeViolations } from '../../support/axe';
import { HELP_COPY, SUPPORT_EMAIL } from '../../../src/pages/landing/help/copy';

/**
 * MUT-692: the help centre on the website as built (qa/support/web-built.mjs, with VITE_HELP_DRAFTS=1 so the draft
 * fixtures render): the index, the explainer and Q and A templates in Arabic, English and Hebrew, the language
 * switch, the not-in-Hebrew page and the per-language 404.
 */

const PAGES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/content/help/pages');
const read = (slug: string) => JSON.parse(fs.readFileSync(path.join(PAGES, `${slug}.json`), 'utf8'));
const EXPLAINER = read('what-is-an-allocation-number');
const QA = read('allocation-number-not-issued');
const NO_HEBREW = read('keep-receipts-for-your-accountant');
const WHEN_REQUIRED = read('allocation-number-when-required');
const WHICH_DOCUMENT = read('which-document-when');
const CREDIT_NOTE = read('credit-note');
const VAT_EXPENSES = read('vat-on-expenses');

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('the help index is real HTML in Arabic and English', { tag: '@web-built.help.index' }, async ({ page, step }) => {
    await step('Open /help with JavaScript off: Arabic, right to left, the topic cards', async () => {
      const response = await page.goto('/help');
      expect(response?.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('#root h1')).toHaveText(HELP_COPY.ar.helpCentre);
      await expect(page.locator('.help-card[data-cluster="allocation"]')).toBeVisible();
      await expect(page.locator('link[rel="alternate"][hreflang="he"]')).toHaveCount(1);
      await attachScreenshot(page, 'no-js /help');
    });
    await step('Open /en/help with JavaScript off: English, left to right', async () => {
      await page.goto('/en/help');
      await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
      await expect(page.locator('#root h1')).toHaveText(HELP_COPY.en.helpCentre);
    });
  });
});

test('the index opens a page with its answer, source and support address; keyboard, contrast and 375 px', { tag: '@web-built.help.index' }, async ({ page, step }) => {
  await step('Open /help and follow the allocation number page from its topic card', async () => {
    await page.goto('/help');
    await page.locator('.help-card[data-cluster="allocation"]').getByRole('link', { name: EXPLAINER.title.ar }).click();
    await expect(page).toHaveURL(/\/help\/what-is-an-allocation-number$/);
  });
  await step('The explainer: title, the one-sentence answer, the source and the support address', async () => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(EXPLAINER.title.ar);
    await expect(page.locator('.help-lead')).toHaveText(EXPLAINER.lead.ar);
    await expect(page.locator('[data-part="help-sources"] a')).toHaveAttribute('href', EXPLAINER.sources[0].url);
    await expect(page.locator('[data-part="help-sources"] a')).toHaveAttribute('target', '_blank');
    await expect(page.locator('[data-part="help-support"]')).toContainText(SUPPORT_EMAIL);
    await expect(page.locator('[data-part="help-cta"]')).toBeVisible();
    await attachScreenshot(page, 'explainer ar');
  });
  await step('The topic list marks this page and leads to the questions page', async () => {
    await expect(page.locator('.help-rail a[aria-current="page"]')).toHaveText(EXPLAINER.title.ar);
    await page.locator('.help-rail').getByRole('link', { name: QA.title.ar }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(QA.title.ar);
    await expect(page.locator('.help-qa-item h2')).toHaveCount(QA.qa.length);
    await expect(page.locator('#q1')).toHaveText(QA.qa[0].q.ar);
    await attachScreenshot(page, 'questions ar');
  });
  await step('Keyboard: the skip link first, then the header, the switch and the page links', async () => {
    await page.keyboard.press('Tab');
    await expect(page.locator('.landing-skip-link')).toBeFocused();
    await page.keyboard.press('Enter');
    const reached = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const part = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return '';
        if (el.closest('.help-lang')) return 'switch';
        if (el.closest('.help-rail')) return 'rail';
        if (el.closest('[data-part="help-sources"]')) return 'source';
        if (el.closest('[data-part="help-support"]')) return 'support';
        return '';
      });
      if (part) reached.add(part);
    }
    expect([...reached].sort()).toEqual(expect.arrayContaining(['rail', 'source', 'support']));
  });
  for (const scheme of ['light', 'dark'] as const) {
    await step(`Axe in ${scheme}: no unexpected rule`, async () => {
      await page.emulateMedia({ colorScheme: scheme });
      await expectOnlyKnownAxeViolations(page, 'help');
    });
  }
  await step('At 375 px: nothing scrolls sideways on the page and the index', async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await noSidewaysScroll(page);
    await attachScreenshot(page, 'questions 375');
    await page.goto('/help');
    await noSidewaysScroll(page);
    await attachScreenshot(page, 'index 375');
  });
});

test('the switch moves between the page\'s languages; a page without Hebrew offers Arabic or English', { tag: '@web-built.help.language-switch' }, async ({ page, step }) => {
  await step('On the allocation number page, switch to English', async () => {
    await page.goto('/help/what-is-an-allocation-number');
    await page.locator('.help-lang a[data-language="en"]').click();
    await expect(page).toHaveURL(/\/en\/help\/what-is-an-allocation-number$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(EXPLAINER.title.en);
    await expect(page.locator('[data-part="help-cta"]')).toContainText(/Create an account|Request an account/);
  });
  await step('Switch to Hebrew: right to left, Hebrew interface text', async () => {
    await page.locator('.help-lang a[data-language="he"]').click();
    await expect(page).toHaveURL(/\/he\/help\/what-is-an-allocation-number$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(EXPLAINER.title.he);
    await expect(page.locator('.help-header-link')).toHaveText(HELP_COPY.he.help);
    await expect(page.locator('[data-part="help-support"]')).toContainText(HELP_COPY.he.contact);
    await attachScreenshot(page, 'explainer he');
  });
  await step('The receipts page offers Arabic and English only', async () => {
    await page.goto(`/help/${NO_HEBREW.slug}`);
    await expect(page.locator('.help-lang a')).toHaveCount(2);
    await expect(page.locator('.help-lang a[data-language="he"]')).toHaveCount(0);
  });
  await step('/he/help/<receipts page>: stays put, noindex, offers العربية and English', async () => {
    const response = await page.goto(`/he/help/${NO_HEBREW.slug}`);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/he/help/${NO_HEBREW.slug}$`));
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HELP_COPY.he.notInLanguage!);
    const offer = page.locator('[data-part="help-not-in-language"] .help-button');
    await expect(offer).toHaveText(['العربية', 'English']);
    await attachScreenshot(page, 'not in Hebrew');
    await expectOnlyKnownAxeViolations(page, 'help');
    await offer.nth(1).click();
    await expect(page).toHaveURL(new RegExp(`/en/help/${NO_HEBREW.slug}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_HEBREW.title.en);
  });
  await step('The Hebrew index names the topics that are in Arabic and English only', async () => {
    await page.goto('/he/help');
    // The QA build also carries the draft MUT-1079 page, which has Hebrew, so the receipts cluster shows in Hebrew and the
    // "also in Arabic and English" line (topics with no Hebrew page at all) has nothing to name; the page without Hebrew is not listed.
    await expect(page.locator(`a[href$="/${NO_HEBREW.slug}"]`)).toHaveCount(0);
    await expect(page.locator('[data-part="help-also-in"]')).toHaveCount(0);
  });
});

test('an unknown help address answers 404 in the language of its path', { tag: '@web-built.help.not-found' }, async ({ page, step }) => {
  const cases = [
    { path: '/help/no-such-page', title: HELP_COPY.ar.notFound, lang: 'ar' },
    { path: '/en/help/no-such-page', title: HELP_COPY.en.notFound, lang: 'en' },
    { path: '/he/help/no-such-page', title: HELP_COPY.he.notFound, lang: 'he' },
  ];
  for (const { path: address, title, lang } of cases) {
    await step(`Open ${address}: 404, the heading in ${lang}, the support address`, async () => {
      const response = await page.goto(address);
      expect(response?.status()).toBe(404);
      await expect(page.locator(`section[lang="${lang}"] h1`)).toHaveText(title);
      await expect(page.locator(`section[lang="${lang}"]`)).toContainText(SUPPORT_EMAIL);
      await attachScreenshot(page, `404 ${lang}`);
    });
  }
  await step('Follow the Hebrew 404\'s link: the Hebrew help index', async () => {
    await page.getByRole('link', { name: HELP_COPY.he.toHelp }).click();
    await expect(page).toHaveURL(/\/he\/help$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HELP_COPY.he.helpCentre);
  });
});

test.describe('guide pages (MUT-678)', () => {
  const GUIDES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/content/guides');
  const guide = (id: string) => JSON.parse(fs.readFileSync(path.join(GUIDES, `${id}.json`), 'utf8'));

  test.use({ javaScriptEnabled: false });

  test('a guide is a how-to page: steps, availability, structured data and Hebrew', { tag: '@web-built.help.guide-page' }, async ({ page, step }) => {
    const tax = guide('tax-authority');
    await step('Open /help/tax-authority with JavaScript off: title, lead, one list item per step, the on-request line, the source', async () => {
      const response = await page.goto('/help/tax-authority');
      expect(response?.status()).toBe(200);
      await expect(page.locator('#root h1')).toHaveText(tax.title.ar);
      await expect(page.locator('.help-lead')).toHaveText(tax.lead.ar);
      await expect(page.locator('.help-step')).toHaveCount(tax.steps.length);
      await expect(page.locator('[data-part="help-on-request"]')).toHaveText(HELP_COPY.ar.onRequest);
      await expect(page.locator('[data-part="help-if-stuck"]')).toHaveText(tax.ifStuck.ar);
      await expect(page.locator('[data-part="help-sources"] a')).toHaveAttribute('href', tax.source.url);
      await attachScreenshot(page, 'no-js /help/tax-authority');
    });
    await step('The head carries one Article and one BreadcrumbList, never FAQPage or HowTo', async () => {
      const blocks = await page.locator('script[type="application/ld+json"]').evaluateAll((nodes) => nodes.map((node) => JSON.parse(node.textContent ?? '{}')['@type']));
      expect(blocks.sort()).toEqual(['Article', 'BreadcrumbList']);
    });
    await step('Accountant access does not say on request; /he/help/tax-authority is right to left Hebrew', async () => {
      await page.goto('/help/accountant-access');
      await expect(page.locator('[data-part="help-on-request"]')).toHaveCount(0);
      await page.goto('/he/help/tax-authority');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('#root h1')).toHaveText(tax.title.he);
    });
    // MUT-1709: issue-first-invoice has its own Hebrew now, so its Hebrew page is a real one (a page with no
    // Hebrew, keep-receipts-for-your-accountant, stays noindex: web-built.help.receipts-cluster)
    await step('/he/help/issue-first-invoice is its own Hebrew page: right to left, its Hebrew title, indexable', async () => {
      await page.goto('/he/help/issue-first-invoice');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('#root h1')).toHaveText(guide('issue-first-invoice').title.he);
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    });
  });

  test('every promoted guide is a how-to page in Arabic and English', { tag: '@web-built.help.promoted-guide-pages' }, async ({ page, step }) => {
    const promoted = fs
      .readdirSync(GUIDES)
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.replace(/\.json$/, ''))
      .filter((id) => !['tax-authority', 'issue-first-invoice', 'accountant-access'].includes(id) && guide(id).surfaces.includes('web'));
    // MUT-1523, MUT-1524, MUT-1455 and the phone bundle promoted more
    expect(promoted).toHaveLength(17);
    for (const id of promoted) {
      const g = guide(id);
      await step(`Open /help/${id} and /en/help/${id}: title, lead, one list item per step with its art`, async () => {
        const response = await page.goto(`/help/${id}`);
        expect(response?.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(page.locator('#root h1')).toHaveText(g.title.ar);
        await expect(page.locator('.help-lead')).toHaveText(g.lead.ar);
        await expect(page.locator('.help-step')).toHaveCount(g.steps.length);
        await expect(page.locator('.help-step .help-scene svg')).toHaveCount(g.steps.length);
        await page.goto(`/en/help/${id}`);
        await expect(page.locator('#root h1')).toHaveText(g.title.en);
        await expect(page.locator('.help-step')).toHaveCount(g.steps.length);
      });
    }
  });
});

test('the allocation cluster: dated threshold, the how-to, English and Hebrew, the source', { tag: '@web-built.help.allocation-cluster' }, async ({ page, step }) => {
  const rule = WHEN_REQUIRED.blocks.find((block: { kind: string }) => block.kind === 'dated-rule');
  await step('Open the page: the threshold sits in one dated note attributed to the Tax Authority', async () => {
    await page.goto(`/help/${WHEN_REQUIRED.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(WHEN_REQUIRED.title.ar);
    await expect(page.locator('[data-part="help-rule"]')).toHaveCount(1);
    await expect(page.locator('[data-part="help-rule"]')).toContainText(rule.text.ar);
    await expect(page.locator('[data-part="help-rule"] time')).toHaveAttribute('datetime', rule.asOf);
    await expect(page.locator('main')).toContainText('سلطة الضرائب');
    // MUT-695/696/697: published after the accountant's review (src/content/help/reviews.json), so the page names it
    await expect(page.locator('[data-part="help-reviewed"]')).toHaveCount(1);
    await attachScreenshot(page, 'when required ar');
  });
  await step('Follow the topic list to the how-to and back', async () => {
    await page.locator('.help-rail a[href$="/help/tax-authority"]').click();
    await expect(page).toHaveURL(/\/help\/tax-authority$/);
    await expect(page.locator('[data-part="help-howto"]')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/help/${WHEN_REQUIRED.slug}$`));
  });
  await step('Switch to English, then to Hebrew: each keeps the dated note', async () => {
    await page.locator('.help-lang a[data-language="en"]').click();
    await expect(page).toHaveURL(new RegExp(`/en/help/${WHEN_REQUIRED.slug}$`));
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(WHEN_REQUIRED.title.en);
    await expect(page.locator('[data-part="help-rule"]')).toContainText(rule.text.en);
    await page.locator('.help-lang a[data-language="he"]').click();
    await expect(page).toHaveURL(new RegExp(`/he/help/${WHEN_REQUIRED.slug}$`));
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(WHEN_REQUIRED.title.he);
    await expect(page.locator('[data-part="help-rule"]')).toContainText(rule.text.he);
    await attachScreenshot(page, 'when required he');
  });
  await step('The source link opens the Tax Authority page in a new tab', async () => {
    const link = page.locator('[data-part="help-sources"] a');
    await expect(link).toHaveAttribute('href', WHEN_REQUIRED.sources[0].url);
    await expect(link).toHaveAttribute('target', '_blank');
  });
});

test('the documents cluster: which document, a document page, the how-to, English and Hebrew', { tag: '@web-built.help.documents-cluster' }, async ({ page, step }) => {
  await step('Open "which document": the answer, the source and the support address', async () => {
    await page.goto(`/help/${WHICH_DOCUMENT.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(WHICH_DOCUMENT.title.ar);
    await expect(page.locator('.help-lead')).toHaveText(WHICH_DOCUMENT.lead.ar);
    await expect(page.locator('[data-part="help-sources"] a')).toHaveAttribute('href', WHICH_DOCUMENT.sources[0].url);
    await expect(page.locator('[data-part="help-support"]')).toContainText(SUPPORT_EMAIL);
    await attachScreenshot(page, 'which document ar');
  });
  await step('Open the credit note page from the topic list', async () => {
    await page.locator('.help-rail').getByRole('link', { name: CREDIT_NOTE.title.ar }).click();
    await expect(page).toHaveURL(/\/help\/credit-note$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(CREDIT_NOTE.title.ar);
    await expect(page.locator('main')).toContainText('إشعار دائن');
    // MUT-695/696/697: published after the accountant's review (src/content/help/reviews.json), so the page names it
    await expect(page.locator('[data-part="help-reviewed"]')).toHaveCount(1);
    await attachScreenshot(page, 'credit note ar');
  });
  await step('Open the how-to for the first invoice from the topic list', async () => {
    await page.locator('.help-rail a[href$="/help/issue-first-invoice"]').click();
    await expect(page).toHaveURL(/\/help\/issue-first-invoice$/);
    await expect(page.locator('[data-part="help-howto"] .help-steps li').first()).toBeVisible();
    await page.goBack();
  });
  await step('Switch the credit note page to English, then to Hebrew', async () => {
    await page.locator('.help-lang a[data-language="en"]').click();
    await expect(page).toHaveURL(/\/en\/help\/credit-note$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(CREDIT_NOTE.title.en);
    await page.locator('.help-lang a[data-language="he"]').click();
    await expect(page).toHaveURL(/\/he\/help\/credit-note$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(CREDIT_NOTE.title.he);
    await attachScreenshot(page, 'credit note he');
  });
});

test('the receipts cluster: explainer, VAT page, accountant how-to, English, and no Hebrew', { tag: '@web-built.help.receipts-cluster' }, async ({ page, step }) => {
  await step('Open the explainer: its answer, no source block', async () => {
    await page.goto(`/help/${NO_HEBREW.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_HEBREW.title.ar);
    await expect(page.locator('.help-lead')).toHaveText(NO_HEBREW.lead.ar);
    await expect(page.locator('[data-part="help-sources"]')).toHaveCount(0);
    await attachScreenshot(page, 'keep receipts ar');
  });
  await step('Open the VAT on expenses page from the topic list: the source, no amount', async () => {
    await page.locator('.help-rail').getByRole('link', { name: VAT_EXPENSES.title.ar }).click();
    await expect(page).toHaveURL(/\/help\/vat-on-expenses$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(VAT_EXPENSES.title.ar);
    await expect(page.locator('[data-part="help-sources"] a')).toHaveAttribute('href', VAT_EXPENSES.sources[0].url);
    await expect(page.locator('main')).not.toContainText('₪');
    await attachScreenshot(page, 'vat on expenses ar');
  });
  await step('Open the accountant how-to from the topic list', async () => {
    await page.locator('.help-rail a[href$="/help/accountant-access"]').click();
    await expect(page).toHaveURL(/\/help\/accountant-access$/);
    await expect(page.locator('[data-part="help-howto"] .help-steps li').first()).toBeVisible();
    await page.goBack();
  });
  await step('Switch to English, then open the page under /he/help: noindex, Arabic and English offered', async () => {
    await page.locator('.help-lang a[data-language="en"]').click();
    await expect(page).toHaveURL(/\/en\/help\/vat-on-expenses$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(VAT_EXPENSES.title.en);
    const response = await page.goto('/he/help/vat-on-expenses');
    expect(response?.status()).toBe(200);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.locator('[data-part="help-not-in-language"] .help-button')).toHaveText(['العربية', 'English']);
  });
});
