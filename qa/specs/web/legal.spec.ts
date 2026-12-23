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
const latest = { en: text('en', '2026-12-07'), ar: text('ar', '2026-12-07') };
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
    await expect(page.getByRole('heading', { level: 2, name: privacy.en.hostedAccounts.title })).toBeVisible();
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

test('the privacy policy says the usage answer is kept with the account and when it is asked again, and what a push token is', { tag: '@web.legal.privacy-usage-answers' }, async ({ page, step }) => {
  const section = (title: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name: title }) });

  await step('Open the privacy policy in English: "Anonymous usage counts" and the phone section', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy');
    const usage = section(privacy.en.usageAnalytics.title);
    await expect(usage).toContainText("are kept with your account, so your other devices don't ask again");
    await expect(usage).toContainText('After a yes we never ask again');
    await expect(usage).toContainText('we ask once more only if we later change what the question means');
    await expect(usage).toContainText('a no you set yourself in Settings or the account menu is never asked again');
    await expect(usage).toContainText('never together with your account or the time');
    await expect(usage).toContainText('start only after you say yes');
    const mobile = section(privacy.en.mobile.title);
    await expect(mobile).toContainText("we keep that phone's push token with your account for as long as you stay signed in on it");
    await expect(mobile).toContainText('A notice says what happened. It sometimes carries a count');
    await expect(mobile).toContainText('removes the token');
  });

  await step('Open it in Arabic: the same, right to left', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/privacy');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(section(privacy.ar.usageAnalytics.title)).toContainText('فلا تسألك أجهزتك الأخرى مجددًا');
    await expect(section(privacy.ar.usageAnalytics.title)).toContainText('لا نسألك مرة أخرى إلا إذا غيّرنا لاحقًا معنى السؤال');
    await expect(section(privacy.ar.mobile.title)).toContainText('نحتفظ برمز الإشعارات الخاص بذلك الهاتف مع حسابك');
    await expect(section(privacy.ar.mobile.title)).toContainText('يقول الإشعار ما حدث فقط، وأحيانًا عددًا');
  });
});

test('the privacy policy says what times tips and notices, that it stays on our servers for 13 months, and the monthly product-news email and how to stop it', { tag: '@web.legal.privacy-moments' }, async ({ page, step }) => {
  const section = (title: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name: title }) });

  await step('Open the privacy policy in English: "How we time tips and notices" and "Emails we send"', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy');
    const moments = section(privacy.en.moments.title);
    await expect(moments).toContainText('The record holds no receipt, amount, name or note');
    await expect(moments).toContainText('never sell it');
    await expect(moments).toContainText('never send it to PostHog or any other analytics tool');
    await expect(moments).toContainText('We keep the record for 13 months');
    const email = section(privacy.en.email.title);
    await expect(email).toContainText('Once a month we also send every registered user a product-news email');
    await expect(email).toContainText('Unsubscribe link that works in one click');
    await expect(email).toContainText('Product news in You › Notifications');
  });

  await step('Open it in Arabic: the same, right to left', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/privacy');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(section(privacy.ar.moments.title)).toContainText('نحتفظ بالسجلّ 13 شهرًا');
    await expect(section(privacy.ar.email.title)).toContainText('رسالة أخبار المنتج');
  });
});

test('the privacy policy says AI reading is off by default, and receipts go to Anthropic, in whatever region it uses, only for a person who turned it on and agreed', { tag: '@web.legal.privacy-ai-reading' }, async ({ page, step }) => {
  const section = (title: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name: title }) });

  await step('Open the privacy policy in English: "What you enter" and "Who else handles your data" describe AI reading', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy');
    const entered = section(privacy.en.whatYouEnter.title);
    await expect(entered).toContainText('By default the reading is done by software we run ourselves, and no other company sees your receipts');
    await expect(entered).toContainText('AI reading is off by default');
    await expect(entered).toContainText('you see that Anthropic reads your receipts, in whatever region Anthropic uses, and you agree');
    await expect(entered).not.toContainText('no AI language model reads them');
    const others = section(privacy.en.sharing.title);
    await expect(others).toContainText("Only if you turn it on in the app's privacy settings, and agree there, does a receipt or invoice with missing fields also go to Anthropic");
    await expect(others).toContainText('Anthropic processes it in whatever region it uses');
    await expect(others).not.toContainText('Vertex');
    await expect(others).toContainText('does not use this data to train models');
    await expect(others).toContainText('We keep only the suggested fields. Turn it off at any time and no more receipts are sent');
  });

  await step('Open it in Arabic: the same, right to left', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/privacy');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(section(privacy.ar.whatYouEnter.title)).toContainText('القراءة بالذكاء الاصطناعي مُطفأة افتراضيًا');
    await expect(section(privacy.ar.sharing.title)).toContainText('تعالج Anthropic ذلك في أي منطقة تستخدمها');
    await expect(section(privacy.ar.sharing.title)).toContainText('ولا نحتفظ إلا بالحقول المقترحة');
  });
});

test('the privacy policy says what receipts by email keeps, for how long, and that mail from an unconfirmed address is not kept (MUT-1079, MUT-1080)', { tag: '@web.legal.privacy-receipts-by-email' }, async ({ page, step }) => {
  const section = (title: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name: title }) });

  await step('Open the privacy policy in English: a "Receipts by email" section names the address on mtb3a.cloud and Cloudflare', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy');
    const part = section(privacy.en.receiptsByEmail.title);
    await expect(part).toContainText('receipts@mtb3a.cloud');
    await expect(part).toContainText('an email that added no receipt is kept for 30 days at most');
    await expect(part).toContainText('Mail from an address you have not confirmed is not kept');
    await expect(part).toContainText('Cloudflare');
    await expect(page.locator('main')).not.toContainText('receipts@mtb3a.com');
    await expect(page.getByText(privacy.en.updated)).toBeVisible();
  });

  await step('Open it in Arabic: the same, right to left, the address left to right', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/privacy');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const part = section(privacy.ar.receiptsByEmail.title);
    await expect(part).toContainText('receipts@mtb3a.cloud');
    await expect(part).toContainText('Cloudflare');
    await expect(page.getByText(privacy.ar.updated)).toBeVisible();
  });
});

test('the privacy policy says the website, our servers, the portal and the phone apps send error reports, and what they never hold', { tag: '@web.legal.privacy-error-reports' }, async ({ page, step }) => {
  const section = (title: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name: title }) });

  await step('Open the privacy policy in English: an Error reports section after Anonymous usage counts and Reminders', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 2, name: privacy.en.errorReports.title })).toBeVisible();
    const headings = await page.getByRole('heading', { level: 2 }).allTextContents();
    // MUT-616 put the Reminders section between the two
    expect(headings.indexOf(privacy.en.errorReports.title)).toBe(headings.indexOf(privacy.en.usageAnalytics.title) + 2);
    const reports = section(privacy.en.errorReports.title);
    await expect(reports).toContainText('Before a report is sent, we remove amounts, names, notes, contact details, request contents, your IP address, and anything you type');
    await expect(reports).toContainText('Our servers send a report when a request fails on our side');
    await expect(reports).toContainText("The iPhone and Android apps send a report when the app crashes or hits an error it can't recover from");
    await expect(reports).toContainText("They never attach screenshots or what's on your screen");
    await expect(reports).toContainText('the hosted portal sends one when a page crashes in your browser');
    await expect(reports).toContainText('Our website sends a report when one of its pages crashes or hits an error');
    await expect(reports).toContainText("The website's reports include no account at all.");
    await expect(reports).toContainText("the iPhone app's share extension, widgets and Siri shortcuts");
  });

  await step('"No ads, no tracking" drops the no-crash-reporting promise; "Who else handles your data" names Sentry in the EU', async () => {
    const noTracking = section(privacy.en.noTracking.title);
    await expect(noTracking).not.toContainText('crash reporting');
    await expect(noTracking).toContainText('Our website, our servers, the hosted portal, and the iPhone and Android apps send error reports');
    await expect(noTracking).not.toContainText('free apps');
    // MUT-382: our own log lines hold no IP; Google Cloud's request record holds the connecting address
    await expect(noTracking).toContainText('Our own log lines never include your IP address');
    await expect(section(privacy.en.network.title)).toContainText('The website also sends the error reports described under "Error reports" to Sentry and the anonymous visit counts');
    await expect(page.locator('.privacy-policy-intro')).toContainText("MTB3A's website");
    await expect(section(privacy.en.sharing.title)).toContainText('Sentry, hosted in the EU, receives the error reports');
    await expect(section(privacy.en.network.title)).toContainText("The mobile apps connect to MTB3A's servers, to Sentry for error reports");
    await expect(section(privacy.en.network.title)).toContainText('The hosted portal also sends the error reports described under "Error reports" to Sentry');
  });

  await step('Open it in Arabic: the same section, right to left', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/privacy');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(section(privacy.ar.errorReports.title)).toContainText('ترسل خوادمنا تقريرًا عندما يفشل طلب بسبب خلل من جهتنا');
    await expect(section(privacy.ar.errorReports.title)).toContainText('ويرسل تطبيقا iPhone وAndroid تقريرًا عندما يتعطّل التطبيق');
    await expect(section(privacy.ar.errorReports.title)).toContainText('وترسل البوابة المستضافة تقريرًا عندما تتعطّل صفحة في متصفحك');
    await expect(section(privacy.ar.errorReports.title)).toContainText('يرسل موقعنا تقريرًا عندما تتعطّل إحدى صفحاته أو تواجه خطأً');
    await expect(section(privacy.ar.noTracking.title)).toContainText('ولا تتضمن سطور السجلات الخاصة بنا عنوان IP الخاص بك أبدًا');
  });
});

/*
 * MUT-1213 (ADR-433): the QA web server runs with VITE_PRIVACY_HOSTING=israel (qa.config.mjs), the staged wording that the
 * live site shows only after the web release right before the cutover. Without it the page still names europe-west1.
 */
test('the privacy policy names me-west1 (Israel), the weekly copy at AWS in Tel Aviv, and receipt AI on Anthropic only if turned on', { tag: '@web.legal.privacy-data-location' }, async ({ page, step }) => {
  const records = (title: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name: title }) });

  await step('Open the privacy policy in English and read "Where your records live"', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy');
    const section = records(privacy.en.hostedAccounts.title);
    await expect(section).toBeVisible();
    await expect(section).toContainText("Google Cloud's me-west1 region (Tel Aviv, Israel), and our daily backups stay there too");
    await expect(section).toContainText('encrypted copy of your records with Amazon Web Services in its il-central-1 region (Tel Aviv, Israel)');
    await expect(section).toContainText('a receipt or invoice with missing fields is processed by Anthropic, in whatever region Anthropic uses');
    await expect(section).not.toContainText('europe-west1');
    await expect(section).not.toContainText('Belgium');
  });

  await step('Open it in Arabic: the same, right to left', async () => {
    await preferLanguage(page, 'ar');
    await page.goto('/privacy');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const section = records(privacy.ar.hostedAccounts.title);
    await expect(section).toContainText('منطقة me-west1 (تل أبيب، إسرائيل)');
    await expect(section).toContainText('Amazon Web Services في منطقتها il-central-1 (تل أبيب، إسرائيل)');
    await expect(section).toContainText('تعالج Anthropic الإيصال أو الفاتورة الناقصة الحقول، في أي منطقة تستخدمها Anthropic');
    await expect(section).not.toContainText('europe-west1');
  });
});

test('the terms are linked from the footer and the /hosted form, and the privacy policy explains hosted accounts', { tag: '@web.legal.links' }, async ({ page, step }) => {
  await step('The privacy policy has a hosted-accounts section and its footer links the terms', async () => {
    await preferLanguage(page, 'en');
    await page.goto('/privacy');
    const heading = page.getByRole('heading', { level: 2, name: privacy.en.hostedAccounts.title });
    await expect(heading).toBeVisible();
    const section = page.locator('section', { has: heading });
    for (const fact of ['me-west1', '14 days', 'the last 7 days', 'Sentry', 'PostHog', '30 days']) await expect(section).toContainText(fact);
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/en/terms');
  });

  await step('The /hosted request form links the terms of service under its button', async () => {
    await page.goto('/hosted');
    await expect(page.locator('.hosted-notice').getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/en/terms');
  });
});

test('the website publishes the list of released terms versions', { tag: '@web.legal.terms-manifest' }, async ({ page, step }) => {
  await step('Fetch /legal/terms-versions.json: 2026-10-19, 2026-10-26 and 2026-12-07, each with an English and an Arabic sha256', async () => {
    const res = await page.request.get('/legal/terms-versions.json');
    expect(res.ok()).toBe(true);
    const manifest = (await res.json()) as { versions: Array<{ version: string; sha256: Record<string, string> }> };
    for (const version of ['2026-10-19', '2026-10-26', '2026-12-07']) {
      const entry = manifest.versions.find((v) => v.version === version);
      expect(entry?.sha256.en, version).toMatch(/^[0-9a-f]{64}$/);
      expect(entry?.sha256.ar, version).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

test('The privacy policy says what signup and account emails involve, in English and Arabic (MUT-369, draft)', { tag: '@web.legal.privacy-signup' }, async ({ page, step }) => {
  for (const language of ['en', 'ar'] as const) {
    const copy = privacy[language];
    await step(`Open /privacy in ${language === 'en' ? 'English' : 'Arabic'}: the signup and email sections follow where records live`, async () => {
      await preferLanguage(page, language);
      await page.goto('/privacy');
      const headings = page.getByRole('heading', { level: 2 });
      await expect(page.getByRole('heading', { level: 2, name: copy.email.title })).toBeVisible();
      const titles = await headings.allTextContents();
      const records = titles.indexOf(copy.hostedAccounts.title);
      expect(titles.slice(records + 1, records + 3)).toEqual([copy.createAccount.title, copy.email.title]);
      const create = page.getByRole('heading', { level: 2, name: copy.createAccount.title });
      await create.scrollIntoViewIfNeeded();
      await expect(page.getByText(copy.createAccount.body)).toBeVisible();
      await expect(page.getByText(copy.email.body)).toBeVisible();
      for (const name of ['Cloudflare Turnstile', 'RDAP', 'DNS']) expect(copy.createAccount.body).toContain(name);
      expect(copy.email.body).toContain('Resend');
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
      if (language === 'en') await expect(page.getByRole('main')).not.toContainText('Mutaba3a');
    });
  }
});

test('The privacy policy covers sharing with an accountant and share links, in English and Arabic (MUT-382)', { tag: '@web.legal.privacy-accountant' }, async ({ page, step }) => {
  for (const language of ['en', 'ar'] as const) {
    const copy = privacy[language];
    await step(`Open /privacy in ${language === 'en' ? 'English' : 'Arabic'}: the accountant and share-link sections follow who else handles your data`, async () => {
      await preferLanguage(page, language);
      await page.goto('/privacy');
      await expect(page.getByText(copy.updated)).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: copy.accountant.title })).toBeVisible();
      const titles = await page.getByRole('heading', { level: 2 }).allTextContents();
      const sharing = titles.indexOf(copy.sharing.title);
      expect(titles.slice(sharing + 1, sharing + 3)).toEqual([copy.accountant.title, copy.shareLinks.title]);
      await page.getByRole('heading', { level: 2, name: copy.accountant.title }).scrollIntoViewIfNeeded();
      await expect(page.getByText(copy.accountant.body)).toBeVisible();
      await page.getByRole('heading', { level: 2, name: copy.shareLinks.title }).scrollIntoViewIfNeeded();
      await expect(page.getByText(copy.shareLinks.body)).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
      if (language === 'en') {
        expect(copy.updated).toMatch(/^Last updated \w+ \d+, 2026$/);
        for (const fact of ['14 days', '4 to 8 digits', 'at most 3 devices', 'after 5 wrong PINs', 'over for 30 days']) expect(copy.accountant.body + copy.shareLinks.body).toContain(fact);
        await expect(page.getByRole('main')).not.toContainText('Mutaba3a');
      }
    });
  }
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

test('The privacy policy covers reminders, the reporting rhythm, push tokens, the daily check-in and the mails, in English and Arabic (MUT-616)', { tag: '@web.legal.privacy-reminders' }, async ({ page, step }) => {
  for (const language of ['en', 'ar'] as const) {
    const copy = privacy[language];
    await step(`Open /privacy in ${language === 'en' ? 'English' : 'Arabic'}: the reminders section sits after the anonymous usage counts and says what is stored and what is sent`, async () => {
      await preferLanguage(page, language);
      await page.goto('/privacy');
      await expect(page.getByText(copy.updated)).toBeVisible();
      const titles = await page.getByRole('heading', { level: 2 }).allTextContents();
      expect(titles.indexOf(copy.reminders.title)).toBe(titles.indexOf(copy.usageAnalytics.title) + 1);
      await page.getByRole('heading', { level: 2, name: copy.reminders.title }).scrollIntoViewIfNeeded();
      await expect(page.getByText(copy.reminders.body)).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
      if (language === 'en') {
        for (const fact of ['App Lock', 'Firebase Cloud Messaging', 'PostHog', 'deleted with your account']) expect(copy.reminders.body).toContain(fact);
        expect(copy.email.body).toContain('unsubscribe link that works in one click');
        await expect(page.getByRole('main')).not.toContainText('Mutaba3a');
      }
      await expectNoHorizontalOverflow(page);
    });
  }
});
