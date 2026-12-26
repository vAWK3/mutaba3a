import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { CURRENT_TERMS } from '../../../server/src/legal';
import { ADMIN, json, PASSWORD, read, SAME_ORIGIN } from '../../../server/src/__tests__/helpers/identity-app';
import { setupTokenOf } from '../../../server/src/__tests__/helpers/provision';
import { identityWorld } from '../../support/identityWorld';

/** MUT-1753, MUT-2584: the portal over the server's own app and a key set made here; only the Barmajiyat page is stood in for. */
const NEW_PASSWORD = 'a-brand-new-password-77';

async function connect(page: Page, email: string, password: string): Promise<void> {
  await page.getByRole('button', { name: 'Continue with Barmajiyat' }).click();
  await page.getByLabel('MTB3A email').fill(email);
  await page.getByLabel('MTB3A password').fill(password);
  await page.getByRole('button', { name: 'Link' }).click();
}
/** The passkey offer, on a browser that can hold one. */
async function pastTheOffer(page: Page): Promise<void> {
  const later = page.getByRole('button', { name: 'Not now' });
  await expect(later.or(page.locator('main'))).not.toHaveCount(0);
  await page.waitForURL((url) => !url.pathname.startsWith('/identity'), { timeout: 3_000 }).catch(() => later.click());
}

test('Connecting with two-step sign-in on waits for the code', { tag: '@portal.barmajiyat-sign-in.door-and-link' }, async ({ page, step }) => {
  const w = await identityWorld({ twoStep: true });
  await step('Open Sign in and press Continue with Barmajiyat, then type the MTB3A email and password', async () => {
    await w.open(page, 'qa-uid-1');
    await expect(page.getByLabel('Email')).toBeVisible();
    await connect(page, w.person.email, PASSWORD);
    await expect(page.getByRole('heading', { name: 'Two-step sign-in' })).toBeVisible();
    expect(await w.h.linkOf(w.person.id)).toBeNull();
  });
  await step('Type a wrong code: nothing is connected', async () => {
    await page.getByRole('textbox').fill(w.code() === '000000' ? '111111' : '000000');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await w.h.linkOf(w.person.id)).toBeNull();
  });
  await step('Type the right code: connected, and Home opens', async () => {
    await page.getByRole('textbox').fill(w.code());
    await page.getByRole('button', { name: 'Continue' }).click();
    await pastTheOffer(page);
    await expect(page.getByText('A Barmajiyat account was connected')).toBeVisible();
    expect(await w.h.linkOf(w.person.id)).toMatchObject({ proof: 'PASSWORD' });
  });
});

test('A connected account is told, and a password reset ends the connection', { tag: '@portal.barmajiyat-sign-in.connected-notice' }, async ({ page, step }) => {
  const w = await identityWorld();
  await step('Connect a Barmajiyat account with the MTB3A password: Home says so, and one mail', async () => {
    await w.open(page, 'qa-uid-1');
    await connect(page, w.person.email, PASSWORD);
    await pastTheOffer(page);
    await expect(page.getByText('A Barmajiyat account was connected')).toBeVisible();
    expect(w.h.outbox.list({ to: w.person.email }).filter((m) => m.subject === 'A Barmajiyat account was connected to MTB3A')).toHaveLength(1);
  });
  await step('Set a new password from the mailed reset link', async () => {
    await w.h.app.request('/v1/account-recovery', json({ email: w.person.email, turnstileToken: 'ok' }, SAME_ORIGIN));
    const token = /\/setup#(\S+)/.exec(w.h.outbox.list({ to: w.person.email }).at(-1)!.text)![1]!;
    const set = await w.h.app.request('/v1/account-setup', json({ token: new URLSearchParams(token).get('token') ?? token, password: NEW_PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version }, SAME_ORIGIN));
    expect(set.status).toBe(200);
    w.forget();
    await page.goto('/sign-in');
  });
  await step('Press Continue with Barmajiyat again: it asks to connect', async () => {
    await page.getByRole('button', { name: 'Continue with Barmajiyat' }).click();
    await expect(page.getByLabel('MTB3A password')).toBeVisible();
    expect(await w.h.linkOf(w.person.id)).toBeNull();
  });
});

test('With the switch on, a new account is made only through Barmajiyat', { tag: '@portal.barmajiyat-sign-in.new-accounts-only' }, async ({ page, step }) => {
  const w = await identityWorld({ barmajiyatOnly: true });
  const email = 'made-for@studio.example';
  const created = await read(await w.h.app.request('/admin/v1/users', json({ email, displayName: 'Samer Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' }, ADMIN)));
  await step('Open Create your account: only Continue with Barmajiyat', async () => {
    await w.open(page, 'qa-uid-new', { email, email_verified: true }, '/signup');
    await expect(page.getByRole('button', { name: 'Continue with Barmajiyat' })).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveCount(0);
  });
  await step('Open the setup link and continue with Barmajiyat', async () => {
    await page.goto(`/setup#${setupTokenOf(created.setupLink.url)}`);
    await expect(page.getByLabel('New password')).toHaveCount(0);
    await page.getByRole('button', { name: 'Continue with Barmajiyat' }).click();
    await expect(page.getByRole('checkbox', { name: /terms of service/ })).toBeVisible();
    await expect(page.getByLabel('New password')).toHaveCount(0);
  });
  await step('Accept the terms and save: signed in', async () => {
    await page.getByRole('checkbox', { name: /terms of service/ }).check();
    await page.getByRole('button', { name: 'Save and sign in' }).click();
    await expect(page.locator('main')).toBeVisible();
    await page.waitForURL((url) => url.pathname !== '/setup');
    expect(await w.h.linkOf(created.user.id)).toMatchObject({ proof: 'EMAIL' });
  });
});
