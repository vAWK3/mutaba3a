import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../../support/qa';
import { address, chooseLanguage, operatorAccount, signInThroughForm } from '../../support/selfService';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-1152 (MUT-1151, ADR-420): a sign-in from a new device, made for real from a second browser context with its own
 * User-Agent against the live dev API, shows on the first browser's Home as the security alert line. Copy is read from
 * the portal's own translation files.
 */
const PASSWORD = 'the account long passphrase';
const HOME = /\/p\/[0-9a-f-]{36}$/;
const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0';

const i18n = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/hosted/i18n');
const COPY = (JSON.parse(fs.readFileSync(path.join(i18n, 'en.json'), 'utf8')) as { hosted: { securityAlert: Record<string, string> } }).hosted.securityAlert;

test.beforeEach(async ({ page }) => {
  await stubTurnstile(page, 'pass');
});

test('a sign-in from a new device shows on Home until It was me', { tag: '@portal-selfservice.security.alert-notice' }, async ({ page, browser, baseURL, step }) => {
  const email = address('sec-alert');
  await operatorAccount(email, 'en', PASSWORD);
  await chooseLanguage(page, 'en');

  await step('Sign in on this browser: Home shows no warning', async () => {
    await signInThroughForm(page, email, PASSWORD);
    await expect(page).toHaveURL(HOME);
    await expect(page.getByRole('button', { name: COPY.itWasMe! })).toHaveCount(0);
  });
  await step('Sign in to the same account from another browser', async () => {
    const other = await browser.newContext({ baseURL: baseURL!, userAgent: FIREFOX_WINDOWS });
    const second = await other.newPage();
    await stubTurnstile(second, 'pass');
    await chooseLanguage(second, 'en');
    await signInThroughForm(second, email, PASSWORD);
    await expect(second).toHaveURL(HOME);
    await other.close();
  });
  await step('Back on the first browser, Home shows the warning line naming the new device', async () => {
    await page.reload();
    const alert = page.getByRole('alert').filter({ hasText: 'Firefox · Windows' });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('button', { name: COPY.changePassword! })).toBeVisible();
    await expect(alert.getByRole('button', { name: COPY.itWasMe! })).toBeVisible();
  });
  await step('Press It was me: the line goes, and stays gone after a reload', async () => {
    await page.getByRole('button', { name: COPY.itWasMe! }).click();
    await expect(page.getByRole('button', { name: COPY.itWasMe! })).toHaveCount(0);
    await page.reload();
    await expect(page).toHaveURL(HOME);
    await expect(page.getByRole('button', { name: COPY.itWasMe! })).toHaveCount(0);
  });
});
