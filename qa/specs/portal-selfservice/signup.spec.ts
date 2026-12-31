import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { plansBody } from '../../support/signupDoor';
import { reachHome, address, fillBusinessAddress, chooseLanguage, siteLeads, expireSignupLinks, mailTo, operatorAccount, outbox, setupLinkIn, signInThroughForm, skipSetupPasskey, submitSignup, declineMarketingAsk } from '../../support/selfService';
import { openYou } from '../../support/you';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-368: Create an account, on a live dev API (support/selfservice-live.mjs) that serves the built portal under its
 * real CSP, mails into its memory outbox and judges domains from the fixture table. Turnstile is the page-routed
 * stand-in for Cloudflare's test keys (support/turnstile.ts). Each test makes its own addresses.
 */

const PASSWORD = 'a long enough passphrase';

const COPY = {
  en: {
    title: 'Create your account',
    email: 'Email',
    sent: 'Check your email',
    finish: 'Finish creating your account',
    password: 'New password',
    create: 'Create account',
    home: 'Home',
    billing: 'Billing',
    trial: /days? left in your free trial/,
    starter: "You're on Starter, free",
  },
  ar: {
    title: 'أنشئ حسابك',
    email: 'البريد الإلكتروني',
    sent: 'تفقّد بريدك الإلكتروني',
    finish: 'أكمل إنشاء حسابك',
    password: 'كلمة المرور الجديدة',
    create: 'إنشاء الحساب',
    home: 'الرئيسية',
    billing: 'الاشتراك',
    trial: /من تجربتك المجانية/,
    starter: 'أنت على برنامج البداية المجاني',
  },
} as const;

type Language = keyof typeof COPY;

/** What would ask for money: subscribe, plans, upgrade, a card. */
const PAY = { en: /subscribe|see plans|upgrade|card|^pay/i, ar: /اشتراك|اشترك|برامج الاشتراك|الترقية|بطاقة|دفع/ } as const;

/** MUT-788: the choice on /setup (before the password) and the business screen (name and full address). */
/** MUT-1578: Later on the transfer question. */
const LATER = { en: 'Later', ar: 'لاحقًا' } as const;
const CHOICE = {
  en: { title: 'What will you track?', business: 'For a business', private: 'For my own expenses', yours: 'Your business', name: 'Business name', line1: 'Address', city: 'City', country: 'Country', next: 'Continue' },
  ar: { title: 'ماذا ستتابع؟', business: 'لمصلحة', private: 'لمصاريفي الشخصية', yours: 'مصلحتك', name: 'اسم المصلحة', line1: 'العنوان', city: 'المدينة', country: 'البلد', next: 'التالي' },
} as const;

async function askForLink(page: Page, email: string, language: Language) {
  await page.goto('/signup');
  await expect(page.getByRole('heading', { level: 1, name: COPY[language].title })).toBeVisible();
  await page.getByLabel(COPY[language].email, { exact: true }).fill(email);
  await submitSignup(page, language);
  await expect(page.getByRole('heading', { level: 1, name: COPY[language].sent })).toBeVisible();
}

/** Open the signup mail's link and finish /setup (the business choice first); returns the mail. */
async function finishSetup(page: Page, email: string, language: Language) {
  const mail = await mailTo(email, 'finish-signup');
  await page.goto(setupLinkIn(mail));
  await page.getByRole('button', { name: CHOICE[language].business }).click();
  await expect(page.getByRole('heading', { level: 1, name: COPY[language].finish })).toBeVisible();
  await page.getByLabel(COPY[language].password).fill(PASSWORD);
  await page.getByRole('button', { name: COPY[language].create }).click();
  return mail;
}

/** MUT-619: a new account signed in by /setup is offered a passkey first; these flows press Not now, then the business screen, then Home. */
async function expectHomeAfterSetup(page: Page, language: Language) {
  await skipSetupPasskey(page, language);
  await declineMarketingAsk(page, language);
  const c = CHOICE[language];
  await expect(page.getByRole('heading', { level: 1, name: c.yours })).toBeVisible();
  await page.getByLabel(c.name).fill('QA business');
  await fillBusinessAddress(page, language, c);
  await page.getByRole('button', { name: c.next }).click();
  // MUT-1578: the transfer question follows Your business; Later puts it off.
  await page.getByRole('button', { name: LATER[language] }).click();
  await expectHome(page, language);
}

/** MUT-2630: sign-up starts no trial while STARTER_PLAN is on, so there is no trial step to close. */
async function expectHome(page: Page, language: Language) {
  await reachHome(page);
  await expect(page.getByRole('heading', { level: 1, name: COPY[language].home })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await stubTurnstile(page, 'pass');
});

test('A new person signs up in Arabic and lands signed in on their personal profile', { tag: '@portal-selfservice.signup.create' }, async ({ page, step }) => {
  const arabic = address('create-ar');
  await step('Open /signup with no language chosen: Arabic, right to left, the terms box beside the address', async () => {
    await page.goto('/signup');
    await expect(page.getByRole('heading', { level: 1, name: COPY.ar.title })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByTitle('Turnstile (QA stand-in)')).toBeVisible();
  });
  await step('Tick the terms, type a new business address and press Next: "Check your email" names it', async () => {
    await page.getByLabel(COPY.ar.email, { exact: true }).fill(arabic);
    await submitSignup(page, 'ar');
    await expect(page.getByRole('heading', { level: 1, name: COPY.ar.sent })).toBeVisible();
    await expect(page.getByText(arabic)).toBeVisible();
  });
  await step('The mail is in Arabic; its link opens "Finish creating your account" with the address read-only', async () => {
    const mail = await mailTo(arabic, 'finish-signup');
    expect(mail.locale).toBe('ar');
    await page.goto(setupLinkIn(mail));
    // MUT-788: the choice is the first screen; the password comes after it
    await expect(page.getByRole('heading', { level: 1, name: CHOICE.ar.title })).toBeVisible();
    await expect(page.getByLabel(COPY.ar.password)).toHaveCount(0);
    await page.getByRole('button', { name: CHOICE.ar.business }).click();
    await expect(page.getByRole('heading', { level: 1, name: COPY.ar.finish })).toBeVisible();
    await expect(page.getByLabel('الحساب')).toHaveValue(arabic);
  });
  await step('Type a password and press Create account; the passkey offer, then the business screen, then Home', async () => {
    await page.getByLabel(COPY.ar.password).fill(PASSWORD);
    await page.getByRole('button', { name: COPY.ar.create }).click();
    await expectHomeAfterSetup(page, 'ar');
  });
});

test('The same in English: the page, the mail and Home are in English', { tag: '@portal-selfservice.signup.create' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const english = address('create-en');
  await step('Ask for a link in English', async () => {
    await askForLink(page, english, 'en');
  });
  await step('The mail is in English; finish /setup and land on Home', async () => {
    const mail = await finishSetup(page, english, 'en');
    expect(mail.locale).toBe('en');
    await expectHomeAfterSetup(page, 'en');
  });
});

test('Signing up with an address that already has an account says the same thing, and the mail says how to sign in', { tag: '@portal-selfservice.signup.existing-email' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const email = address('existing');
  await operatorAccount(email, 'en', PASSWORD);
  await step('Sign up with the address of an existing account: the same "Check your email"', async () => {
    await askForLink(page, email, 'en');
  });
  await step('The outbox holds "you already have an account", and no signup link', async () => {
    await mailTo(email, 'account-exists');
    expect((await outbox(email)).map((m) => m.template)).not.toContain('finish-signup');
  });
});

test('A signup link opened after 24 hours says it expired and offers a new one', { tag: '@portal-selfservice.signup.expired-link' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const email = address('expired');
  await step('Ask for a link, and let it age past 24 hours', async () => {
    await askForLink(page, email, 'en');
    await mailTo(email, 'finish-signup');
    expireSignupLinks(email);
  });
  await step('Open it: "This link has expired", no password form, and Send a new link', async () => {
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    await expect(page.getByRole('heading', { level: 1, name: 'This link has expired' })).toBeVisible();
    await expect(page.getByLabel('New password')).toHaveCount(0);
    await page.getByRole('link', { name: 'Send a new link' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  });
});

test('A failed or refused check says so, keeps the address, and sends nothing while it failed', { tag: '@portal-selfservice.signup.check-refused' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const email = address('check');
  const signups: string[] = [];
  page.on('request', (request) => {
    // MUT-2319: the page probes the current terms version with a throwaway address; only a person's own request counts.
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/signups' && !request.postData()?.includes('terms-probe@')) signups.push(request.url());
  });
  await step('With the check failing, the widget says it couldn’t run, with Try again and the support address', async () => {
    await page.unroute('https://challenges.cloudflare.com/**');
    await stubTurnstile(page, 'fail');
    await page.goto('/signup');
    const failure = page.getByText(/The check that you're a person couldn't run/);
    await expect(failure).toBeVisible();
    await expect(failure.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(failure.getByRole('link')).toHaveAttribute('href', /^mailto:/);
  });
  await step('Tick the terms and press Next: nothing is sent, and the address stays typed', async () => {
    await page.getByLabel('Email', { exact: true }).fill(email);
    await submitSignup(page, 'en');
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
    expect(signups).toEqual([]);
  });
  await step('With the check passing, the server refuses the token once: "The check didn’t pass", the address kept', async () => {
    await page.unroute('https://challenges.cloudflare.com/**');
    await stubTurnstile(page, 'pass');
    // The page's terms-version probe (MUT-2319) also posts here, with a throwaway address: it goes through; the person's own press is refused once.
    let refused = false;
    await page.route('**/v1/signups', (route) => {
      if (refused || route.request().postData()?.includes('terms-probe@')) return route.fallback();
      refused = true;
      return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 'CHECK_FAILED', message: 'x', details: null, requestId: 'qa' } }) });
    });
    await page.goto('/signup');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await submitSignup(page, 'en');
    await expect(page.getByRole('alert')).toHaveText("The check didn't pass. Try again.");
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
  });
});

for (const [id, domain, copy] of [
  ['disposable', 'mailinator.com', "This address is from a throwaway email service. Use one you'll keep."],
  ['no-mail-domain', 'nomail.example', "This address can't receive email. Check it for typos, or use another one."],
] as const) {
  test(`A ${domain} address is refused under the field, the address kept, and no mail sent`, { tag: `@portal-selfservice.signup.${id}` }, async ({ page, step }) => {
    await chooseLanguage(page, 'en');
    const email = address(id, domain);
    await step(`Sign up with an @${domain} address`, async () => {
      await page.goto('/signup');
      await page.getByLabel('Email', { exact: true }).fill(email);
      await submitSignup(page, 'en');
    });
    await step('The field says why, and keeps the address; nothing reaches the outbox', async () => {
      await expect(page.getByText(copy)).toBeVisible();
      await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
      await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('aria-invalid', 'true');
      expect(await outbox(email)).toEqual([]);
    });
  });
}

test('Asking again for the same address within a minute says to wait, and keeps the address', { tag: '@portal-selfservice.signup.rate-limited' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const email = address('limited');
  await step('Ask for a link', async () => {
    await askForLink(page, email, 'en');
  });
  await step('Open /signup again and ask for the same address within the minute: wait a minute', async () => {
    await page.goto('/signup');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await submitSignup(page, 'en');
    await expect(page.getByRole('alert')).toHaveText('Please wait a minute before asking again.');
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
  });
});

test('While signup is closed, /signup says accounts are by request and sign-in offers no Create an account', { tag: '@portal-selfservice.signup.closed' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  await page.route('**/v1/self-service', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signup: false, recovery: true }) }));
  await step('Open /signup: "Accounts are by request for now", linking the landing request form', async () => {
    await page.goto('/signup');
    await expect(page.getByRole('heading', { level: 1, name: 'Accounts are by request for now' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Request an account' })).toHaveAttribute('href', /\/hosted$/);
    await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
  });
  await step('Open sign-in: Forgot your password? shows, Create an account doesn’t', async () => {
    await page.goto('/sign-in');
    await expect(page.getByRole('link', { name: 'Forgot your password?' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create an account' })).toHaveCount(0);
  });
});

test('An address on a domain that passes the business checks signs up at once', { tag: '@portal-selfservice.signup.business-instant' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const email = address('instant', 'studio.example');
  await step('Sign up with an @studio.example address and finish /setup', async () => {
    await askForLink(page, email, 'en');
    await finishSetup(page, email, 'en');
  });
  await step('Signed in straight away (a passkey offered: Not now), on Home, with no review', async () => {
    await expectHomeAfterSetup(page, 'en');
  });
});

for (const language of ['en', 'ar'] as const) {
  test(`A webmail signup opens at once on Starter, free, with no trial and no review (${language})`, { tag: '@portal-selfservice.signup.webmail-starter' }, async ({ page, step }) => {
    await chooseLanguage(page, language);
    const email = address(`open-${language}`, 'gmail.com');
    await step('Sign up with an @gmail.com address and finish /setup: Home, signed in', async () => {
      await askForLink(page, email, language);
      await finishSetup(page, email, language);
      await expectHomeAfterSetup(page, language);
    });
    await step('Open Plan: Billing opens directly, on Starter, free, with no trial, price or card asked (MUT-2630, ADR-811)', async () => {
      // MUT-2620: the Plan row of Settings opens Billing itself
      await openYou(page, 'plan');
      const billing = page.getByRole('dialog', { name: COPY[language].billing });
      await expect(billing.getByRole('heading', { name: COPY[language].starter })).toBeVisible();
      await expect(billing.getByRole('heading', { name: COPY[language].trial })).toHaveCount(0);
      await expect(billing).not.toContainText(/[₪$€£]/);
      await expect(billing.getByRole('button', { name: PAY[language] })).toHaveCount(0);
    });
    await step('On a new browser, sign in with the new password: Home', async () => {
      await page.context().clearCookies();
      await signInThroughForm(page, email, PASSWORD, language);
      await expectHome(page, language);
    });
  });
}

test('At 375 px in Arabic, every signup screen fits with nothing scrolling sideways', { tag: '@portal-selfservice.signup.375' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const email = address('narrow', 'gmail.com');
  await step('/signup in Arabic: the card and the check fit', async () => {
    await page.goto('/signup');
    await expect(page.getByTitle('Turnstile (QA stand-in)')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/signup at 375 px');
    const card = await page.locator('form.hp-signin-card').boundingBox();
    const check = await page.locator('.hp-turnstile').boundingBox();
    expect(check!.x).toBeGreaterThanOrEqual(card!.x);
    expect(check!.x + check!.width).toBeLessThanOrEqual(card!.x + card!.width);
  });
  await step('"Check your email" fits', async () => {
    await page.getByLabel(COPY.ar.email, { exact: true }).fill(email);
    await submitSignup(page, 'ar');
    await expect(page.getByRole('heading', { level: 1, name: COPY.ar.sent })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'check your email at 375 px');
  });
  await step('/setup for the new account fits: the choice first, then the password', async () => {
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    await expect(page.getByRole('heading', { level: 1, name: CHOICE.ar.title })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'the signup choice at 375 px');
    await page.getByRole('button', { name: CHOICE.ar.business }).click();
    await expect(page.getByRole('heading', { level: 1, name: COPY.ar.finish })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/setup at 375 px');
  });
  await step('Home of the new account fits', async () => {
    await page.getByLabel(COPY.ar.password).fill(PASSWORD);
    await page.getByRole('button', { name: COPY.ar.create }).click();
    await expectHomeAfterSetup(page, 'ar');
    await expectNoHorizontalOverflow(page, 'Home at 375 px');
  });
});

/** MUT-365: the plan picker under /signup's form, in Hebrew at the narrowest phone width; GET /v1/plans is answered here (no Stripe catalog in this env). */
test('The /signup plan picker shows in Hebrew at 375 px, right to left, and picking Pro changes the button', { tag: '@portal-selfservice.signup.plans' }, async ({ page, step }) => {
  await page.addInitScript(() => localStorage.setItem('mutaba3a-portal-language', 'he'));
  await page.setViewportSize({ width: 375, height: 667 });
  await page.route((url) => url.pathname === '/v1/plans', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Cache-Control': 'no-store' }, body: JSON.stringify(plansBody('priced')) }),
  );
  const picker = page.getByTestId('signup-plans');
  await step('Open /signup in Hebrew: under the form, the switches, two plans and the VAT line, right to left', async () => {
    await page.goto('/signup');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await picker.scrollIntoViewIfNeeded();
    await expect(picker.getByRole('radio', { name: 'חודשי' })).toBeVisible();
    await expect(picker.getByRole('radio', { name: /^שנתי/ })).toBeChecked();
    await expect(picker.locator('input[name="signup-plan"]')).toHaveCount(2);
    await expect(picker.getByText('המחירים אינם כוללים מע״מ')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await attachScreenshot(page, 'signup-plans-he-375');
  });
  await step('Press Pro: the button says "ממשיכים עם מקצועי"', async () => {
    await picker.locator('label.hp-signup-plan').filter({ hasText: 'מקצועי' }).click();
    await expect(page.getByRole('button', { name: 'ממשיכים עם מקצועי' })).toBeVisible();
    await attachScreenshot(page, 'signup-plans-he-solo');
  });
});

test('A sign-up from the VAT tool link (ChatGPT visit) lands on the account as tool vat ar, cookieless (MUT-2266)', { tag: '@portal-selfservice.signup.site-acquisition' }, async ({ page, step }) => {
  const email = address('mut2266-site');
  const today = new Date().toISOString().slice(0, 10);
  const count = (rows: Array<{ value: string; signups: number }>, value: string) => rows.find((r) => r.value === value)?.signups ?? 0;
  const before = await siteLeads(today);
  await step('Open the sign-up from the VAT calculator\'s link: the acquisition parameters leave the address at once', async () => {
    await page.goto('/signup?lang=en&from=tool&tool=vat&site_lang=ar&ref_kind=ai&ai_source=chatgpt');
    await expect(page.getByRole('heading', { level: 1, name: COPY.en.title })).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
    expect((await page.context().cookies()).some((c) => /from|ref_kind|acquisition/i.test(`${c.name}=${c.value}`))).toBe(false);
  });
  await step('Ask for the link, open it, choose a business and create the account', async () => {
    await page.getByLabel(COPY.en.email, { exact: true }).fill(email);
    await submitSignup(page, 'en');
    await expect(page.getByRole('heading', { level: 1, name: COPY.en.sent })).toBeVisible();
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    await page.getByRole('button', { name: CHOICE.en.business }).click();
    await page.getByLabel(COPY.en.password).fill(PASSWORD);
    await page.getByRole('button', { name: COPY.en.create }).click();
    await expectHomeAfterSetup(page, 'en');
  });
  await step('The week\'s leads count one more on tool vat ar, and one more from ChatGPT', async () => {
    const after = await siteLeads(today);
    expect(after.signups).toBe(before.signups + 1);
    expect(count(after.pages, 'tool vat ar')).toBe(count(before.pages, 'tool vat ar') + 1);
    expect(count(after.by.ai_source, 'chatgpt')).toBe(count(before.by.ai_source, 'chatgpt') + 1);
  });
});
