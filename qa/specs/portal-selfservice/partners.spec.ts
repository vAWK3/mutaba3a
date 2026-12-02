import type { Page } from '@playwright/test';
import { CURRENT_TERMS } from '../../../server/src/legal';
import { test, expect } from '../../support/qa';
import { address, chooseLanguage, grantFeature, grantOperator, liveSession, liveState, mailTo, operatorAccount, requestSignupLink, setupLinkIn, signInThroughForm } from '../../support/selfService';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { expectOnlyKnownAxeViolations } from '../../support/axe';
import { stubTurnstile } from '../../support/turnstile';
import { addVirtualAuthenticator } from '../../support/passkeys';
import { openYou, youRow } from '../../support/you';

/**
 * MUT-580 (epic MUT-579, ADR-374): attribution on the live dev API (support/selfservice-live.mjs, PARTNER_PROGRAM on).
 * API-level: the /join page (MUT-1019), the Partner page (MUT-583) and the operator's Partners page (MUT-1020) bring
 * the screens. An operator needs a passkey (MUT-459 D7) to be made one; a GET needs no step-up.
 */
const PASSWORD = 'the partner long passphrase';

async function operatorSession(page: Page): Promise<void> {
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
    const view = (await (await fetch(`${origin}/v1/partner`, { headers: { cookie } })).json()) as { link: { code: string; url: string }; counts: Record<string, number> };
    code = view.link.code;
    expect(view.link.url).toBe(`${origin}/join/${code}`);
    expect(view.counts).toEqual({ signedUp: 0, paying: 0, expired: 0, void: 0 });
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
  const view = (await (await fetch(`${origin}/v1/partner`, { headers: { cookie } })).json()) as { link: { code: string } };
  return { id, email, code: view.link.code };
}

/** The new person asks for the link on /join/<code> (the chip, the email, Continue) and finishes the setup link by the API. */
async function signUpOnJoinPage(page: Page, code: string, chip: boolean): Promise<string> {
  const { origin } = liveState();
  const email = address('referred');
  await page.goto(`/join/${code}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  if (chip) await expect(page.getByText('Invited by your accountant')).toBeVisible();
  else await expect(page.getByText('Invited by your accountant')).toHaveCount(0);
  await expect(page.getByLabel('Email')).toBeFocused();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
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
    await expect(page.getByText('Invited by your accountant')).toBeVisible();
    await expect(page.getByRole('link', { name: /iPhone|Android/ }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page, '/join at 375 px');
    await expectOnlyKnownAxeViolations(page, 'portalSignIn');
    expect(await page.evaluate(() => document.cookie)).toBe('');
    expect(await page.evaluate(() => Object.keys(sessionStorage).length)).toBe(0);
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

  await step('The partner’s counts stay at nothing', async () => {
    const cookie = await liveSession(partner.email, PASSWORD);
    const view = (await (await fetch(`${liveState().origin}/v1/partner`, { headers: { cookie } })).json()) as { counts: Record<string, number> };
    expect(view.counts.signedUp).toBe(0);
  });
});
