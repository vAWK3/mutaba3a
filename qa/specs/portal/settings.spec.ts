import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, office, signedOutServer } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/** MUT-1577 (ADR-49x): Settings. Written for QA to record; none of it has been run yet. */
const api = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });
const list = (page: import('@playwright/test').Page) => page.locator('nav.hp-settings-list');

test('From any page the island then a language switches the portal in two presses', { tag: '@portal.settings.settings-language-two-clicks' }, async ({ page, step }) => {
  await api().open(page, `/p/${OFFICE_A}/expenses`);
  await step('Open Expenses and press the You island', async () => {
    await page.locator('.hp-island').click();
    await expect(list(page).getByRole('radiogroup', { name: /Language|اللغة/ })).toBeVisible();
  });
  await step('Press English in the Language row', async () => {
    await list(page).getByRole('radio', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(list(page).getByRole('radio', { name: 'English' })).toBeFocused();
  });
  await step('Press the island again', async () => {
    await page.locator('.hp-island').click();
    await expect(page).toHaveURL(/\/expenses/);
  });
});

test('The list shows the groups and each opens beside the list', { tag: '@portal.settings.settings-groups' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await api().open(page, `/p/${OFFICE_A}/settings`);
  await step('Open Settings on a desktop-width portal', async () => {
    await expect(page.getByRole('button', { name: 'Change password' })).toBeVisible();
  });
  await step('Press each group in turn', async () => {
    for (const group of ['plan', 'notifications', 'privacy', 'ways', 'about', 'help']) {
      const row = list(page).locator(`a[href*="/settings/${group}"]`);
      await row.click();
      await expect(row).toHaveAttribute('aria-current', 'page');
    }
  });
});

test('The old You addresses land in their group', { tag: '@portal.settings.settings-legacy-redirects' }, async ({ page, step }) => {
  const server = api();
  await step('Open the old addresses', async () => {
    for (const [old, next] of [['account', 'settings/security'], ['notifications', 'settings/notifications'], ['help', 'settings/help'], ['app', 'settings']] as const) {
      await server.open(page, `/p/${OFFICE_A}/you/${old}`);
      await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/${next}$`));
    }
  });
});

test('The (i) beside Share usage counts opens its line and closes again', { tag: '@portal.settings.settings-info-line' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await api().open(page, `/p/${OFFICE_A}/settings/privacy`);
  const info = page.locator('.hp-info-button').first();
  await step('Press the (i) beside Share usage counts', async () => {
    await info.click();
    await expect(info).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('note')).toBeVisible();
  });
  await step('Press it again', async () => {
    await info.click();
    await expect(info).toHaveAttribute('aria-expanded', 'false');
  });
});

test('In Arabic the arrows follow the visual direction', { tag: '@portal.settings.settings-hebrew-rtl' }, async ({ page, step }) => {
  await api().open(page, `/p/${OFFICE_A}/settings`);
  await step('Open Settings in Arabic and press the Right arrow on the selected option', async () => {
    await list(page).getByRole('radio', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const group = list(page).getByRole('radiogroup');
    await group.getByRole('radio', { name: 'English' }).click();
    await page.keyboard.press('ArrowRight');
    await expect(group.getByRole('radio', { name: 'العربية' })).toHaveAttribute('aria-checked', 'true');
  });
});

test('Signed out on this device Settings shows only what needs no account', { tag: '@portal.settings.settings-local-mode' }, async ({ page, step }) => {
  await signedOutServer(page);
  await page.goto('/settings');
  await step('Open Settings with nobody signed in', async () => {
    await expect(list(page).getByRole('radiogroup')).toBeVisible();
    await expect(list(page).locator('a')).toHaveCount(3);
  });
});

test('At 375 px the list is the page and a group opens with a back link', { tag: '@portal.settings.settings-narrow' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await api().open(page, `/p/${OFFICE_A}/settings`);
  await step('Press Notifications, then the back link', async () => {
    await expectNoHorizontalOverflow(page, 'Settings list');
    await list(page).locator('a[href*="/settings/notifications"]').click();
    await expect(list(page)).toBeHidden();
    await page.locator('.hp-settings-back').click();
    await expect(list(page)).toBeVisible();
  });
});
