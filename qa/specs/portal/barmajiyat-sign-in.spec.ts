import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { CURRENT_TERMS } from '../../../server/src/legal';
import { ADMIN, json, PASSWORD, read, SAME_ORIGIN } from '../../../server/src/__tests__/helpers/identity-app';
import { setupTokenOf } from '../../../server/src/__tests__/helpers/provision';
import { identityWorld } from '../../support/identityWorld';

/** MUT-1753, MUT-2584: the portal over the server's own app and a key set made here; only the Barmajiyat page is stood in for. */
const I18N = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/hosted/i18n');
const NEW_PASSWORD = 'a-brand-new-password-77';

/** A Barmajiyat address MTB3A doesn't know. */
const MINE = { email: 'mine@barmajiyat.example', email_verified: true };
async function connect(page: Page, email: string, password: string): Promise<void> {
  await page.getByRole('button', { name: 'Continue with Barmajiyat' }).click();
  await page.getByRole('button', { name: 'I already have an MTB3A account' }).click();
  await expect(page.getByText(MINE.email)).toBeVisible();
  await page.getByRole('button', { name: 'Yes' }).click();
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
    await w.open(page, 'qa-uid-1', MINE);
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

test('From the email-first card, an account whose address was never verified connects with its MTB3A password', { tag: '@portal.barmajiyat-sign-in.email-first-link' }, async ({ page, step }) => {
  const w = await identityWorld({ emailFirst: true });
  w.h.patch(w.person.id, { emailVerifiedAt: null });
  await step('Open Sign in: Continue with Barmajiyat stands above the email', async () => {
    await w.open(page, 'qa-uid-3', { email: w.person.email, email_verified: true });
    await expect(page.getByLabel('Password')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Continue with Barmajiyat' })).toBeVisible();
    await page.getByLabel('Email').fill(w.person.email);
    for (const name of ['Email code', 'Passkey', 'Password']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  });
  await step('Press Continue with Barmajiyat, sign in there, and choose the MTB3A password', async () => {
    await page.getByRole('button', { name: 'Continue with Barmajiyat' }).click();
    await expect(page.getByRole('heading', { name: 'Link your MTB3A account' })).toBeVisible();
    await page.getByRole('button', { name: 'Use my MTB3A password instead' }).click();
  });
  await step('Type the password and press Link: connected, and Home opens', async () => {
    await page.getByLabel('MTB3A password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Link' }).click();
    await pastTheOffer(page);
    await expect(page.getByText('A Barmajiyat account was connected')).toBeVisible();
    expect(await w.h.linkOf(w.person.id)).toMatchObject({ proof: 'PASSWORD' });
  });
});

test('A connected account is told, and a password reset ends the connection', { tag: '@portal.barmajiyat-sign-in.connected-notice' }, async ({ page, step }) => {
  const w = await identityWorld();
  await step('Connect a Barmajiyat account with the MTB3A password: Home says so, and one mail', async () => {
    await w.open(page, 'qa-uid-1', MINE);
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
    await expect(page.getByRole('button', { name: 'I already have an MTB3A account' })).toBeVisible();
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

interface Words { hosted: { auth: { email: string; password: string; method: { code: string } }; barmajiyat: { button: string; submit: string; passkey: { later: string }; choice: { start: string; have: string }; door: { yours: string; yes: string }; link: { sendCode: string; usePassword: string; email: string; password: string }; code: { label: string } } } }
const words = (language: string) => JSON.parse(fs.readFileSync(path.join(I18N, `${language}.json`), 'utf8')) as Words;
const WORDS = { ar: words('ar'), en: words('en'), he: words('he') };
const WIDTHS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
for (const language of ['ar', 'en', 'he'] as const) {
  for (const width of ['desktop', 'phone'] as const) {
    test(`Every way to connect from the email-first card: ${language}, ${width} width`, { tag: '@portal.barmajiyat-sign-in.email-first-routes' }, async ({ page, step }, testInfo) => {
      const { barmajiyat, auth } = WORDS[language].hosted;
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const shot = (name: string) => page.screenshot({ path: testInfo.outputPath(`${name}-${language}-${width}.png`) });
      const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const home = async () => {
        const later = button(barmajiyat.passkey.later);
        await page.waitForURL((url) => !url.pathname.startsWith('/identity'), { timeout: 3_000 }).catch(() => later.click());
        await expect(page).not.toHaveURL(/identity|sign-in/);
      };
      const start = async (w: Awaited<ReturnType<typeof identityWorld>>, uid: string, email: string) => {
        await page.context().unrouteAll({ behavior: 'ignoreErrors' });
        await w.open(page, uid, { email, email_verified: true }, '/sign-in', language);
        await expect(button(barmajiyat.button)).toBeVisible();
        await expect(page.getByLabel(auth.password, { exact: true })).toHaveCount(0);
      };
      await page.setViewportSize(WIDTHS[width]);

      await step('An address MTB3A never verified: connect with the MTB3A password', async () => {
        const w = await identityWorld({ emailFirst: true });
        w.h.patch(w.person.id, { emailVerifiedAt: null });
        await start(w, `qa-password-${language}-${width}`, w.person.email);
        await expect(page.locator('html')).toHaveAttribute('dir', language === 'en' ? 'ltr' : 'rtl');
        await shot('1-sign-in');
        await page.getByLabel(auth.email, { exact: true }).fill(w.person.email);
        await expect(button(auth.method.code)).toBeVisible();
        await fits();
        await shot('2-email-typed');
        await button(barmajiyat.button).click();
        await button(barmajiyat.link.usePassword).click();
        await page.getByLabel(barmajiyat.link.password, { exact: true }).fill(PASSWORD);
        await fits();
        await shot('3-password');
        await button(barmajiyat.submit).click();
        await home();
        expect(await w.h.linkOf(w.person.id)).toMatchObject({ proof: 'PASSWORD' });
      });

      await step('A verified address: connect with the mailed code', async () => {
        const w = await identityWorld({ emailFirst: true });
        await start(w, `qa-code-${language}-${width}`, w.person.email);
        await button(barmajiyat.button).click();
        await button(barmajiyat.link.sendCode).click();
        await page.getByLabel(barmajiyat.code.label, { exact: true }).fill('123456');
        await fits();
        await shot('4-code');
        await button(barmajiyat.submit).click();
        await home();
        expect(w.h.codesSent).toEqual([w.person.email]);
        expect(await w.h.linkOf(w.person.id)).toMatchObject({ proof: 'EMAIL' });
      });

      await step('A Barmajiyat address MTB3A does not know: asked first, no account is made, and the one they have connects', async () => {
        const w = await identityWorld({ emailFirst: true });
        const other = `other-${language}-${width}@studio.example`;
        await start(w, `qa-other-${language}-${width}`, other);
        await button(barmajiyat.button).click();
        await expect(button(barmajiyat.choice.start)).toBeVisible();
        await expect(button(barmajiyat.choice.have)).toHaveClass(/btn-primary/);
        await fits();
        await shot('5-choice');
        expect(await w.h.store.users.findByEmail(other)).toBeNull();
        await button(barmajiyat.choice.have).click();
        await expect(page.getByRole('heading', { name: barmajiyat.door.yours })).toBeVisible();
        await expect(page.getByText(other)).toBeVisible();
        await fits();
        await shot('6-whose-account');
        await button(barmajiyat.door.yes).click();
        await page.getByLabel(barmajiyat.link.email, { exact: true }).fill(w.person.email);
        await page.getByLabel(barmajiyat.link.password, { exact: true }).fill(PASSWORD);
        await button(barmajiyat.submit).click();
        await home();
        expect(await w.h.store.users.findByEmail(other)).toBeNull();
        expect(await w.h.linkOf(w.person.id)).toMatchObject({ proof: 'PASSWORD' });
      });
    });
  }
}
