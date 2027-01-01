import type { Page } from '@playwright/test';
import { CURRENT_TERMS } from '../../../server/src/legal';
import { test, expect } from '../../support/qa';
import { address, chooseLanguage, grantFeature, grantOperator, liveSession, liveState, mailTo, makePartnerTermsFinal, operatorAccount, requestSignupLink, setupLinkIn, signInThroughForm, signUpReferred, submitSignup } from '../../support/selfService';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { expectOnlyKnownAxeViolations } from '../../support/axe';
import { stubTurnstile } from '../../support/turnstile';
import { addVirtualAuthenticator } from '../../support/passkeys';
import { openYou, youRow } from '../../support/you';

/**
 * MUT-580 (epic MUT-579, ADR-374): attribution on the live dev API (support/selfservice-live.mjs, PARTNER_PROGRAM on).
 * The /join page (MUT-1019), the Partner tab in Client books (MUT-583) and the operator's Partners page (MUT-1020) bring
 * the screens. An operator needs a passkey (MUT-459 D7) to be made one; a GET needs no step-up.
 */
const PASSWORD = 'the partner long passphrase';

/** MUT-585: the link shows only after the partner accepts the current partner terms (what the Partner tab's card does). */
async function acceptPartnerTerms(cookie: string): Promise<void> {
  const { origin } = liveState();
  // MUT-1065: a draft can't be accepted; the operator has made the terms final.
  await makePartnerTermsFinal();
  const { termsVersion } = (await (await fetch(`${origin}/v1/partner`, { headers: { cookie } })).json()) as { termsVersion: string };
  const res = await fetch(`${origin}/v1/partner/terms`, { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ termsVersion, locale: 'en' }) });
  expect(res.status).toBe(200);
}

async function operatorSession(page: Page): Promise<void> {
  await chooseLanguage(page, 'en');
  const email = address('partners-operator');
  const { id } = await operatorAccount(email, 'en', PASSWORD);
  await addVirtualAuthenticator(page);
  await signInThroughForm(page, email, PASSWORD, 'en');
  await openYou(page, 'account');
  await youRow(page, 'Passkeys').click();
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await grantOperator(id);
}

test('The operator makes an accountant a partner; a new person signs up through his /join link; the operator sees the referral and its source', { tag: '@portal-selfservice.partners.partner-attribution' }, async ({ page, step }) => {
  const { origin } = liveState();
  const accountantEmail = address('partner', 'saleh-cpa.example');
  const accountant = await operatorAccount(accountantEmail, 'en', PASSWORD);
  let code = '';
  let personId = '';

  await step('The operator turns the partner program on for an accountant', async () => {
    await grantFeature(accountant.id, 'partner_program');
  });

  await step('The accountant reads his partner link', async () => {
    const cookie = await liveSession(accountantEmail, PASSWORD);
    await acceptPartnerTerms(cookie);
    const view = (await (await fetch(`${origin}/v1/partner`, { headers: { cookie } })).json()) as { link: { code: string; url: string }; counts: Record<string, number> };
    code = view.link.code;
    expect(view.link.url).toBe(`${origin}/join/${code}`);
    expect(view.counts).toEqual({ signedUp: 0, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 });
    expect(await (await fetch(`${origin}/v1/join/${code}`)).json()).toEqual({ valid: true });
  });

  await step('A new person signs up through /join/<code> and finishes the setup link', async () => {
    const email = address('referred');
    await requestSignupLink(email, 'en', code);
    const token = new URL(setupLinkIn(await mailTo(email, 'finish-signup'))).hash.slice(1);
    const res = await fetch(`${origin}/v1/account-setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ token, password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }),
    });
    expect(res.status).toBe(200);
    const admin = await fetch(`${origin}/admin/v1/users?email=${encodeURIComponent(email)}`, { headers: { 'x-admin-token': liveState().adminToken } });
    personId = ((await admin.json()) as { users: Array<{ id: string }> }).users[0]!.id;
  });

  await step('The operator opens the new account’s partner facts', async () => {
    await operatorSession(page);
    const facts = (await (await page.request.get(`/v1/operator/accounts/${personId}/partner`)).json()) as { referral: Record<string, unknown> };
    expect(facts.referral).toMatchObject({ source: 'PARTNER_LINK', status: 'SIGNED_UP', partnerUserId: accountant.id, partnerEmail: accountantEmail });
    const partner = (await (await page.request.get(`/v1/operator/accounts/${accountant.id}/partner`)).json()) as { partner: { counts: Record<string, number> } };
    expect(partner.partner.counts.signedUp).toBe(1);
  });
});

/** The partner's link code, read as he does (the first read makes it). */
async function partnerWithLink(label: string): Promise<{ id: string; email: string; code: string }> {
  const { origin } = liveState();
  const email = address(label, 'saleh-cpa.example');
  const { id } = await operatorAccount(email, 'en', PASSWORD);
  await grantFeature(id, 'partner_program');
  const cookie = await liveSession(email, PASSWORD);
  await acceptPartnerTerms(cookie);
  const view = (await (await fetch(`${origin}/v1/partner`, { headers: { cookie } })).json()) as { link: { code: string } };
  return { id, email, code: view.link.code };
}

/** The new person asks for the link on /join/<code> (the chip, the email, the terms box, Next) and finishes the setup link by the API. */
async function signUpOnJoinPage(page: Page, code: string, chip: boolean): Promise<string> {
  const { origin } = liveState();
  const email = address('referred');
  await page.goto(`/join/${code}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  if (chip) await expect(page.getByText('Invited by your accountant', { exact: true })).toBeVisible();
  else await expect(page.getByText('Invited by your accountant', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await submitSignup(page, 'en');
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  const token = new URL(setupLinkIn(await mailTo(email, 'finish-signup'))).hash.slice(1);
  const res = await fetch(`${origin}/v1/account-setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ token, password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }),
  });
  expect(res.status).toBe(200);
  const admin = await fetch(`${origin}/admin/v1/users?email=${encodeURIComponent(email)}`, { headers: { 'x-admin-token': liveState().adminToken } });
  return ((await admin.json()) as { users: Array<{ id: string }> }).users[0]!.id;
}

test('A client opens a partner’s /join link, signs up, and the operator sees the referral', { tag: '@portal-selfservice.partners.join-link' }, async ({ page, step }) => {
  await stubTurnstile(page, 'pass');
  await chooseLanguage(page, 'en');
  const partner = await partnerWithLink('join');
  let personId = '';

  await step('Open /join/<code> signed out on a phone: the sign-up with “Invited by your accountant”, the store links below, nothing stored', async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`/join/${partner.code}`);
    await expect(page.getByText('Invited by your accountant', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /iPhone|Android/ }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page, '/join at 375 px');
    await expectOnlyKnownAxeViolations(page, 'portalSignIn');
    expect(await page.evaluate(() => document.cookie)).toBe('');
    expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain(partner.code);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(partner.code);
  });

  await step('Complete the sign-up', async () => {
    personId = await signUpOnJoinPage(page, partner.code, true);
  });

  await step('The operator opens the new account’s partner facts', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await operatorSession(page);
    const facts = (await (await page.request.get(`/v1/operator/accounts/${personId}/partner`)).json()) as { referral: Record<string, unknown> };
    expect(facts.referral).toMatchObject({ source: 'PARTNER_LINK', status: 'SIGNED_UP', partnerUserId: partner.id });
  });
});

test('A rotated link opens the plain sign-up: no invitation, nobody attributed', { tag: '@portal-selfservice.partners.join-link-rotated' }, async ({ page, step }) => {
  await stubTurnstile(page, 'pass');
  const partner = await partnerWithLink('rotated');
  await signUpReferred(partner.code, 'starter');

  await step('The operator gives the partner a new link from his drawer on the Partners page', async () => {
    await operatorSession(page);
    await page.goto('/operator/partners');
    await page.getByRole('button', { name: partner.email }).click();
    const rotated = page.waitForResponse((r) => r.url().includes('/partner-link/rotate') && r.request().method() === 'POST', { timeout: 30_000 });
    await page.getByRole('dialog').getByRole('button', { name: /New link/ }).click();
    await expect(page.getByText('New link created')).toBeVisible();
    expect((await rotated).status()).toBe(200);
  });

  await step('Open the old /join link signed out', async () => {
    await page.context().clearCookies();
    await chooseLanguage(page, 'en');
    expect(await (await fetch(`${liveState().origin}/v1/join/${partner.code}`)).json()).toEqual({ valid: false });
    await signUpOnJoinPage(page, partner.code, false);
  });

  await step('The partner’s counts stay at the one before: nobody new is attributed', async () => {
    const cookie = await liveSession(partner.email, PASSWORD);
    const view = (await (await fetch(`${liveState().origin}/v1/partner`, { headers: { cookie } })).json()) as { counts: Record<string, number> };
    expect(view.counts.signedUp).toBe(1);
  });
});

test('A partner opens the Partner tab, accepts the terms, copies his link; a client signs up through it and the counts show 1', { tag: '@portal-selfservice.partners.partner-area' }, async ({ page, step }) => {
  await stubTurnstile(page, 'pass');
  await chooseLanguage(page, 'en');
  const email = address('partner-area', 'saleh-cpa.example');
  const { id } = await operatorAccount(email, 'en', PASSWORD);
  let code = '';

  await step('The operator turns the partner program on for an accountant', async () => {
    await grantFeature(id, 'partner_program');
    // MUT-1065: and has made the partner terms final, so the card offers Accept.
    await makePartnerTermsFinal();
  });

  await step('He opens Client books › Partner: the terms card, no link yet', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await signInThroughForm(page, email, PASSWORD, 'en');
    await expect(page).not.toHaveURL(/sign-in/);
    await page.goto('/client-books');
    await page.getByRole('tab', { name: 'Partner' }).click();
    await expect(page).toHaveURL(/\/client-books\?view=partner$/);
    await expect(page.getByRole('heading', { name: 'Partner terms' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Read the terms' })).toBeVisible();
    await expect(page.getByTestId('partner-link')).toHaveCount(0);
  });

  await step('He accepts the terms: his link, QR code and message appear, and the empty state', async () => {
    await page.getByRole('button', { name: 'I accept the terms' }).click();
    const field = page.getByRole('textbox', { name: 'Your link' });
    await expect(field).toBeVisible();
    code = (await field.inputValue()).split('/join/')[1] ?? '';
    expect(code).toMatch(/^[0-9A-Z]{10}$/);
    await expect(page.getByText('No one has joined through your link yet')).toBeVisible();
  });

  await step('He copies the link: the button says Copied', async () => {
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByRole('button', { name: '✓ Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`/join/${code}`);
  });

  await step('He opens the QR code full screen and downloads it', async () => {
    await page.getByRole('button', { name: 'QR code' }).click();
    const dialog = page.getByRole('dialog', { name: 'QR code' });
    await expect(dialog.locator('svg')).toBeVisible();
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download QR' }).click();
    expect((await download).suggestedFilename()).toBe(`mtb3a-${code}.png`);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  await step('A client signs up through the link', async () => {
    const partnerPage = page;
    const client = await partnerPage.context().browser()!.newContext();
    const clientPage = await client.newPage();
    await stubTurnstile(clientPage, 'pass');
    await chooseLanguage(clientPage, 'en');
    await signUpOnJoinPage(clientPage, code, true);
    await client.close();
  });

  await step('He reloads the tab: 1 signed up, the client counted under others (no shared book), no amounts', async () => {
    await page.reload();
    const chips = page.getByRole('group', { name: 'Show' });
    await expect(chips.getByRole('button', { name: /Signed up 1/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('1 other')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('₪');
  });

  await step('At 375 px: one column, no horizontal scroll, Share or Copy message, axe clean', async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await expectNoHorizontalOverflow(page, 'Partner tab at 375 px');
    await expect(page.getByRole('button', { name: /^(Share|Copy message)$/ })).toBeVisible();
    await expectOnlyKnownAxeViolations(page, 'portalSignedIn');
  });
});

test('A non-partner accountant sees no Partner tab, and the partner API answers 404', { tag: '@portal-selfservice.partners.partner-area-hidden' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const email = address('not-partner', 'saleh-cpa.example');
  await operatorAccount(email, 'en', PASSWORD);

  await step('He opens Client books and then ?view=partner', async () => {
    await signInThroughForm(page, email, PASSWORD, 'en');
    await expect(page).not.toHaveURL(/sign-in/);
    await page.goto('/client-books');
    await expect(page.getByRole('heading', { level: 1, name: 'Client books' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Partner' })).toHaveCount(0);
    await page.goto('/client-books?view=partner');
    await expect(page.getByRole('heading', { level: 1, name: 'Client books' })).toBeVisible();
  });

  await step('No Partner tab, the Clients view, and GET /v1/partner is 404', async () => {
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await expect(page.getByTestId('partner-tab')).toHaveCount(0);
    expect((await page.request.get('/v1/partner')).status()).toBe(404);
  });
});

test('The phone’s Turnstile check for Create an account hands its token back to the app, and the live API takes it with the create ask', { tag: '@portal-selfservice.partners.device-check' }, async ({ page, step }) => {
  await stubTurnstile(page, 'pass');
  let token = '';

  await step('Open /device-check?lang=en signed out on a phone: the check runs and “Back to the app” carries the token', async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/device-check?lang=en');
    const back = page.getByRole('link', { name: 'Back to the app' });
    await expect(back).toBeVisible();
    const href = (await back.getAttribute('href')) ?? '';
    expect(href).toMatch(/^mutaba3a:\/\/auth\/captcha\?token=XXXX\.DUMMY\.TOKEN\.XXXX\.\d+$/);
    token = decodeURIComponent(href.split('token=')[1] ?? '');
    await expectNoHorizontalOverflow(page, '/device-check at 375 px');
    expect(await page.evaluate(() => document.cookie)).toBe('');
    expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }))).not.toContain(token);
  });

  await step('Send the create ask the phone sends, with the token: 202', async () => {
    const { origin } = liveState();
    const res = await fetch(`${origin}/v1/device-sign-in-codes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: address('device-check'), locale: 'en', partnerCode: 'NOSUCHCODE', turnstileToken: token }) });
    expect(res.status).toBe(202);
  });
});
