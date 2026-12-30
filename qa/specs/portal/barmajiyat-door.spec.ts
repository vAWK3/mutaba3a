import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { PASSWORD, provisionPerson } from '../../../server/src/__tests__/helpers/identity-app';
import { identityWorld, linkPersona } from '../../support/identityWorld';

/** ADR-810: BARMAJIYAT_REQUIRED on the server's own app; only the Barmajiyat page is stood in for. */
const IDENTITY_PAGE = 'https://id.brmajiyat.com/**';
const step1 = (page: Page) => page.getByRole('heading', { name: 'Continue to MTB3A' });
const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections' });
const noNewAccount = (page: Page) => expect(page.getByRole('button', { name: /start with mtb3a|no mtb3a account|not now/i })).toHaveCount(0);

async function signIn(page: Page, email: string): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
/** The passkey offer, on a browser that can hold one. */
async function pastTheOffer(page: Page): Promise<void> {
  const later = page.getByRole('button', { name: 'Not now' });
  await page.waitForURL((url) => !url.pathname.startsWith('/identity'), { timeout: 3_000 }).catch(() => later.click());
  await expect(sections(page)).toBeVisible();
}

test('A portal that was open is replaced by the step, and comes back as the same account', { tag: '@portal.barmajiyat-door.open-tab' }, async ({ page, step }) => {
  const w = await identityWorld();
  await step('Open the portal with an account that has no Barmajiyat account, the setting off: as before', async () => {
    await w.open(page, 'qa-door-1', { email: w.person.email, email_verified: true });
    await signIn(page, w.person.email);
    await expect(sections(page)).toBeVisible();
    await expect(step1(page)).toHaveCount(0);
  });
  await step('Switch the setting on and open another section: the step stands in place of the portal', async () => {
    w.door.required = true;
    await sections(page).getByRole('link').nth(1).click();
    await expect(step1(page)).toBeVisible();
    await expect(sections(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await noNewAccount(page);
  });
  await step('Press Continue with Barmajiyat and sign in there with the same address: the same account opens, connected', async () => {
    await page.getByRole('button', { name: 'Continue with Barmajiyat' }).click();
    await pastTheOffer(page);
    expect(await w.h.linkOf(w.person.id)).toMatchObject({ uid: 'qa-door-1', proof: 'EMAIL' });
  });
});

test('Another address at Barmajiyat connects with the MTB3A password, never a new account', { tag: '@portal.barmajiyat-door.other-address' }, async ({ page, step }) => {
  const w = await identityWorld();
  w.door.required = true;
  const other = 'somebody-else@studio.example';
  await step('Sign in with the MTB3A email and password: the step', async () => {
    await w.open(page, 'qa-door-2', { email: other, email_verified: true });
    await signIn(page, w.person.email);
    await expect(step1(page)).toBeVisible();
  });
  await step('Press Continue with Barmajiyat and sign in there with another address: whether it is theirs, then the MTB3A password', async () => {
    await page.getByRole('button', { name: 'Continue with Barmajiyat' }).click();
    await expect(page.getByRole('heading', { name: 'Is this your Barmajiyat account?' })).toBeVisible();
    await expect(page.getByText(other)).toBeVisible();
    await page.getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(page.getByLabel('MTB3A password')).toBeVisible();
    await noNewAccount(page);
  });
  await step('Type a wrong password: nothing is connected', async () => {
    await page.getByLabel('MTB3A password').fill('not the password');
    await page.getByRole('button', { name: 'Link' }).click();
    await expect(page.getByRole('alert')).toHaveText('Wrong password');
    expect(await w.h.linkOf(w.person.id)).toBeNull();
  });
  await step('Type the right one: the same account opens, and no account was made', async () => {
    await page.getByLabel('MTB3A password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Link' }).click();
    await pastTheOffer(page);
    expect(await w.h.linkOf(w.person.id)).toMatchObject({ uid: 'qa-door-2', proof: 'PASSWORD' });
    expect(await w.h.store.users.findByEmail(other)).toBeNull();
  });
});

test('Another person’s Barmajiyat account is refused in one sentence, and an outage can be tried again', { tag: '@portal.barmajiyat-door.taken-and-down' }, async ({ page, step }) => {
  const w = await identityWorld();
  w.door.required = true;
  await linkPersona(w.h, (await provisionPerson(w.h)).id, 'qa-door-taken');
  const down = (route: { abort: () => Promise<void> }) => route.abort();
  await step('Press Continue with Barmajiyat while the Barmajiyat page doesn’t answer: said, and the person stays', async () => {
    await w.open(page, 'qa-door-taken', { email: 'taken@studio.example', email_verified: true });
    await signIn(page, w.person.email);
    await page.route(IDENTITY_PAGE, down);
    await page.getByRole('button', { name: 'Continue with Barmajiyat' }).click();
    await expect(page.getByRole('alert')).toHaveText('Can’t reach Barmajiyat right now.');
    await expect(step1(page)).toBeVisible();
  });
  await step('Press Try again and come back with a Barmajiyat account another person uses: refused in one sentence', async () => {
    await page.unroute(IDENTITY_PAGE, down);
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByRole('button', { name: 'Yes', exact: true }).click();
    await page.getByLabel('MTB3A password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Link' }).click();
    await expect(page.getByRole('alert')).toHaveText('This Barmajiyat account is linked to another MTB3A account.');
    expect(await w.h.linkOf(w.person.id)).toBeNull();
  });
  await step('Press Use another Barmajiyat account and come back with one’s own: connected', async () => {
    w.as('qa-door-own', { email: w.person.email, email_verified: true });
    await page.getByRole('button', { name: 'Use another Barmajiyat account' }).click();
    await pastTheOffer(page);
    expect(await w.h.linkOf(w.person.id)).toMatchObject({ uid: 'qa-door-own' });
  });
});

interface Words { hosted: { auth: { email: string; password: string; submit: string; signOut: string }; barmajiyat: { button: string }; yourData: { title: string; download: string }; closeAccount: { title: string; menu: string } } }
const I18N = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/hosted/i18n');
const words = (language: string) => (JSON.parse(fs.readFileSync(path.join(I18N, `${language}.json`), 'utf8')) as Words).hosted;
const WIDTHS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
for (const language of ['ar', 'en', 'he'] as const) {
  for (const width of ['desktop', 'phone'] as const) {
    test(`The step in ${language}, ${width} width, with the records download and closing the account`, { tag: '@portal.barmajiyat-door.languages' }, async ({ page, step }, testInfo) => {
      const t = words(language);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const w = await identityWorld();
      await w.h.store.users.setLocale(w.person.id, language, new Date());
      w.door.required = true;
      await page.setViewportSize(WIDTHS[width]);
      await step('Sign in: the step', async () => {
        await w.open(page, 'unused', undefined, '/sign-in', language);
        await page.getByLabel(t.auth.email, { exact: true }).fill(w.person.email);
        await page.getByLabel(t.auth.password, { exact: true }).fill(PASSWORD);
        await page.locator('form button[type=submit]').click();
        await expect(button(t.barmajiyat.button)).toBeVisible();
        await expect(button(t.auth.signOut)).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('dir', language === 'en' ? 'ltr' : 'rtl');
        await fits();
        await page.screenshot({ path: testInfo.outputPath(`door-${language}-${width}.png`) });
      });
      await step('Open Download my records, then Close my account', async () => {
        await button(t.yourData.download).click();
        const data = page.getByRole('dialog', { name: t.yourData.title });
        await expect(data).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(data).toHaveCount(0);
        await button(t.closeAccount.menu).click();
        await expect(page.getByRole('dialog', { name: t.closeAccount.title })).toBeVisible();
        await fits();
      });
    });
  }
}

test('A connected account never sees the step', { tag: '@portal.barmajiyat-door.linked' }, async ({ page, step }) => {
  const w = await identityWorld();
  await linkPersona(w.h, w.person.id);
  w.door.required = true;
  await step('Open the portal with a connected account, the setting on: Home opens', async () => {
    await w.open(page, 'unused');
    await signIn(page, w.person.email);
    await expect(sections(page)).toBeVisible();
    await expect(step1(page)).toHaveCount(0);
  });
});
