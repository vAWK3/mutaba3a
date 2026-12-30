import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { address, chooseLanguage, declineMarketingAsk, mailTo, operatorAccount, passSetupAiStep, setupLinkIn, signInThroughForm, skipSetupPasskey } from '../../support/selfService';
import { plansBody } from '../../support/signupDoor';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-365 (ADR-467): choosing a plan from the website. The API is the live one (sign-up, mail, link check, setup). The
 * spec answers GET /v1/plans (this env has no Stripe catalog) and adds the plan rows to GET /v1/billing, so the
 * Subscribe drawer has plans to open on; everything else is real.
 */

const PASSWORD = 'a long enough passphrase';
const CHOOSE = '/choose-plan?plan=solo&period=year';
/** ADR-811: payments are closed in production; the run says so with QA_PAYMENTS_OPEN=false, and then nothing about plans is stubbed. */
const CLOSED = process.env.QA_PAYMENTS_OPEN === 'false';

const PLAN_ROWS = (['solo'] as const).map((plan) => {
  const { limits, prices, launch } = plansBody('priced').plans.find((p) => p.plan === plan)!;
  return { plan, catalog: prices, limits: { businesses: limits.businesses, partners: limits.partners, documentsPerMonth: limits.documentsPerMonth, scansPerMonth: limits.scansPerMonth }, launch };
});

/** The catalog this env lacks: /v1/plans as served, and the plan rows on the real billing overview (Starter, no offer). */
async function serveCatalog(page: Page) {
  await page.route((url) => url.pathname === '/v1/plans', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Cache-Control': 'no-store' }, body: JSON.stringify(plansBody('priced')) }),
  );
  await page.route((url) => url.pathname === '/v1/billing', async (route) => {
    const real = (await (await route.fetch()).json()) as Record<string, unknown>;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...real, configured: true, subscription: null, trial: null, offer: null, currentPlan: 'starter', plans: PLAN_ROWS, billingAddress: { country: 'IL', line1: '1 Main', city: 'Haifa', postalCode: '12345' } }),
    });
  });
}

async function expectSubscribeOnProYearly(page: Page) {
  if (CLOSED) {
    // What production shows this release: Billing opens on the free plan; nothing to subscribe to and no price.
    const billing = page.getByRole('dialog', { name: 'Billing' });
    await expect(billing.getByRole('heading', { name: "You're on Starter, free" })).toBeVisible();
    await expect(billing.getByRole('button', { name: /Subscribe|Upgrade|Continue/ })).toHaveCount(0);
    await expect(billing.getByText(/[₪$]\s?\d/)).toHaveCount(0);
    return;
  }
  const subscribe = page.getByRole('dialog', { name: 'Subscribe' });
  await expect(subscribe).toBeVisible();
  await expect(subscribe.getByRole('radio', { name: /^Pro/ })).toBeChecked();
  await expect(subscribe.getByRole('radio', { name: /^Yearly/ })).toBeChecked();
  await expect(page).toHaveURL(/billingPlan=solo/);
  await expect(page).toHaveURL(/billingInterval=year/);
}

test.beforeEach(async ({ page }) => {
  await stubTurnstile(page, 'pass');
  await chooseLanguage(page, 'en');
  if (!CLOSED) await serveCatalog(page);
});

test('Choosing Pro, Yearly signed out opens /signup with them picked and ends setup in Subscribe', { tag: '@portal-selfservice.choose-plan.signup' }, async ({ page, step }) => {
  const email = address('choose-plan');
  await step('Open /choose-plan?plan=solo&period=year signed out: /signup opens with Pro and Yearly picked', async () => {
    await page.goto(CHOOSE);
    await expect(page).toHaveURL(/\/signup/);
    if (!CLOSED) {
      await expect(page.getByRole('radio', { name: /^Pro/ })).toBeChecked();
      await expect(page.getByRole('radio', { name: /^Yearly/ })).toBeChecked();
    }
    await expect(page.getByRole('button', { name: /^(Continue|Next)/ })).toBeVisible();
    await attachScreenshot(page, 'choose-plan-signup');
  });
  await step('Type a new business address and press Continue with Pro: "Check your email"', async () => {
    await page.getByLabel('Email', { exact: true }).fill(email);
    // MUT-2319 (ADR-724): the terms are accepted here, on /signup, and ride the link to setup.
    await page.getByRole('checkbox', { name: /Terms of service/ }).check();
    await page.getByRole('button', { name: /^(Continue with Pro|Next)$/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  });
  await step('Open the mail’s link, choose For a business, set a password (no terms box again); Not now on the passkey step, No thanks on the marketing ask', async () => {
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    await page.getByRole('button', { name: 'For a business' }).click();
    await page.getByLabel('New password').fill(PASSWORD);
    await expect(page.getByRole('checkbox', { name: /terms of service/i })).toHaveCount(0);
    await page.getByRole('button', { name: 'Create account' }).click();
    await skipSetupPasskey(page, 'en');
    await declineMarketingAsk(page, 'en');
  });
  await step('Fill the business screen and press Continue: Billing › Subscribe is open on Pro, yearly', async () => {
    await page.getByLabel('Business name').fill('QA business');
    await page.getByLabel('Address').fill('1 Test Street');
    await page.getByLabel('City').fill('Ramallah');
    await page.getByLabel('Country').selectOption('PS');
    await page.getByRole('button', { name: 'Continue' }).click();
    // MUT-1578: the transfer question follows Your business (BUSINESS_DETAILS on, as production).
    await page.getByRole('button', { name: 'Later' }).click();
    // MUT-2139: Your categories (and the AI-reading ask) come before the path ends.
    await passSetupAiStep(page, 'en');
    if (CLOSED) {
      // With payments closed /signup has no plan picker, so no choice is carried: setup ends on Home and no billing opens.
      await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    } else await expectSubscribeOnProYearly(page);
    await attachScreenshot(page, 'choose-plan-subscribe');
  });
});

test('Choosing Pro, Yearly signed in opens Billing › Subscribe on it', { tag: '@portal-selfservice.choose-plan.signed-in' }, async ({ page, step }) => {
  const email = address('choose-plan-in');
  await operatorAccount(email, 'en', PASSWORD);
  await step('Sign in', async () => {
    await signInThroughForm(page, email, PASSWORD, 'en');
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}/);
  });
  await step('Open /choose-plan?plan=solo&period=year: Subscribe is open on Pro, yearly', async () => {
    await page.goto(CHOOSE);
    await expectSubscribeOnProYearly(page);
    await attachScreenshot(page, 'choose-plan-signed-in');
  });
});
