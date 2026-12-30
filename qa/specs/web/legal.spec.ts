import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { chooseLanguageScript, LANGUAGE_KEYS, en as enCopy, ar as arCopy } from '../../support/i18n';
import { readFileSync } from 'node:fs';

interface TermsText {
  title: string;
  updated: string;
  sections: Array<{ title: string }>;
}
/** Read from disk: Playwright loads specs as plain ES modules, which import JSON only with an attribute. */
const text = (language: 'en' | 'ar', version = '2026-10-19'): TermsText =>
  JSON.parse(readFileSync(new URL(`../../../src/content/legal/terms/${version}.${language}.json`, import.meta.url), 'utf8')) as TermsText;
const en = text('en');
const ar = text('ar');
/** The latest version, which /terms shows (MUT-382); 2026-10-19 stays published at its own address. */
const latest = { en: text('en', '2026-12-30'), ar: text('ar', '2026-12-30') };
/** The privacy policy's copy, from the app's own translation files, so a copy change needs no spec change. */
const privacy = { en: enCopy.landing.privacyPolicy, ar: arCopy.landing.privacyPolicy };

/**
 * MUT-324 (ADR-102): the terms of service and the privacy policy's hosted
 * accounts section, in a real browser on the web build: routing through the
 * Netlify-style SPA fallback, the on-demand text, RTL and the 375px layout.
 */
async function preferLanguage(page: Page, language: 'en' | 'ar') {
  await page.addInitScript(chooseLanguageScript, [LANGUAGE_KEYS, language] as [typeof LANGUAGE_KEYS, 'en' | 'ar']);
}

test('/terms shows the frozen terms in English and Arabic, each version at its own address', { tag: '@web.legal.terms-page' }, async ({ page, step }) => {
  await step('Open /terms in English: every section, the latest version line, and the English text prevails', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 2, name: latest.en.sections[0]!.title })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: latest.en.title })).toBeVisible();
    for (const section of latest.en.sections) await expect(page.getByRole('heading', { level: 2, name: section.title })).toBeVisible();
    await expect(page.getByText(latest.en.updated)).toBeVisible();
    await expect(page.getByRole('main')).toContainText('English text prevails');
  });

  await step('Open /terms/2026-10-19: the earlier frozen text, at its own address', async () => {
    await page.goto('/terms/2026-10-19');
    await expect(page.getByRole('heading', { level: 2, name: en.sections[0]!.title })).toBeVisible();
    await expect(page.getByText(en.updated)).toBeVisible();
  });

  await step('Open an unknown version: it says so and links to the current terms', async () => {
    await page.goto('/terms/2001-01-01');
    await expect(page.getByRole('heading', { level: 1, name: /doesn.t exist/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'the current terms' })).toHaveAttribute('href', '/en/terms');
  });

  await step('In Arabic at phone width: right to left, every section, nothing scrolls sideways', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await preferLanguage(page, 'ar');
    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 2, name: latest.ar.sections[0]!.title })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    for (const section of latest.ar.sections) await expect(page.getByRole('heading', { level: 2, name: section.title })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/terms in Arabic at 375px');
  });
});

test('a portal link opens the terms in the language the portal records, without changing the site language', { tag: '@web.legal.terms-linked-language' }, async ({ page, step }) => {
  await step('With the site in Arabic, open /terms/2026-10-19?lang=en: the English text, left to right', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/terms/2026-10-19?lang=en');
    const title = page.getByRole('heading', { level: 1, name: en.title });
    await expect(title).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: en.sections[0]!.title })).toBeVisible();
    const text = title.locator('xpath=..');
    await expect(text).toHaveAttribute('lang', 'en');
    await expect(text).toHaveAttribute('dir', 'ltr');
  });

  await step('Open /terms without ?lang: the site is still in Arabic', async () => {
    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 1, name: ar.title })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

test('a link from the phone or the portal opens the privacy policy in its language, without changing the site language', { tag: '@web.legal.privacy-linked-language' }, async ({ page, step }) => {
  /** The element that carries the policy's own language and direction. */
  const policy = (title: string) => page.getByRole('heading', { level: 1, name: title }).locator('xpath=..');

  await step('With the site in Arabic, open /privacy?lang=en: the English policy, left to right', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/privacy?lang=en');
    await expect(page.getByRole('heading', { level: 2, name: privacy.en.retention.title })).toBeVisible();
    await expect(policy(privacy.en.title)).toHaveAttribute('lang', 'en');
    await expect(policy(privacy.en.title)).toHaveAttribute('dir', 'ltr');
  });

  await step('Open /privacy without ?lang: the site is still in Arabic', async () => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 1, name: privacy.ar.title })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  await step('With the site in English, open /privacy?lang=ar: the Arabic policy, right to left; the site stays in English', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy?lang=ar');
    await expect(policy(privacy.ar.title)).toHaveAttribute('lang', 'ar');
    await expect(policy(privacy.ar.title)).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });

  await step('Open /privacy?lang=fr: the site language', async () => {
    await page.goto('/privacy?lang=fr');
    await expect(page.getByRole('heading', { level: 1, name: privacy.en.title })).toBeVisible();
    await expect(policy(privacy.en.title)).not.toHaveAttribute('lang', /./);
  });
});

test('the terms are linked from the privacy policy footer and the /hosted form', { tag: '@web.legal.links' }, async ({ page, step }) => {
  await step('The privacy policy footer links the terms', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy');
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/en/terms');
  });

  await step('The /hosted request form links the terms of service under its button', async () => {
    await page.goto('/hosted');
    await expect(page.locator('.hosted-notice').getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/en/terms');
  });
});

test('the website publishes the list of released terms versions', { tag: '@web.legal.terms-manifest' }, async ({ page, step }) => {
  await step('Fetch /legal/terms-versions.json: 2026-10-19, 2026-10-26, 2026-12-07 and 2026-12-30, each with an English and an Arabic sha256', async () => {
    const res = await page.request.get('/legal/terms-versions.json');
    expect(res.ok()).toBe(true);
    const manifest = (await res.json()) as { versions: Array<{ version: string; sha256: Record<string, string> }> };
    for (const version of ['2026-10-19', '2026-10-26', '2026-12-07', '2026-12-30']) {
      const entry = manifest.versions.find((v) => v.version === version);
      expect(entry?.sha256.en, version).toMatch(/^[0-9a-f]{64}$/);
      expect(entry?.sha256.ar, version).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

/** MUT-1065: the partner terms' text (the hashed file) and the site's status lines, read from disk like the terms above. */
const partnerText = (language: 'en' | 'ar') =>
  JSON.parse(readFileSync(new URL(`../../../src/content/legal/partner-terms/2026-12-08.${language}.json`, import.meta.url), 'utf8')) as { title: string; sections: Array<{ title: string }> };
const partnerCopy = { en: enCopy.landing.partnerTerms, ar: arCopy.landing.partnerTerms };

test('/partner-terms shows the draft line until the operator makes the terms final, then "In force from <date>" (MUT-1065)', { tag: '@web.legal.partner-terms-status' }, async ({ page, step, partnerTermsStatus }) => {
  await step('Open /partner-terms in Arabic while the terms are a draft: every section and the draft line', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/partner-terms');
    const text = partnerText('ar');
    await expect(page.getByRole('heading', { level: 1, name: text.title })).toBeVisible();
    for (const section of text.sections) await expect(page.getByRole('heading', { level: 2, name: section.title })).toBeVisible();
    await expect(page.getByText(partnerCopy.ar.draft.replace('{date}', '8 كانون الأول 2026'))).toBeVisible();
    expect(partnerTermsStatus!.requests()).toBeGreaterThanOrEqual(1);
  });

  await step('The operator makes the terms final; reload: the draft line is gone and the page says it is in force from that day', async () => {
    partnerTermsStatus!.set({ state: 'FINAL', finalAt: '2026-12-03T09:00:00.000Z' });
    await page.reload();
    await expect(page.getByText(partnerCopy.ar.inForce.replace('{date}', '3 كانون الأول 2026'))).toBeVisible();
    await expect(page.getByText(partnerCopy.ar.draft.replace('{date}', '8 كانون الأول 2026'))).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  await step('Switch to English: "In force from December 3, 2026"', async () => {
    await page.locator('.landing-lang-option[lang="en"]').click();
    await expect(page.getByRole('heading', { level: 1, name: partnerText('en').title })).toBeVisible();
    await expect(page.getByText(partnerCopy.en.inForce.replace('{date}', 'December 3, 2026'), { exact: true })).toBeVisible();
  });
});

test('the privacy policy says who is responsible, what is kept, who receives it, for how long and the rights, in English and Arabic', { tag: '@web.legal.privacy-notice' }, async ({ page, step }) => {
  for (const language of ['en', 'ar'] as const) {
    const copy = privacy[language];
    await step(`Open /privacy in ${language === 'en' ? 'English' : 'Arabic'}: eight short sections, dated`, async () => {
      await preferLanguage(page, language);
      await page.goto('/privacy');
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
      await expect(page.getByText(copy.updated)).toBeVisible();
      await expect(page.locator('.privacy-policy-section')).toHaveCount(8);
      const section = (title: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name: title }) });
      await expect(section(copy.responsible.title)).toContainText('Barmajiyat Ltd, 65 London Wall, UK');
      for (const item of Object.values(copy.recipients.items)) await expect(section(copy.recipients.title)).toContainText(item);
      for (const item of Object.values(copy.retention.items)) await expect(section(copy.retention.title)).toContainText(item);
      await expect(section(copy.yourRights.title)).toContainText('ICO');
    });
  }
});
